// Vigias: condição + o que fazer. Rodam no servidor da tela (sobrevivem à conversa fechada).
// Checagens baratas (gh, comando) não gastam tokens; o tipo "claude" usa uma checagem curta com Haiku.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, exec } from 'node:child_process';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { ScriptVivo, UTF8_PS, REPASSA_EXIT } from './script-vivo.mjs';

const TICK_MS = 15_000;
const DIA = 24 * 3600 * 1000;

export const TIPOS = {
  pr: { quando: ['aprovado', 'ci-verde', 'ci-falhou', 'ci-terminou', 'comentario', 'mergeado', 'fechado', 'mudou', 'pronto-merge'], intervalo: 60 },
  ci: { quando: ['terminou', 'sucesso', 'falhou'], intervalo: 45 },
  comando: { quando: ['sucesso', 'falha', 'contem', 'mudou'], intervalo: 60 },
  claude: { quando: ['condicao'], intervalo: 600 },
  // script contínuo: como o Monitor do Claude Code (cada linha do stdout é um evento), mas roda no servidor da tela
  script: { quando: ['linha', 'saiu'], intervalo: 0 },
};
const MAX_EVENTOS_HORA = 30;

const rodar = (cmd, args, opts = {}) => new Promise((ok) => {
  execFile(cmd, args, { timeout: 60_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true, ...opts }, (erro, stdout, stderr) => {
    ok({ codigo: erro ? (typeof erro.code === 'number' ? erro.code : 1) : 0, saida: String(stdout || ''), erro: String(stderr || (erro && !stdout ? erro.message : '')) });
  });
});
const rodarShell = (comando, cwd) => new Promise((ok) => {
  const fim = (erro, stdout, stderr) => ok({ codigo: erro ? (typeof erro.code === 'number' ? erro.code : 1) : 0, saida: `${stdout || ''}${stderr || ''}` });
  const opts = { cwd, timeout: 120_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true };
  if (process.platform === 'win32') execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', UTF8_PS + comando + REPASSA_EXIT], opts, fim);
  else exec(comando, { ...opts, shell: '/bin/bash' }, fim);
});

const corta = (s, n = 400) => { const t = String(s ?? '').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const hash = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 12);

export class Vigias {
  constructor({ arquivo, emitir, disparar, pluginDir, auditar }) {
    this.arquivo = arquivo;
    this.auditar = auditar || (() => {}); // (item) => void   (trilha de auditoria, auditoria.mjs)
    this.emitir = emitir;       // (evento) => void   (para a tela)
    this.disparar = disparar;   // async (vigia, resultado) => void   (manda a instrução para a conversa)
    this.pluginDir = pluginDir;
    this.lista = [];
    this.ocupados = new Set();
    this.scripts = new Map(); // id do vigia -> ScriptVivo
    try { this.lista = JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { this.lista = []; }
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref?.();
    setTimeout(() => this.tick(), 2000).unref?.();
  }

  salvar() { fs.writeFileSync(this.arquivo, JSON.stringify(this.lista, null, 1)); }
  publica(v) { return { ...v }; }
  todas() { return this.lista.map((v) => this.publica(v)).sort((a, b) => b.criado - a.criado); }
  pegar(id) { return this.lista.find((v) => v.id === id); }

  mudar(v, campos) {
    Object.assign(v, campos);
    this.salvar();
    this.emitir({ k: 'vigia', vigia: this.publica(v) });
  }

  // Item da trilha de auditoria: tudo o que o vigia faz sozinho (dispara, mergeia, para, expira).
  registrarNaTrilha(v, campos) {
    this.auditar({ cat: 'vigia', gatilho: 'vigia', ator: { tipo: 'vigia', id: v.conversa || undefined, nome: v.titulo },
      vigia: { id: v.id, titulo: v.titulo }, pasta: v.pasta || undefined, ...campos });
  }

  // ---- criar ---------------------------------------------------------------
  async criar(dados) {
    const tipo = dados.tipo;
    if (!TIPOS[tipo]) throw new ErroVigia(`tipo inválido: ${tipo} (use ${Object.keys(TIPOS).join(', ')})`);
    const quando = dados.quando || TIPOS[tipo].quando[0];
    if (!TIPOS[tipo].quando.includes(quando)) throw new ErroVigia(`"quando" inválido para ${tipo}: ${quando} (use ${TIPOS[tipo].quando.join(', ')})`);
    const alvo = { ...(dados.alvo || {}) };
    if (tipo === 'pr' && !alvo.pr) throw new ErroVigia('informe o PR (número ou URL)');
    if (tipo === 'comando' && !alvo.comando) throw new ErroVigia('informe o comando');
    if (tipo === 'claude' && !alvo.verificar) throw new ErroVigia('diga o que o Claude deve verificar');
    if (tipo === 'comando' && quando === 'contem' && !alvo.texto) throw new ErroVigia('informe o texto esperado');
    if (tipo === 'ci' && !alvo.run && !alvo.branch) throw new ErroVigia('informe o run (id ou URL) ou a branch');
    if (tipo === 'script' && !alvo.script) throw new ErroVigia('informe o script');
    if (dados.acao && dados.acao !== 'merge') throw new ErroVigia(`ação desconhecida: ${dados.acao}`);
    if (dados.acao === 'merge' && tipo !== 'pr') throw new ErroVigia('a ação merge só vale para vigia de PR');
    if (dados.metodo && !['merge', 'squash', 'rebase'].includes(dados.metodo)) throw new ErroVigia('método de merge: merge, squash ou rebase');
    if (tipo === 'script' && alvo.filtro) { try { new RegExp(alvo.filtro); } catch (e) { throw new ErroVigia(`filtro inválido: ${e.message}`); } }
    const intervaloMin = tipo === 'claude' ? 300 : 30;
    const agora = Date.now();
    const v = {
      id: crypto.randomBytes(5).toString('hex'),
      tipo, quando, alvo, acao: dados.acao || null, metodo: dados.metodo || 'merge',
      titulo: dados.titulo || tituloPadrao(tipo, quando, alvo),
      entao: dados.entao || '',
      conversa: dados.conversa || null,
      pasta: dados.pasta || null,
      intervalo: Math.max(intervaloMin, Number(dados.intervalo) || TIPOS[tipo].intervalo),
      // script/linha: por padrão continua (um evento por ocorrência), como o Monitor
      repetir: tipo === 'script' && quando === 'linha' ? dados.repetir !== false : !!dados.repetir,
      expira: agora + (Number(dados.horas) > 0 ? Number(dados.horas) * 3600 * 1000 : 3 * DIA),
      estado: 'ativo', criado: agora, checado: 0, proxima: agora, checagens: 0,
      situacao: 'aguardando a primeira checagem', base: null, disparos: [],
    };
    // linha de base: para "mudou"/"comentario", o estado atual não conta como mudança
    const r = tipo === 'script' ? { disparou: false, situacao: 'iniciando o script' } : await this.checar(v, { base: true }).catch((e) => ({ erro: e.message }));
    if (r?.erro) throw new ErroVigia(`não consegui checar: ${r.erro}`);
    v.base = r.base ?? null;
    v.situacao = r.situacao || v.situacao;
    v.checado = agora;
    // tipo claude não checa na criação (é caro): a primeira checagem vem logo em seguida, no laço
    v.proxima = tipo === 'claude' ? agora + 5000 : agora + v.intervalo * 1000;
    this.lista.push(v);
    this.salvar();
    this.emitir({ k: 'vigia', vigia: this.publica(v), acao: 'criado' });
    if (tipo === 'script') this.iniciarScript(v);
    // já está na condição? dispara na hora (ex.: "quando o CI terminar" e ele já terminou)
    if (r.disparou) await this.aoDisparar(v, r);
    return v;
  }

  cancelar(id) {
    const v = this.pegar(id);
    if (!v) throw new ErroVigia('vigia não encontrado');
    this.pararScript(id);
    this.lista = this.lista.filter((x) => x.id !== id);
    this.salvar();
    this.emitir({ k: 'vigia', vigia: { ...v, estado: 'cancelado' }, acao: 'cancelado' });
  }

  pausar(id, pausar) {
    const v = this.pegar(id);
    if (!v) throw new ErroVigia('vigia não encontrado');
    if (pausar) this.pararScript(id);
    this.mudar(v, { estado: pausar ? 'pausado' : 'ativo', proxima: Date.now() });
    if (!pausar && v.tipo === 'script') this.iniciarScript(v);
  }

  async checarAgora(id) {
    const v = this.pegar(id);
    if (!v) throw new ErroVigia('vigia não encontrado');
    v.proxima = 0;
    if (v.estado === 'erro' || v.estado === 'terminou') v.estado = 'ativo';
    if (v.tipo === 'script') { if (!this.scripts.has(v.id)) this.iniciarScript(v); return v; }
    await this.passo(v);
    return v;
  }

  // ---- laço ---------------------------------------------------------------
  tick() {
    const agora = Date.now();
    for (const v of this.lista) {
      if (v.estado !== 'ativo' || this.ocupados.has(v.id)) continue;
      if (agora > v.expira) {
        this.pararScript(v.id);
        this.mudar(v, { estado: 'expirou', situacao: 'expirou' });
        this.registrarNaTrilha(v, { acao: 'Vigia expirou', resumo: v.titulo, resultado: 'info' });
        continue;
      }
      if (v.tipo === 'script') { if (!this.scripts.has(v.id)) this.iniciarScript(v); continue; }
      if (agora >= v.proxima) this.passo(v);
    }
  }

  async passo(v) {
    if (this.ocupados.has(v.id)) return;
    this.ocupados.add(v.id);
    try {
      const custoAntes = v.custo || 0;
      const inicio = Date.now();
      const r = await this.checar(v);
      const agora = Date.now();
      v.checagens += 1;
      // checagem com o Claude (lê páginas logadas pelo Chrome): cada uma entra na trilha como leitura
      if (v.tipo === 'claude') {
        this.registrarNaTrilha(v, { acao: 'Checou com o Claude', resumo: r.erro ? `erro: ${r.erro}` : r.situacao || v.titulo, detalhe: v.alvo.verificar,
          resultado: r.erro ? 'erro' : 'ok', rotina: true, dur: agora - inicio, custo: (v.custo || 0) - custoAntes, ferramenta: v.alvo.modelo || 'haiku' });
      }
      if (r.erro) {
        v.falhas = (v.falhas || 0) + 1;
        this.mudar(v, { checado: agora, proxima: agora + v.intervalo * 1000 * Math.min(4, v.falhas), situacao: `erro: ${corta(r.erro, 200)}`,
          estado: v.falhas >= 5 ? 'erro' : v.estado });
        if (v.estado === 'erro') this.registrarNaTrilha(v, { acao: 'Vigia parou por erro', resumo: `${v.falhas} checagens seguidas falharam`, saida: r.erro, resultado: 'erro' });
        return;
      }
      v.falhas = 0;
      this.mudar(v, { checado: agora, proxima: agora + v.intervalo * 1000, situacao: r.situacao || v.situacao, ...(r.base !== undefined && !r.disparou ? { base: r.base } : {}) });
      if (r.aviso && r.aviso.chave !== v.ultimoAviso) {
        v.ultimoAviso = r.aviso.chave;
        this.registrarNaTrilha(v, { acao: 'Vigia avisou', resumo: r.aviso.texto.split('\n')[0], detalhe: r.aviso.texto, resultado: 'info' });
        this.emitir({ k: 'vigia', vigia: this.publica(v), acao: 'disparou', resumo: r.aviso.texto });
        try { await this.disparar(v, { semAcao: true, resumo: r.aviso.texto }); } catch { /* conversa indisponível */ }
      }
      if (r.disparou) await this.aoDisparar(v, r);
    } finally {
      this.ocupados.delete(v.id);
    }
  }

  async aoDisparar(v, r) {
    if (v.acao === 'merge' && r.prontoMerge) {
      const cwd = v.pasta && fs.existsSync(v.pasta) ? v.pasta : undefined;
      const args = ['pr', 'merge', String(v.alvo.pr), `--${v.metodo || 'merge'}`];
      if (v.alvo.repo) args.push('--repo', v.alvo.repo);
      const inicio = Date.now();
      const m = await rodar('gh', args, { cwd });
      this.registrarNaTrilha(v, { cat: 'vigia', acao: m.codigo === 0 ? 'Mergeou o PR' : 'Tentou mergear o PR', resumo: `#${v.alvo.pr}${v.alvo.repo ? ` em ${v.alvo.repo}` : ''} (${v.metodo || 'merge'})`,
        detalhe: `gh ${args.join(' ')}`, saida: m.codigo === 0 ? m.saida : m.erro || m.saida, resultado: m.codigo === 0 ? 'ok' : 'erro',
        sensivel: 'merge no GitHub', dur: Date.now() - inicio, ferramenta: 'gh' });
      if (m.codigo === 0) {
        r = { ...r, resumo: `✅ Mergeei o PR #${v.alvo.pr} (${v.metodo || 'merge'}) assim que ficou pronto.\n${r.resumo}`, semAcao: !v.entao };
      } else {
        r = { ...r, resumo: `Tentei mergear o PR #${v.alvo.pr} e não deu: ${corta(m.erro || m.saida, 300)}`, semAcao: true };
      }
    }
    const quando = Date.now();
    v.disparos.push({ t: quando, resumo: r.resumo || r.situacao });
    if (v.repetir) {
      this.mudar(v, { base: r.base ?? v.base, situacao: `disparou: ${corta(r.resumo || r.situacao, 160)}` });
    } else {
      this.pararScript(v.id);
      this.mudar(v, { estado: 'disparou', situacao: corta(r.resumo || r.situacao, 200) });
    }
    this.emitir({ k: 'vigia', vigia: this.publica(v), acao: 'disparou', resumo: r.resumo || r.situacao });
    const resumo = String(r.resumo || r.situacao || '').split('\n')[0];
    try {
      await this.disparar(v, r);
      this.registrarNaTrilha(v, { acao: 'Vigia disparou', resumo, detalhe: r.resumo || r.situacao, resultado: 'info',
        extra: v.entao && !r.semAcao ? `então: ${v.entao}` : undefined });
    } catch (e) {
      this.mudar(v, { situacao: `disparou, mas não consegui avisar a conversa: ${e.message}` });
      this.registrarNaTrilha(v, { acao: 'Vigia disparou, mas não avisou a conversa', resumo, detalhe: r.resumo || r.situacao, saida: e.message, resultado: 'erro' });
    }
  }

  // ---- script contínuo ---------------------------------------------------------
  iniciarScript(v) {
    if (this.scripts.has(v.id)) return;
    const cwd = v.pasta && fs.existsSync(v.pasta) ? v.pasta : undefined;
    let vivo;
    try {
      vivo = new ScriptVivo({
        script: v.alvo.script, filtro: v.alvo.filtro, cwd,
        aoEvento: (linhas) => this.aoLinhasDoScript(v, linhas),
        aoSair: (codigo, ultimas) => this.aoSairDoScript(v, codigo, ultimas),
      });
    } catch (e) {
      this.mudar(v, { estado: 'erro', situacao: `não consegui iniciar: ${e.message}` });
      return;
    }
    this.scripts.set(v.id, vivo);
    this.mudar(v, { situacao: `rodando (pid ${vivo.pid})`, pid: vivo.pid, iniciado: Date.now() });
  }

  pararScript(id) {
    const vivo = this.scripts.get(id);
    if (vivo) { vivo.parar(); this.scripts.delete(id); }
    const v = this.pegar(id);
    if (v) v.pid = null;
  }

  async aoLinhasDoScript(v, linhas) {
    if (v.estado !== 'ativo') return;
    const agora = Date.now();
    v.eventosHora = (v.eventosHora || []).filter((t) => agora - t < 3600_000);
    v.eventosHora.push(agora);
    if (v.eventosHora.length > MAX_EVENTOS_HORA) {
      this.pararScript(v.id);
      this.mudar(v, { estado: 'pausado', situacao: `pausado: mais de ${MAX_EVENTOS_HORA} eventos em 1 h. Deixe o filtro mais específico e retome.` });
      this.registrarNaTrilha(v, { acao: 'Vigia se pausou', resumo: `mais de ${MAX_EVENTOS_HORA} eventos em 1 h`, resultado: 'info' });
      this.emitir({ k: 'vigia', vigia: this.publica(v), acao: 'disparou', resumo: 'Vigia pausado por excesso de eventos' });
      return;
    }
    v.checagens += 1;
    v.checado = agora;
    if (v.quando === 'linha') {
      await this.aoDisparar(v, { situacao: corta(linhas[linhas.length - 1], 160), resumo: 'O script imprimiu:\n' + linhas.join('\n') });
    } else {
      this.mudar(v, { situacao: `rodando · ${corta(linhas[linhas.length - 1], 140)}` });
    }
  }

  async aoSairDoScript(v, codigo, ultimas) {
    this.scripts.delete(v.id);
    v.pid = null;
    if (v.estado !== 'ativo') return;
    const contexto = ultimas.length ? '\nÚltimas linhas:\n' + ultimas.slice(-15).join('\n') : '';
    if (v.quando === 'saiu') {
      v.repetir = false;
      await this.aoDisparar(v, { situacao: `terminou (exit ${codigo})`, resumo: `O script terminou com exit ${codigo}.${contexto}` });
      return;
    }
    // quando "linha": o script acabar encerra o vigia. Silêncio não é sucesso: avisa a conversa (sem executar o "então").
    this.mudar(v, { estado: codigo === 0 ? 'terminou' : 'erro', situacao: `o script terminou (exit ${codigo})` });
    this.registrarNaTrilha(v, { acao: 'Script do vigia terminou', resumo: `exit ${codigo}`, saida: ultimas.slice(-5).join('\n'), resultado: codigo === 0 ? 'ok' : 'erro' });
    v.disparos.push({ t: Date.now(), resumo: `script terminou (exit ${codigo})` });
    this.emitir({ k: 'vigia', vigia: this.publica(v), acao: 'disparou', resumo: `O script do vigia terminou (exit ${codigo})` });
    try {
      await this.disparar(v, { semAcao: true, resumo: `O script do vigia terminou (exit ${codigo}) e o vigia encerrou.${contexto}` });
    } catch { /* conversa indisponível */ }
  }

  encerrar() { for (const id of [...this.scripts.keys()]) this.pararScript(id); }

  // ---- checagens ------------------------------------------------------------
  // -> { disparou, situacao, resumo?, base?, erro? }
  async checar(v, { base = false } = {}) {
    const cwd = v.pasta && fs.existsSync(v.pasta) ? v.pasta : undefined;
    if (v.tipo === 'pr') return this.checarPr(v, cwd, base);
    if (v.tipo === 'ci') return this.checarCi(v, cwd);
    if (v.tipo === 'comando') return this.checarComando(v, cwd, base);
    if (v.tipo === 'claude') return base ? { disparou: false, situacao: 'vou verificar daqui a pouco' } : this.checarComClaude(v, cwd);
    return { erro: 'tipo desconhecido' };
  }

  async checarPr(v, cwd) {
    const args = ['pr', 'view', String(v.alvo.pr), '--json', 'number,title,url,state,reviewDecision,statusCheckRollup,comments,reviews,mergeable,mergeStateStatus,headRefOid'];
    if (v.alvo.repo) args.push('--repo', v.alvo.repo);
    const r = await rodar('gh', args, { cwd });
    if (r.codigo !== 0) return { erro: corta(r.erro || r.saida, 300) };
    const pr = JSON.parse(r.saida);
    if (!v.alvo.repo) v.alvo.repo = (pr.url.match(/github\.com\/([^/]+\/[^/]+)\/pull/) || [])[1];
    const checks = (pr.statusCheckRollup || []).map((c) => ({ nome: c.name || c.context, status: c.status || c.state, conclusao: c.conclusion || c.state }));
    const pendentes = checks.filter((c) => !['COMPLETED', 'SUCCESS', 'FAILURE', 'ERROR', 'NEUTRAL', 'SKIPPED', 'CANCELLED', 'TIMED_OUT'].includes(String(c.status).toUpperCase()) && !['SUCCESS', 'FAILURE', 'ERROR'].includes(String(c.conclusao).toUpperCase()));
    const falhas = checks.filter((c) => ['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED'].includes(String(c.conclusao).toUpperCase()));
    const ciTerminou = checks.length > 0 && pendentes.length === 0;
    const interacoes = (pr.comments || []).length + (pr.reviews || []).length;
    const ultimo = [...(pr.comments || []), ...(pr.reviews || [])].map((c) => ({ quem: c.author?.login, texto: c.body, t: c.createdAt || c.submittedAt }))
      .sort((a, b) => String(a.t).localeCompare(String(b.t))).pop();
    const estadoCi = !checks.length ? 'sem CI' : pendentes.length ? `CI rodando (${checks.length - pendentes.length}/${checks.length})` : falhas.length ? `CI falhou (${falhas.map((f) => f.nome).join(', ')})` : 'CI verde';
    const decisao = { APPROVED: 'aprovado', CHANGES_REQUESTED: 'mudanças pedidas', REVIEW_REQUIRED: 'aguardando review' }[pr.reviewDecision] || 'sem review';
    const situacao = `#${pr.number} ${pr.state === 'OPEN' ? 'aberto' : pr.state === 'MERGED' ? 'mergeado' : 'fechado'} · ${decisao} · ${estadoCi}`;
    const assinatura = hash(`${pr.state}|${pr.reviewDecision}|${estadoCi}|${interacoes}`);
    let disparou = false;
    let resumo = situacao;
    const extra = {};
    switch (v.quando) {
      case 'aprovado': disparou = pr.reviewDecision === 'APPROVED'; resumo = `PR #${pr.number} aprovado (${estadoCi})`; break;
      case 'ci-verde': disparou = ciTerminou && !falhas.length; resumo = `CI do PR #${pr.number} passou`; break;
      case 'ci-falhou': disparou = falhas.length > 0; resumo = `CI do PR #${pr.number} falhou: ${falhas.map((f) => f.nome).join(', ')}`; break;
      case 'ci-terminou': disparou = ciTerminou; resumo = `CI do PR #${pr.number} terminou: ${falhas.length ? `falhou (${falhas.map((f) => f.nome).join(', ')})` : 'verde'}`; break;
      case 'comentario': disparou = v.base != null && interacoes > Number(v.base); resumo = `Novo comentário no PR #${pr.number}${ultimo ? ` de @${ultimo.quem}: "${corta(ultimo.texto, 300)}"` : ''}`; break;
      case 'mergeado': disparou = pr.state === 'MERGED'; resumo = `PR #${pr.number} foi mergeado`; break;
      case 'fechado': disparou = pr.state !== 'OPEN'; resumo = `PR #${pr.number} foi ${pr.state === 'MERGED' ? 'mergeado' : 'fechado'}`; break;
      case 'mudou': disparou = v.base != null && assinatura !== v.base; resumo = `PR #${pr.number} mudou: ${situacao}`; break;
      case 'pronto-merge': {
        const ms = String(pr.mergeStateStatus || '').toUpperCase();
        if (pr.state === 'MERGED') { disparou = true; extra.semAcao = true; resumo = `PR #${pr.number} já foi mergeado (por outra pessoa ou à mão).`; break; }
        if (pr.state === 'CLOSED') { disparou = true; extra.semAcao = true; resumo = `PR #${pr.number} foi fechado sem merge; desliguei o auto merge.`; break; }
        if ((ms === 'CLEAN' || ms === 'HAS_HOOKS') && !falhas.length && !pendentes.length) { disparou = true; extra.prontoMerge = true; resumo = `PR #${pr.number} pronto para merge (${decisao} · ${estadoCi})`; break; }
        const problema = falhas.length ? `o CI falhou (${falhas.map((f) => f.nome).join(', ')})` : ms === 'DIRTY' ? 'tem conflito com a base' : pr.reviewDecision === 'CHANGES_REQUESTED' ? 'pediram mudanças no review' : null;
        if (problema) extra.aviso = { chave: hash(`${problema}|${pr.headRefOid}`), texto: `Auto merge do PR #${pr.number} parado: ${problema}. Continuo de olho e mergeio quando ficar pronto.\n${pr.url}` };
        break;
      }
      default: break;
    }
    const base = v.quando === 'comentario' ? interacoes : v.quando === 'mudou' ? assinatura : undefined;
    return { disparou, situacao, resumo: `${resumo}\n${pr.url}`, base, ...extra };
  }

  async checarCi(v, cwd) {
    const repo = v.alvo.repo ? ['--repo', v.alvo.repo] : [];
    let run;
    if (v.alvo.run) {
      const id = String(v.alvo.run).match(/(\d+)(?:\/job\/\d+)?\/?$/)?.[1] || v.alvo.run;
      const r = await rodar('gh', ['run', 'view', id, ...repo, '--json', 'databaseId,status,conclusion,url,name,headBranch,workflowName'], { cwd });
      if (r.codigo !== 0) return { erro: corta(r.erro || r.saida, 300) };
      run = JSON.parse(r.saida);
    } else {
      const r = await rodar('gh', ['run', 'list', '--branch', v.alvo.branch, '--limit', '1', ...repo, '--json', 'databaseId,status,conclusion,url,name,headBranch,workflowName,createdAt'], { cwd });
      if (r.codigo !== 0) return { erro: corta(r.erro || r.saida, 300) };
      run = JSON.parse(r.saida)[0];
      if (!run) return { disparou: false, situacao: `nenhum run na branch ${v.alvo.branch} ainda` };
      // fixa no run mais recente quando ele aparece (evita disparar com um run antigo já concluído)
      if (!v.alvo.run && v.criado && Date.parse(run.createdAt) < v.criado - 60_000 && run.status === 'completed') {
        return { disparou: false, situacao: `último run (${run.workflowName}) já tinha terminado antes; aguardando um novo` };
      }
      v.alvo.run = String(run.databaseId);
    }
    const terminou = run.status === 'completed';
    const ok = run.conclusion === 'success';
    const situacao = `${run.workflowName || run.name} · ${terminou ? run.conclusion : run.status}`;
    const disparou = terminou && (v.quando === 'terminou' || (v.quando === 'sucesso' && ok) || (v.quando === 'falhou' && !ok));
    let resumo = `CI ${run.workflowName || run.name} (${run.headBranch}) terminou: ${run.conclusion}\n${run.url}`;
    if (disparou && !ok) {
      const log = await rodar('gh', ['run', 'view', String(run.databaseId), ...repo, '--log-failed'], { cwd });
      if (log.saida) resumo += `\n\nFinal do log da falha:\n${log.saida.split('\n').slice(-40).join('\n')}`;
    }
    if (terminou && !disparou && v.quando !== 'terminou') {
      // terminou do jeito "errado" (ex.: esperava sucesso e falhou): encerra avisando
      return { disparou: true, situacao, resumo: `${resumo}\n\n(A condição era "${v.quando}", mas o run terminou como ${run.conclusion}.)` };
    }
    return { disparou, situacao, resumo };
  }

  async checarComando(v, cwd, base) {
    const r = await rodarShell(v.alvo.comando, cwd);
    const saida = r.saida.trim();
    const situacao = `exit ${r.codigo} · ${corta(saida.split('\n').pop() || '(sem saída)', 120)}`;
    const h = hash(saida);
    let disparou = false;
    if (v.quando === 'sucesso') disparou = r.codigo === 0;
    if (v.quando === 'falha') disparou = r.codigo !== 0;
    if (v.quando === 'contem') disparou = saida.includes(v.alvo.texto);
    if (v.quando === 'mudou') disparou = !base && v.base != null && h !== v.base;
    return { disparou, situacao, base: h, resumo: `Comando \`${corta(v.alvo.comando, 120)}\` (${v.quando}): exit ${r.codigo}\n${corta(saida, 1500)}` };
  }

  async checarComClaude(v, cwd) {
    const anterior = v.base ? `\nNa checagem anterior você registrou este estado: ${v.base}\n` : '';
    const prompt = `Você é um vigia. Verifique, SÓ LENDO (nunca envie, poste, clique em enviar, digite em campos ou altere nada), o seguinte:
${v.alvo.verificar}
${anterior}
Condição para disparar: ${v.alvo.condicao || 'a situação descrita acima aconteceu'}.
Use o Claude in Chrome para páginas logadas (Slack, Jira, Teams etc.): carregue as ferramentas com ToolSearch numa chamada,
abra uma aba nova, leia e FECHE a aba no fim. Seja rápido: poucos passos.
Responda no formato pedido: disparou (true/false), resumo (o que viu, em até 3 linhas, com quem/quando e trecho relevante)
e estado (uma linha curta descrevendo o estado atual, para comparar na próxima checagem).`;
    const PROIBIDAS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'mcp__claude-in-chrome__form_input', 'mcp__claude-in-chrome__file_upload', 'mcp__claude-in-chrome__javascript_tool']);
    let resultado = null;
    let erro = null;
    try {
      for await (const msg of query({
        prompt,
        options: {
          cwd: cwd || process.cwd(), model: v.alvo.modelo || 'haiku', maxTurns: 25, settingSources: ['user'], extraArgs: { chrome: null },
          outputFormat: { type: 'json_schema', schema: { type: 'object', additionalProperties: false, required: ['disparou', 'resumo', 'estado'],
            properties: { disparou: { type: 'boolean' }, resumo: { type: 'string' }, estado: { type: 'string' } } } },
          canUseTool: async (nome, input) => {
            if (PROIBIDAS.has(nome)) return { behavior: 'deny', message: 'vigia só lê' };
            if (nome === 'mcp__claude-in-chrome__computer' && ['type', 'key'].includes(input?.action)) return { behavior: 'deny', message: 'vigia não digita' };
            if (nome === 'Bash' || nome === 'PowerShell') {
              const c = String(input?.command || '');
              if (!/^\s*(gh|git|curl|cat|ls|dir|Get-Content|type)\b/i.test(c) || /\b(push|merge|comment|create|delete|close|edit|-X\s*(POST|PUT|DELETE|PATCH))\b/i.test(c)) {
                return { behavior: 'deny', message: 'vigia só roda comandos de leitura' };
              }
            }
            return { behavior: 'allow', updatedInput: input };
          },
        },
      })) {
        if (msg.type === 'result') {
          if (msg.subtype === 'success' && msg.structured_output) resultado = msg.structured_output;
          else if (msg.subtype === 'success') {
            try { resultado = JSON.parse(String(msg.result).match(/\{[\s\S]*\}/)?.[0]); } catch { erro = 'resposta sem formato'; }
          } else erro = msg.subtype;
          v.custo = (v.custo || 0) + (msg.total_cost_usd || 0);
        }
      }
    } catch (e) { erro = e.message; }
    if (erro || !resultado) return { erro: erro || 'sem resultado' };
    return { disparou: !!resultado.disparou, situacao: corta(resultado.estado, 200), resumo: resultado.resumo, base: corta(resultado.estado, 400) };
  }
}

export class ErroVigia extends Error {}

function tituloPadrao(tipo, quando, alvo) {
  if (tipo === 'pr') {
    const n = String(alvo.pr).match(/(\d+)\/?$/)?.[1] || alvo.pr;
    const q = { aprovado: 'ser aprovado', 'ci-verde': 'CI passar', 'ci-falhou': 'CI falhar', 'ci-terminou': 'CI terminar', comentario: 'novo comentário', mergeado: 'ser mergeado', fechado: 'ser fechado', mudou: 'qualquer mudança', 'pronto-merge': 'auto merge quando aprovar' }[quando];
    return `PR #${n}: ${q}`;
  }
  if (tipo === 'ci') return `CI ${alvo.run ? `#${String(alvo.run).match(/(\d+)\/?$/)?.[1] || alvo.run}` : `da branch ${alvo.branch}`}: ${{ terminou: 'terminar', sucesso: 'passar', falhou: 'falhar' }[quando]}`;
  if (tipo === 'script') return `script: ${corta(alvo.filtro ? `linhas com /${alvo.filtro}/` : String(alvo.script).split('\n')[0], 50)}`;
  if (tipo === 'comando') return `\`${corta(alvo.comando, 40)}\`: ${{ sucesso: 'dar certo', falha: 'falhar', contem: `mostrar "${corta(alvo.texto, 20)}"`, mudou: 'mudar a saída' }[quando]}`;
  return corta(alvo.titulo || alvo.verificar, 60);
}
