// Gerenciador de sessões: cada conversa da tela é uma sessão do Claude Code (Agent SDK),
// com entrada em streaming, permissões e perguntas respondidas pela tela.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { resumirFerramenta, resumirResultado } from './resumo.mjs';

const OCIOSA_MS = 30 * 60 * 1000; // fecha o processo do Claude depois de 30 min parado (retoma sozinho)

export class Sessoes {
  constructor({ dir, pluginDir, emitir, mcp }) {
    this.mcp = mcp;                 // (sessao) => { nome: config } ferramentas extras para o Claude da tela
    this.dir = dir;                 // ~/.dev-area/app/sessoes
    this.pluginDir = pluginDir;
    this.emitir = emitir;           // (sid, evento) => void
    this.mapa = new Map();
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const meta = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        // Pendências não sobrevivem a um reinício: a sessão volta parada.
        if (['trabalhando', 'esperando'].includes(meta.status)) meta.status = 'parada';
        this.mapa.set(meta.id, new Sessao(this, meta));
      } catch { /* arquivo corrompido: ignora */ }
    }
  }

  lista() {
    return [...this.mapa.values()].map((s) => s.publica()).sort((a, b) => b.atualizada - a.atualizada);
  }

  pegar(id) { return this.mapa.get(id); }

  criar({ pasta, modelo, modo, titulo, retomar }) {
    if (!pasta || !fs.existsSync(pasta) || !fs.statSync(pasta).isDirectory()) throw new Erro400(`pasta não existe: ${pasta}`);
    const id = crypto.randomBytes(6).toString('hex');
    const agora = Date.now();
    const meta = {
      id, pasta: path.resolve(pasta), titulo: titulo || '', modelo: modelo || '', modo: modo || 'default',
      status: 'nova', criada: agora, atualizada: agora, custo: 0, claudeSid: retomar || null, arquivada: false,
    };
    const s = new Sessao(this, meta);
    this.mapa.set(id, s);
    s.salvarMeta();
    this.emitir(id, { k: 'meta', meta: s.publica() });
    return s;
  }

  // ids do Claude Code das sessões da tela (para não repetir na lista "no terminal")
  claudeSids() { return new Set([...this.mapa.values()].map((s) => s.meta.claudeSid).filter(Boolean)); }

  encerrarTodas() { for (const s of this.mapa.values()) s.encerrar(); }
}

export class Erro400 extends Error {}

class Sessao {
  constructor(gerente, meta) {
    this.g = gerente;
    this.meta = meta;
    this.q = null;           // Query do SDK enquanto o processo está vivo
    this.fila = [];
    this.acordar = null;
    this.fim = false;
    this.pendentes = new Map(); // id -> {resolver, evento}
    this.timer = null;
  }

  get arqEventos() { return path.join(this.g.dir, `${this.meta.id}.jsonl`); }
  get arqMeta() { return path.join(this.g.dir, `${this.meta.id}.json`); }

  publica() {
    const { id, pasta, titulo, modelo, modo, status, criada, atualizada, custo, arquivada, claudeSid } = this.meta;
    return { id, pasta, titulo: titulo || path.basename(pasta), modelo, modo, status, criada, atualizada, custo, arquivada,
      claudeSid, pendentes: this.pendentes.size };
  }

  salvarMeta() { fs.writeFileSync(this.arqMeta, JSON.stringify(this.meta, null, 1)); }

  eventos() {
    if (!fs.existsSync(this.arqEventos)) return [];
    return fs.readFileSync(this.arqEventos, 'utf8').split('\n').filter(Boolean).map((l) => {
      try { return JSON.parse(l); } catch { return null; }
    }).filter(Boolean);
  }

  // registra (grava + emite). Eventos "voláteis" (delta de texto) só são emitidos.
  registrar(ev, { volatil = false } = {}) {
    ev.t = Date.now();
    if (!volatil) fs.appendFileSync(this.arqEventos, `${JSON.stringify(ev)}\n`);
    this.g.emitir(this.meta.id, ev);
  }

  mudar(campos) {
    Object.assign(this.meta, campos, { atualizada: Date.now() });
    this.salvarMeta();
    this.g.emitir(this.meta.id, { k: 'meta', meta: this.publica() });
  }

  // ---- entrada do usuário -------------------------------------------------
  enviar({ texto, conteudo, anexos, origem }) {
    if (!this.meta.titulo && texto && !origem) this.meta.titulo = texto.replace(/\s+/g, ' ').trim().slice(0, 70);
    this.registrar({ k: 'user', texto, anexos: anexos || [], origem });
    this.fila.push({ type: 'user', parent_tool_use_id: null, session_id: '',
      message: { role: 'user', content: conteudo } });
    this.mudar({ status: 'trabalhando' });
    if (!this.q) this.iniciar();
    else if (this.acordar) this.acordar();
    this.agendarOcioso();
  }

  async *entrada() {
    while (!this.fim) {
      while (this.fila.length) yield this.fila.shift();
      await new Promise((r) => { this.acordar = r; });
      this.acordar = null;
    }
  }

  iniciar() {
    this.fim = false;
    const m = this.meta;
    const opcoes = {
      cwd: m.pasta,
      settingSources: ['user', 'project', 'local'],
      systemPrompt: { type: 'preset', preset: 'claude_code', append: instrucoesDaTela(this.g.pluginDir) },
      includePartialMessages: true,
      permissionMode: m.modo,
      // Perguntas (AskUserQuestion) vão por hook: o canUseTool não é chamado no modo Liberado (bypassPermissions).
      canUseTool: (ferramenta, input, extra) => (ferramenta === 'AskUserQuestion'
        ? Promise.resolve({ behavior: 'allow', updatedInput: input })
        : this.pedirPermissao(ferramenta, input, extra)),
      hooks: {
        PreToolUse: [{
          matcher: 'AskUserQuestion',
          timeout: 7 * 24 * 3600, // a pergunta espera o usuário o tempo que for
          hooks: [async (entrada, toolUseID, { signal }) => {
            const r = await this.pedirPermissao('AskUserQuestion', entrada.tool_input, { toolUseID, signal });
            return { hookSpecificOutput: { hookEventName: 'PreToolUse',
              permissionDecision: r.behavior === 'allow' ? 'allow' : 'deny',
              permissionDecisionReason: r.message, updatedInput: r.updatedInput } };
          }],
        }],
      },
      env: { ...process.env, DEV_AREA_TELA: '1', DEV_AREA_CONVERSA: m.id },
      // Sem isso o SDK não liga o Claude in Chrome (GMUD, mensagens e vigias de Slack dependem dele)
      extraArgs: { chrome: null },
    };
    const extras = this.g.mcp ? this.g.mcp(this) : null;
    if (extras) {
      opcoes.mcpServers = extras.servidores;
      opcoes.allowedTools = extras.permitidas;
    }
    if (m.modo === 'bypassPermissions') opcoes.allowDangerouslySkipPermissions = true;
    if (m.modelo) opcoes.model = m.modelo;
    if (m.claudeSid) opcoes.resume = m.claudeSid;
    this.q = query({ prompt: this.entrada(), options: opcoes });
    this.consumir(this.q).catch((e) => {
      this.registrar({ k: 'aviso', nivel: 'erro', texto: `O Claude parou com erro: ${e.message}` });
      this.mudar({ status: 'erro' });
    }).finally(() => {
      this.q = null;
      for (const p of this.pendentes.values()) p.resolver({ behavior: 'deny', message: 'sessão encerrada' });
      this.pendentes.clear();
      if (['trabalhando', 'esperando'].includes(this.meta.status)) this.mudar({ status: 'parada' });
    });
  }

  async consumir(q) {
    let textoParcial = '';
    for await (const msg of q) {
      switch (msg.type) {
        case 'system':
          if (msg.subtype === 'init') {
            if (msg.session_id && msg.session_id !== this.meta.claudeSid) this.mudar({ claudeSid: msg.session_id });
            if (!this.meta.modeloReal || this.meta.modeloReal !== msg.model) this.mudar({ modeloReal: msg.model });
          }
          break;
        case 'stream_event': {
          const e = msg.event;
          if (!msg.parent_tool_use_id && e?.type === 'content_block_delta' && e.delta?.type === 'text_delta') {
            textoParcial += e.delta.text;
            this.registrar({ k: 'delta', texto: textoParcial }, { volatil: true });
          }
          break;
        }
        case 'assistant': {
          const pai = msg.parent_tool_use_id || null;
          for (const c of msg.message.content || []) {
            if (c.type === 'text' && c.text.trim()) {
              if (pai) this.registrar({ k: 'subtexto', pai, texto: c.text.slice(0, 600) });
              else { textoParcial = ''; this.registrar({ k: 'texto', texto: c.text }); }
            } else if (c.type === 'tool_use') {
              this.registrar({ k: 'ferramenta', id: c.id, pai, nome: c.name, ...resumirFerramenta(c.name, c.input) });
            }
          }
          break;
        }
        case 'user': {
          const blocos = Array.isArray(msg.message?.content) ? msg.message.content : [];
          for (const c of blocos) {
            if (c.type === 'tool_result') {
              this.registrar({ k: 'resultado', id: c.tool_use_id, erro: !!c.is_error, resumo: resumirResultado(c.content) });
            }
          }
          break;
        }
        case 'result':
          textoParcial = '';
          this.registrar({ k: 'fim', ok: msg.subtype === 'success', custo: msg.total_cost_usd, duracao: msg.duration_ms,
            erro: msg.subtype === 'success' ? undefined : (msg.errors || [msg.subtype]).join('; ') });
          this.mudar({ status: msg.subtype === 'success' ? 'pronta' : 'erro', custo: (this.meta.custo || 0) + (msg.total_cost_usd || 0) });
          break;
        default:
          break;
      }
    }
  }

  // ---- permissões e perguntas ---------------------------------------------
  pedirPermissao(ferramenta, input, extra = {}) {
    const id = extra.toolUseID || crypto.randomBytes(4).toString('hex');
    let ev;
    if (ferramenta === 'AskUserQuestion') {
      ev = { k: 'pergunta', id, perguntas: input.questions || [] };
    } else {
      ev = { k: 'permissao', id, ferramenta, ...resumirFerramenta(ferramenta, input), motivo: extra.decisionReason || '',
        temSugestao: Array.isArray(extra.suggestions) && extra.suggestions.length > 0 };
    }
    this.registrar(ev);
    this.mudar({ status: 'esperando' });
    return new Promise((resolver) => {
      const aoAbortar = () => { this.pendentes.delete(id); resolver({ behavior: 'deny', message: 'cancelado' }); };
      extra.signal?.addEventListener?.('abort', aoAbortar, { once: true });
      this.pendentes.set(id, { input, sugestoes: extra.suggestions, ev, resolver: (r) => {
        extra.signal?.removeEventListener?.('abort', aoAbortar);
        resolver(r);
      } });
    });
  }

  // decisao: 'permitir' | 'sempre' | 'negar'; ou respostas para pergunta
  responder(id, { decisao, mensagem, respostas }) {
    const p = this.pendentes.get(id);
    if (!p) throw new Erro400('essa pendência não existe mais');
    this.pendentes.delete(id);
    if (p.ev.k === 'pergunta') {
      p.resolver({ behavior: 'allow', updatedInput: { ...p.input, answers: respostas || {} } });
      this.registrar({ k: 'resposta', id, respostas });
    } else if (decisao === 'negar') {
      p.resolver({ behavior: 'deny', message: mensagem || 'O usuário negou pela tela.' });
      this.registrar({ k: 'resposta', id, decisao, mensagem });
    } else {
      const r = { behavior: 'allow', updatedInput: p.input };
      if (decisao === 'sempre' && p.sugestoes) r.updatedPermissions = p.sugestoes;
      p.resolver(r);
      this.registrar({ k: 'resposta', id, decisao });
    }
    this.mudar({ status: this.pendentes.size ? 'esperando' : 'trabalhando' });
  }

  // ---- controle -----------------------------------------------------------
  async parar() {
    if (!this.q) return;
    for (const [id] of this.pendentes) this.responder(id, { decisao: 'negar', mensagem: 'Interrompido pelo usuário.' });
    try { await this.q.interrupt(); } catch { /* já parado */ }
    this.registrar({ k: 'aviso', texto: 'Interrompido.' });
  }

  async configurar({ modelo, modo, titulo, arquivada }) {
    const mud = {};
    if (titulo !== undefined) mud.titulo = String(titulo).slice(0, 120);
    if (arquivada !== undefined) mud.arquivada = !!arquivada;
    if (modo && modo !== this.meta.modo) {
      mud.modo = modo;
      if (this.q) {
        if (modo === 'bypassPermissions') this.encerrar(); // precisa reabrir com a flag
        else await this.q.setPermissionMode(modo).catch(() => {});
      }
    }
    if (modelo !== undefined && modelo !== this.meta.modelo) {
      mud.modelo = modelo;
      if (this.q) await this.q.setModel(modelo || undefined).catch(() => {});
    }
    this.mudar(mud);
  }

  agendarOcioso() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.meta.status === 'trabalhando' || this.pendentes.size) return this.agendarOcioso();
      this.encerrar();
    }, OCIOSA_MS);
    this.timer.unref?.();
  }

  encerrar() {
    this.fim = true;
    if (this.acordar) this.acordar();
  }

  apagar() {
    this.encerrar();
    for (const f of [this.arqEventos, this.arqMeta]) fs.rmSync(f, { force: true });
    this.g.mapa.delete(this.meta.id);
    this.g.emitir(this.meta.id, { k: 'apagada' });
  }
}

function instrucoesDaTela(pluginDir) {
  const video = path.join(pluginDir, 'app', 'ferramentas', 'video.mjs').replace(/\\/g, '/');
  return `
# Tela do dev-area
Você está sendo usado pela tela do dev-area (uma interface de chat), não pelo terminal.
- O usuário vê suas respostas renderizadas em Markdown. Seja direto; ele é desenvolvedor e sabe o que quer.
- Para decisões com opções, use a ferramenta AskUserQuestion: ela aparece como botões na tela.
- Pedidos de permissão aparecem como botões; não peça confirmação em texto para o que já vai passar por permissão,
  mas continue confirmando em texto ações externas que o perfil manda confirmar (enviar mensagem, criar GMUD, abrir PR).
- Para pedidos de trabalho (PR, GMUD, mensagens, brainstorm, arquitetura, implementar, memória), use a skill dev-area
  correspondente; o usuário não precisa digitar comandos.
- Anexos chegam como imagens/PDF no próprio pedido ou como caminho de arquivo salvo; leia o arquivo quando precisar.
- Vídeo (arquivo anexado ou link do YouTube/Loom etc.): rode \`node "${video}" <arquivo-ou-url>\`. Ele extrai quadros
  (e a legenda/transcrição de links, quando existir) numa pasta e lista os arquivos; depois leia os quadros com Read
  e explique o passo a passo. Se faltar ffmpeg ou yt-dlp, o script diz como instalar: pergunte antes de instalar.
- Links comuns: use WebFetch; páginas que exigem login, use o Claude in Chrome.
- Vigias: você tem as ferramentas vigia_criar, vigia_listar e vigia_cancelar (servidor dev-area-tela). Um vigia fica de olho
  em algo (PR, CI, comando, ou uma conversa/página via Chrome) e, quando acontece, manda a instrução de volta para esta
  conversa para você executar. Siga a skill dev-area:vigiar para saber quando oferecer e como montar.
- Mensagens que começam com "🔔 Vigia" vêm de um vigia que disparou: execute o que está em "O que você pediu para fazer agora".
`.trim();
}
