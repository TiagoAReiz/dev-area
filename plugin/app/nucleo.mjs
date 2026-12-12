// Núcleo do servidor da tela: cria as instâncias uma única vez e publica em globalThis.__devarea.
// O server.mjs (custom server) e os route handlers do Next leem o mesmo objeto, sem duplicar estado.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Sessoes, Erro400 } from './sessoes.mjs';
import { Vigias, ErroVigia, TIPOS as TIPOS_VIGIA } from './vigias.mjs';
import { ferramentasDeVigia } from './ferramentas-mcp.mjs';
import { PontePc, LogPc } from './pc.mjs';
import { execFile } from 'node:child_process';
import { Rede, ehLocal, ehPrivado, nomeDoAparelho, ipsDaRede, estadoTailscale, ligarServeTailscale, instalarTailscale, loginTailscale, abrirNoNavegador } from './rede.mjs';
import { ErroGit, raizDoRepo } from './git.mjs';
import { Tarefas, ErroTarefa } from './tarefas.mjs';
import { Previews, ErroPreview, sugerirComando } from './preview.mjs';
import { Projetos, workfolderPadrao } from './projetos.mjs';
import { criarProjeto, problemaNoNome, ErroProjeto } from './criar-projeto.mjs';
import { Voz, NOTA_VOZ } from './voz.mjs';
import { NOTA_VOZ_JOREL, passarParaJorel, passarParaTaylor, MODOS_JOREL, lerCaderno } from './jorel.mjs';
import { Taylor } from './taylor.mjs';
import { estadoContas, abrirLogin, instalar as instalarIa, IAS, abrirNoVscode, abrirArquivoNoVscode, usarChaveNoGemini, aoExecutar, comando, modeloGeminiPadrao } from './ias.mjs';
import { Contas, ErroConta, statusLogin } from './contas.mjs';
import { decidirAviso, janelaCincoHoras, limiares, nivelDoPct, textosDoAviso, TETO_OPUS_PADRAO } from './avisos.mjs';
import { carregarPesos, contextoFixo, diaLocal } from './gasto.mjs';
import { RegistroUso, paraMs, ultimoSnapshotCodex, limitesCodexAoVivo, itemClaude, itemCodex, itemGemini } from './limites.mjs';
import { Atualizador, ErroAtualizacao } from './atualizar.mjs';
import { Push, ErroPush, ligarNotificacoes } from './push.mjs';
import { criarRegistro as criarRegistroMcp, ErroMcp } from './mcp-registro.mjs';
import { criarCatalogo as criarCatalogoMcp, adicionarDoCatalogo, ErroCatalogo } from './mcp-catalogo.mjs';
import { Auditoria, CATEGORIAS as CATEGORIAS_AUDITORIA, GATILHOS as GATILHOS_AUDITORIA } from './auditoria.mjs';

export function nucleo() {
  const n = globalThis.__devarea;
  if (!n) throw new Error('núcleo do dev-area não iniciado');
  return n;
}

// opcoes (testes): { taylor: { comando, ...ajustes de Taylor }, abrirNoNavegador }
export function iniciarNucleo(opcoes = {}) {
  if (globalThis.__devarea) return globalThis.__devarea;
  const abrirNavegador = opcoes.abrirNoNavegador || abrirNoNavegador;

  const AQUI = path.dirname(fileURLToPath(import.meta.url));
  const PLUGIN = path.resolve(AQUI, '..');
  const DADOS = () => process.env.DEV_AREA_DADOS || path.join(process.env.DEV_AREA_HOME || path.join(os.homedir(), '.dev-area'), 'dados');
  const AREA = process.env.DEV_AREA_HOME || path.join(os.homedir(), '.dev-area');
  const APP = path.join(AREA, 'app');
  const PORTA = Number(process.env.DEV_AREA_PORTA || 4848);
  // Cookie por porta: cookies não separam portas, então um servidor de teste em outra porta sobrescreveria o acesso da tela real.
  const COOKIE = `devarea_${PORTA}`;
  const VERSAO = JSON.parse(fs.readFileSync(path.join(AQUI, 'package.json'), 'utf8')).version;
  fs.mkdirSync(APP, { recursive: true });

  // Token de acesso: protege a API contra outros sites abertos no navegador.
  const arqToken = path.join(APP, 'token');
  if (!fs.existsSync(arqToken)) fs.writeFileSync(arqToken, crypto.randomBytes(24).toString('hex'), { mode: 0o600 });
  const TOKEN = fs.readFileSync(arqToken, 'utf8').trim();

  const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
    '.webp': 'image/webp', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime' };

  // ---- eventos ----------------------------------------------------------------
  const eventos = new EventEmitter();
  eventos.setMaxListeners(0);
  let tarefas;
  const emitir = (sid, ev) => {
    if (ev.k === 'meta' && tarefas) tarefas.aoMudarConversa(ev.meta);
    eventos.emit('ev', { sid, ev });
  };
  let vigias;
  // Trilha de auditoria: cada ação das conversas, agentes, vigias e notificações, com gatilho e resultado (auditoria.mjs).
  const auditoria = new Auditoria({ dir: path.join(APP, 'auditoria'), emitir: (item) => emitir(null, { k: 'auditoria', item }) });
  const contas = new Contas({ arquivo: path.join(APP, 'contas.json'), raiz: path.join(AREA, 'contas') });
  const pontePc = new PontePc();
  const logPc = new LogPc(path.join(APP, 'pc'));
  const mcpRegistro = criarRegistroMcp({ area: AREA, emitir: (...a) => emitir(...a) });
  const mcpCatalogo = criarCatalogoMcp({});
  let conectores = []; // conectores do claude.ai/plugins vistos no init da Taylor (somente leitura no painel /mcp)
  const sessoes = new Sessoes({ contas, mcpRegistro, mcpCatalogo,
    conectoresExternos: (l) => { if (Array.isArray(l)) conectores = l.filter((x) => /claude.ai|plugin:/i.test(x?.name || '')).map((x) => ({ nome: x.name, status: x.status })); }, dir: path.join(APP, 'sessoes'), pluginDir: PLUGIN, emitir,
    mcp: (sessao) => ferramentasDeVigia({ vigias, sessao, aoCriar: (v) => anotarVigia(v, 'criado'), ponte: pontePc, logPc }) });
  sessoes.observar = (s, ev) => auditoria.observar(s, ev);

  // Quando um vigia dispara: manda a instrução para a conversa de origem (ou abre uma nova na pasta).
  async function dispararVigia(v, r) {
    notif.vigia(v, r);
    const texto = `🔔 Vigia "${v.titulo}" disparou.

${r.resumo || r.situacao}

${v.entao && !r.semAcao
    ? `O que você pediu para fazer agora: ${v.entao}`
    : 'Me conte em 1-2 frases o que aconteceu e se precisa de algo meu.'}`;
    let s = v.conversa && sessoes.pegar(v.conversa);
    if (!s && v.pasta && fs.existsSync(v.pasta)) {
      s = await sessoes.criar({ pasta: v.pasta, titulo: `🔔 ${v.titulo}` });
      v.conversa = s.meta.id;
    }
    if (!s) return;
    s.enviar({ texto, conteudo: [{ type: 'text', text: texto }], anexos: [], origem: 'vigia' });
  }
  function anotarVigia(v, acao, resumo) {
    const s = v.conversa && sessoes.pegar(v.conversa);
    if (s) s.registrar({ k: 'vigia', acao, id: v.id, titulo: v.titulo, entao: v.entao, resumo });
  }
  // Uso da assinatura: atualiza ao fim de cada resposta (com folga), quando chega aviso de limite, e a cada 3 min com a tela aberta.
  let tUso;
  const publicarUso = (forcar = true) => {
    clearTimeout(tUso);
    tUso = setTimeout(async () => {
      const uso = await sessoes.uso({ forcar }).catch(() => null);
      if (uso) { emitir(null, { k: 'uso', uso }); avisarUso(uso); }
    }, 2500);
  };
  // Aviso antes de estourar: ao subir de nível (padrão 70% e 90% da janela de 5 h) dá um aviso na tela, uma fala da Taylor
  // e um push com payload mínimo. Uma vez por nível por ciclo da janela (o estado vive em app/aviso-uso.json).
  const arqAviso = path.join(APP, 'aviso-uso.json');
  let ultimoAviso = null;
  const lerAviso = () => { try { return JSON.parse(fs.readFileSync(arqAviso, 'utf8')); } catch { return {}; } };
  function avisarUso(uso) {
    try {
      const j = janelaCincoHoras(uso?.janelas);
      if (!j || !Number.isFinite(Number(j.pct))) return;
      const reseta = paraMs(j.reseta);
      const lim = limiares(sessoes.config().avisoLimite);
      const d = decidirAviso(lerAviso(), { pct: j.pct, reseta: reseta ?? null }, lim);
      try { fs.writeFileSync(arqAviso, JSON.stringify(d.estado)); } catch { /* sem disco: avisa de novo no próximo ciclo */ }
      if (!d.avisar) return;
      const tx = textosDoAviso(d.avisar, j.pct, reseta ?? null);
      ultimoAviso = { nivel: d.avisar, pct: Math.round(j.pct), reseta: reseta ?? null, t: Date.now() };
      emitir(null, { k: 'aviso-uso', ...ultimoAviso, titulo: tx.titulo, corpo: tx.corpo, fala: tx.fala });
      push.notificar({ tipo: 'limite', titulo: tx.titulo, corpo: tx.corpo, url: '/uso', tag: 'limite-5h' }, { chave: `limite:${d.avisar}:${d.estado.ciclo}` }).catch(() => {});
    } catch { /* aviso é só ajuda: nunca derruba o fluxo */ }
  }
  // Notificações push (iPhone/PWA): aparelhos revogados perdem as inscrições no próximo envio.
  let rede;
  const push = new Push({ dir: APP, aparelhoExiste: (id) => id === 'pc' || !!rede?.cfg.aparelhos.some((a) => a.id === id) });
  const notif = ligarNotificacoes({ push });
  push.aoEnviar = ({ evento, enviados, alvos }) => auditoria.registrar({ cat: 'push', gatilho: 'sistema', acao: 'Mandou notificação no celular',
    resumo: [evento.titulo, evento.corpo].filter(Boolean).join(': '), resultado: enviados ? 'ok' : 'erro',
    extra: `${enviados} de ${alvos} aparelho${alvos === 1 ? '' : 's'}`, ferramenta: evento.tipo });
  sessoes.aoTerminarTurno = (s) => { publicarUso(); if (s) notif.turno(s); };
  sessoes.aoPendente = (s, ev) => notif.pendente(s, ev);
  sessoes.aoAgenteTerminar = (s, ok, relatorio) => notif.agente(s, ok, relatorio);
  sessoes.aoLimite = (info) => { emitir(null, { k: 'limite', info }); publicarUso(); };
  setInterval(() => { if (eventos.listenerCount('ev')) publicarUso(false); }, 3 * 60_000).unref();

  // Painel de limites: Claude (uso da assinatura já buscado acima), Codex (app-server ou logs de sessão) e Gemini (contagem local).
  const registroUso = new RegistroUso({ arquivo: path.join(APP, 'limites.json') });
  let cacheCodex = null;
  aoExecutar((ia, r) => {
    const erro = registroUso.anotar(ia, r);
    if (ia === 'codex') cacheCodex = null; // o Codex acabou de mudar o uso
    emitir(null, { k: 'limites', ia, erro });
  });
  // Gasto de tokens (painel /uso): acumula por conversa/dia/hora em limites.json; pesos por modelo configuráveis
  const pesos = () => carregarPesos({ usuario: path.join(APP, 'pesos.json') });
  let tGasto;
  sessoes.aoGasto = (s, linhas) => {
    const m = s.meta;
    registroUso.anotarGasto({ id: m.id, titulo: String(m.titulo || path.basename(m.pasta)).replace(/^🤖\s*/u, ''), pai: m.pai || null, principal: !!m.principal }, linhas, { pesos: pesos() });
    clearTimeout(tGasto);
    tGasto = setTimeout(() => emitir(null, { k: 'gasto' }), 1500);
  };
  function avisoDaJanela(j) {
    const cfg = sessoes.config();
    const lim = limiares(cfg.avisoLimite);
    return { limiares: lim, tetoOpus: cfg.tetoOpus ?? TETO_OPUS_PADRAO, nivel: j ? nivelDoPct(j.pct, lim) : '' };
  }
  function montarGasto() {
    const dia = diaLocal();
    const resumo = registroUso.resumoGasto(dia, { limite: 200 });
    const vivos = new Map(sessoes.lista().map((s) => [s.id, s]));
    const ranking = resumo.ranking.map((r) => {
      const v = vivos.get(r.id);
      const fixo = v ? contextoFixo(v.contexto) : { tokens: 0, categorias: [] };
      return { ...r, status: v?.status || null, modeloAtual: v?.modeloReal || v?.modelo || r.modelo, contextoFixo: fixo.tokens ? fixo : null,
        primeiroTurno: v?.primeiroTurno?.tokens || null, contextoPct: v?.contexto?.pct ?? null };
    });
    const uso = sessoes.cacheUso?.dados || null;
    const janelaDe = (j) => {
      const reseta = paraMs(j.reseta);
      const dur = /5 h/.test(j.rotulo) ? 5 * 3600_000 : /^Semana$/.test(j.rotulo) ? 7 * 86400_000 : 0;
      const gasto = dur && reseta ? registroUso.gastoDesde(reseta - dur) : null;
      return { ...j, reseta: reseta ?? null, gasto };
    };
    return { dia, total: resumo.total, ranking, conversas: resumo.conversas, janelas: (uso?.janelas || []).map(janelaDe), plano: uso?.plano || null, pesos: pesos(), aviso: avisoDaJanela(janelaCincoHoras(uso?.janelas)), ultimoAviso, atualizado: Date.now() };
  }
  async function limitesCodex(forcar) {
    if (!forcar && cacheCodex && Date.now() - cacheCodex.t < 5 * 60_000) return cacheCodex.r;
    const vivo = await limitesCodexAoVivo({ comando }).catch(() => null);
    const r = { vivo, log: vivo ? null : ultimoSnapshotCodex() };
    cacheCodex = { t: Date.now(), r };
    return r;
  }
  async function montarLimites(forcar) {
    const ate = (p, ms) => Promise.race([p, new Promise((ok) => setTimeout(() => ok(null), ms))]);
    const [contasIa, uso] = await Promise.all([
      estadoContas({ forcar }).catch(() => ({})),
      ate(sessoes.uso({ forcar }).catch(() => null), 25_000),
    ]);
    const codex = contasIa.codex?.instalado ? await limitesCodex(forcar) : { vivo: null, log: null };
    const ias = [itemClaude(uso, contasIa.claude)];
    ias.push(itemCodex({ conta: contasIa.codex, ...codex, registro: registroUso }));
    ias.push(itemGemini({ conta: contasIa.gemini, registro: registroUso, modelo: modeloGeminiPadrao() || 'padrão do CLI', limiteDia: process.env.DEV_AREA_GEMINI_LIMITE_DIA }));
    for (const it of ias) it.instalado = contasIa[it.id] ? !!contasIa[it.id].instalado : it.id === 'claude';
    return { ias, atualizado: Date.now() };
  }

  tarefas = new Tarefas({ arquivo: path.join(APP, 'tarefas.json'), emitir: (ev) => emitir(null, ev) });
  const previews = new Previews({ arquivoConfig: path.join(APP, 'preview.json'), emitir });

  // Inicia um card: 1 conversa, ou N versões (melhor de N), cada uma em worktree própria quando o projeto é git.
  async function iniciarTarefa(t, { versoes = 1, modelos = [], ias = [], modo } = {}) {
    if (t.coluna === 'rodando' && t.conversas.some((c) => ['trabalhando', 'esperando'].includes(sessoes.pegar(c.id)?.meta.status))) throw new Erro400('essa tarefa já está rodando');
    const nv = Math.max(1, Math.min(4, Number(versoes) || 1));
    const git = !!(await raizDoRepo(t.pasta));
    if (nv > 1 && !git) throw new Erro400('melhor de N precisa de um repositório git (cada versão roda na sua branch)');
    const novas = [];
    for (let i = 0; i < nv; i++) {
      const ia = IAS[ias[i]] ? ias[i] : 'claude';
      const modelo = ia === 'claude' ? (modelos[i] || t.modelo || '') : '';
      const rotulo = ia !== 'claude' ? IAS[ia].nome : modelo;
      const titulo = nv > 1 ? `${t.titulo} · v${i + 1}${rotulo ? ` (${rotulo})` : ''}` : t.titulo;
      const s = await sessoes.criar({ pasta: t.pasta, modelo, modo: modo || 'acceptEdits', titulo, worktree: git, ia });
      s.meta.tarefa = t.id;
      s.salvarMeta();
      const texto = tarefas.pedido(t, { versao: i + 1, total: nv });
      s.enviar({ texto, conteudo: [{ type: 'text', text: texto }] });
      novas.push({ id: s.meta.id, versao: i + 1, modelo, ia, status: 'trabalhando' });
    }
    t.conversas = novas;
    t.escolhida = nv === 1 ? novas[0].id : null;
    return tarefas.mudar(t.id, { coluna: 'rodando' });
  }

  // Melhor de N: fica com uma versão; as outras perdem a worktree e são arquivadas.
  async function escolherVersao(t, conversa) {
    if (!t.conversas.some((c) => c.id === conversa)) throw new Erro400('essa conversa não é desta tarefa');
    const avisos = [];
    for (const c of t.conversas) {
      if (c.id === conversa) continue;
      const s = sessoes.pegar(c.id);
      if (!s) continue;
      try { if (s.meta.worktree && !s.meta.worktree.removida) await s.removerWorktree(); else await s.configurar({ arquivada: true }); }
      catch (e) { avisos.push(`v${c.versao}: ${e.message}`); }
    }
    t.conversas = t.conversas.filter((c) => c.id === conversa);
    return { tarefa: tarefas.mudar(t.id, { escolhida: conversa }), avisos };
  }

  // Atualização rápida: baixa a versão nova e troca este servidor por ela na mesma porta (ver atualizar.mjs).
  const atualizador = new Atualizador({ versaoAtual: VERSAO, appDir: AQUI, porta: PORTA, arqPendente: path.join(APP, 'atualizacao.json'),
    arqLog: path.join(APP, 'servidor.log'), sessoes: () => sessoes.lista(), emitir: (ev) => emitir(null, ev), encerrar: () => encerrar() });

  vigias = new Vigias({ arquivo: path.join(APP, 'vigias.json'), pluginDir: PLUGIN, disparar: dispararVigia, auditar: (item) => auditoria.registrar(item),
    emitir: (ev) => { emitir(null, ev); if (ev.acao === 'cancelado') anotarVigia(ev.vigia, 'cancelado'); } });

  // Contexto git/GitHub de uma pasta (para pré-preencher vigias de PR/CI)
  const rodar = (cmd, args, cwd) => new Promise((ok) => execFile(cmd, args, { cwd, timeout: 15000, windowsHide: true }, (e, out) => ok(e ? '' : String(out).trim())));
  async function contexto(pasta) {
    if (!pasta || !fs.existsSync(pasta)) return {};
    const [branch, prJson] = await Promise.all([
      rodar('git', ['rev-parse', '--abbrev-ref', 'HEAD'], pasta),
      rodar('gh', ['pr', 'view', '--json', 'number,title,url'], pasta),
    ]);
    let pr = null;
    try { pr = prJson ? JSON.parse(prJson) : null; } catch { /* sem PR */ }
    const repo = pr?.url?.match(/github\.com\/([^/]+\/[^/]+)\/pull/)?.[1] || (await rodar('gh', ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'], pasta));
    return { branch, pr, repo };
  }

  // Auto merge: mergeia agora se o PR estiver pronto; senão cria um vigia que mergeia quando ficar pronto.
  // Sem PR ainda: pede ao Claude para abrir (no formato do perfil) e ligar o auto merge.
  async function autoMerge(s, metodo = 'merge') {
    const cwd = s.meta.pasta;
    let pr = null;
    try { pr = JSON.parse(await rodar('gh', ['pr', 'view', '--json', 'number,url,state,mergeStateStatus,reviewDecision,title'], cwd) || 'null'); } catch { pr = null; }
    if (!pr) {
      const texto = `Abra o PR desta branch (siga a skill pr e o meu perfil). Assim que estiver aberto, ligue o auto merge: crie um vigia com vigia_criar (tipo pr, quando pronto-merge, acao merge, metodo ${metodo}) para mergear sozinho quando aprovarem e o CI passar.`;
      s.enviar({ texto, conteudo: [{ type: 'text', text: texto }] });
      return { semPr: true };
    }
    if (pr.state !== 'OPEN') throw new Erro400(`o PR #${pr.number} está ${pr.state === 'MERGED' ? 'mergeado' : 'fechado'}`);
    const repo = pr.url.match(/github\.com\/([^/]+\/[^/]+)\/pull/)?.[1];
    // cria o vigia: se já estiver pronto, ele mergeia na hora (a checagem inicial dispara)
    const v = await vigias.criar({ tipo: 'pr', quando: 'pronto-merge', acao: 'merge', metodo, alvo: { pr: String(pr.number), repo },
      titulo: `Auto merge PR #${pr.number}`, conversa: s.meta.id, pasta: s.meta.pasta, horas: 24 * 14 });
    anotarVigia(v, 'criado');
    return { pr: pr.number, url: pr.url, vigia: v.id, estado: v.estado, situacao: v.situacao };
  }

  // Issues abertas do projeto (bloco de /api/issues). Erros viram Erro400 (status 400 com { erro }).
  async function issues(params) {
    const pasta = params.get('pasta');
    if (!pasta || !fs.existsSync(pasta)) throw new Erro400('escolha o projeto');
    const saida = await rodar('gh', ['issue', 'list', '--state', 'open', '--limit', '50', '--json', 'number,title,body,url,labels,assignees'], pasta);
    if (!saida) throw new Erro400('não consegui listar as issues (o projeto tem remote no GitHub? o gh está logado?)');
    const ja = new Set(tarefas.todas().map((x) => x.origem?.url).filter(Boolean));
    return { issues: JSON.parse(saida).map((i) => ({ ...i, noQuadro: ja.has(i.url) })) };
  }

  // ---- anexos -----------------------------------------------------------------
  const IMAGENS = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
  async function salvarAnexo(sessao, { nome: nomeBruto, tipo, dados }) {
    const nome = String(nomeBruto || 'arquivo').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 120) || 'arquivo';
    const dir = path.join(APP, 'anexos', sessao.meta.id);
    fs.mkdirSync(dir, { recursive: true });
    const id = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const arq = path.join(dir, `${id}-${nome}`);
    fs.writeFileSync(arq, dados);
    return { id, nome, tipo, tamanho: dados.length, caminho: arq, url: `/anexos/${sessao.meta.id}/${path.basename(arq)}` };
  }
  function montarConteudo(sessao, texto, idsAnexos) {
    const dir = path.join(APP, 'anexos', sessao.meta.id);
    const anexos = [];
    const blocos = [];
    const notas = [];
    for (const id of idsAnexos || []) {
      const arqNome = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => f.startsWith(`${id}-`)) : null;
      if (!arqNome) continue;
      const arq = path.join(dir, arqNome);
      const nome = arqNome.slice(id.length + 1);
      const ext = path.extname(nome).toLowerCase();
      const tipo = TIPOS[ext] || 'application/octet-stream';
      const tam = fs.statSync(arq).size;
      anexos.push({ nome, tipo, url: `/anexos/${sessao.meta.id}/${arqNome}` });
      const caminho = arq.replace(/\\/g, '/');
      if (IMAGENS.has(tipo) && tam <= 5 * 1024 * 1024) {
        blocos.push({ type: 'image', source: { type: 'base64', media_type: tipo, data: fs.readFileSync(arq).toString('base64') } });
        notas.push(`- imagem "${nome}" (acima; arquivo em ${caminho})`);
      } else if (tipo === 'application/pdf' && tam <= 25 * 1024 * 1024) {
        blocos.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: fs.readFileSync(arq).toString('base64') }, title: nome });
        notas.push(`- PDF "${nome}" (acima; arquivo em ${caminho})`);
      } else if (tipo.startsWith('video/')) {
        notas.push(`- vídeo "${nome}" em ${caminho}: para entender, extraia os quadros com a ferramenta de vídeo da tela`);
      } else {
        notas.push(`- arquivo "${nome}" (${Math.round(tam / 1024)} KB) em ${caminho}: leia se precisar`);
      }
    }
    let txt = texto || '';
    if (notas.length) txt += `${txt ? '\n\n' : ''}Anexos:\n${notas.join('\n')}`;
    blocos.push({ type: 'text', text: txt || '(sem texto)' });
    return { conteudo: blocos, anexos };
  }

  // ---- pastas e sessões do terminal ----------------------------------------------
  let cacheRepos = null;
  function reposConhecidos() {
    if (cacheRepos && Date.now() - cacheRepos.t < 60_000) return cacheRepos.lista;
    const home = os.homedir();
    const achados = new Set();
    const varrer = (dir, prof) => {
      let itens = [];
      try { itens = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      if (itens.some((i) => i.name === '.git')) { achados.add(dir); return; }
      if (prof === 0) return;
      for (const i of itens) {
        if (!i.isDirectory() || i.name.startsWith('.') || ['node_modules', 'AppData', 'Library', 'Application Data'].includes(i.name)) continue;
        varrer(path.join(dir, i.name), prof - 1);
      }
    };
    varrer(home, 3);
    cacheRepos = { t: Date.now(), lista: [...achados] };
    return cacheRepos.lista;
  }
  const voz = new Voz(AREA, { config: () => sessoes.config() });
  const projetos = new Projetos({
    // worktrees das conversas ficam de fora: vale o repo principal
    pastasLocais: () => [...sessoes.lista().map((s) => s.worktree?.raiz || s.pasta), ...tarefas.todas().map((t) => t.pasta),
      ...sessoesTerminal().map((s) => s.pasta).filter((p) => p && !p.includes(`${path.sep}worktrees${path.sep}`)), ...reposConhecidos()],
    workfolder: () => sessoes.config().workfolder || workfolderPadrao(),
  });
  function sugerirPastas(q) {
    const recentes = sessoes.lista().map((s) => s.pasta);
    for (const s of sessoesTerminal()) if (s.pasta) recentes.push(s.pasta);
    if (q && (path.isAbsolute(q) || q.startsWith('~'))) {
      const abs = q.startsWith('~') ? path.join(os.homedir(), q.slice(1)) : q;
      const pai = /[\\/]$/.test(abs) ? abs : path.dirname(abs);
      const prefixo = /[\\/]$/.test(abs) ? '' : path.basename(abs).toLowerCase();
      try {
        return fs.readdirSync(pai, { withFileTypes: true })
          .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name.toLowerCase().startsWith(prefixo))
          .slice(0, 30).map((d) => path.join(pai, d.name));
      } catch { return []; }
    }
    const todos = [...new Set([...recentes, ...reposConhecidos()])];
    const f = (q || '').toLowerCase();
    return todos.filter((p) => !f || p.toLowerCase().includes(f)).slice(0, 30);
  }
  // Sessões do Claude Code abertas no terminal (vêm dos hooks do plugin em ~/.dev-area/sessoes/*.log)
  function sessoesTerminal() {
    const dir = path.join(AREA, 'sessoes');
    if (!fs.existsSync(dir)) return [];
    const daTela = sessoes.claudeSids();
    const lista = [];
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.log')) continue;
      const sid = f.slice(0, -4);
      if (daTela.has(sid)) continue;
      let linhas;
      try { linhas = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { continue; }
      const s = { sid, status: 'trabalhando', agentes: 0, t: 0 };
      const ag = new Set();
      for (const e of linhas) {
        s.t = Math.max(s.t, e.t * 1000);
        if (e.cwd) s.pasta = e.cwd;
        if (e.e === 'prompt') { s.pedido = e.v; s.status = 'trabalhando'; }
        if (e.e === 'retomou' || e.e === 'skill') s.status = 'trabalhando';
        if (e.e === 'skill') s.padrao = e.v.replace(/^dev-area:/, '');
        if (e.e === 'agente+') ag.add(e.id || e.v);
        if (e.e === 'agente-') ag.delete(e.id || e.v);
        if (e.e === 'aviso') s.status = 'esperando';
        if (e.e === 'parou') { s.status = 'pronta'; ag.clear(); }
        if (e.e === 'fim') s.fim = true;
      }
      s.agentes = ag.size;
      if (s.fim || Date.now() - s.t > 12 * 3600 * 1000) continue;
      if (s.status === 'trabalhando' && Date.now() - s.t > 30 * 60 * 1000) s.status = 'parada';
      lista.push(s);
    }
    return lista.sort((a, b) => b.t - a.t);
  }

  // ---- rede e autorização --------------------------------------------------------
  rede = new Rede({ dir: APP });

  function cookie(req, nome) {
    const hdr = req.headers.cookie || '';
    const m = hdr.match(new RegExp(`(?:^|;\\s*)${nome}=([^;]+)`));
    return m ? m[1] : null;
  }
  // Quem fez o pedido. Um repasse local (tailscale serve / proxy) chega de 127.0.0.1 mas NÃO é o dono do computador:
  // vale o IP do cliente que o proxy informa, e ele precisa de chave de aparelho como qualquer celular.
  function origemReq(req) {
    const sock = req.socket.remoteAddress;
    if (!ehLocal(sock)) return sock;
    const ts = req.headers['tailscale-user-login'];
    const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (ts || xff) return xff && !ehLocal(xff) ? xff : 'proxy';
    return sock;
  }
  const ehLocalReq = (req) => ehLocal(origemReq(req));

  function autorizado(req) {
    const c = cookie(req, COOKIE);
    if (!c) return false;
    const local = ehLocalReq(req);
    const okToken = local && c.length === TOKEN.length && crypto.timingSafeEqual(Buffer.from(c), Buffer.from(TOKEN));
    if (!okToken && !(rede.cfg.ativo && rede.aparelhoValido(c, origemReq(req)))) return false;
    if (req.method !== 'GET') {
      // mesma origem: o Origin tem que ser o próprio endereço que o navegador usou
      const origem = req.headers.origin;
      const hosts = [req.headers.host, req.headers['x-forwarded-host']].filter(Boolean);
      if (origem && !hosts.some((h) => origem === `http://${h}` || origem === `https://${h}`)) return false;
    }
    return true;
  }

  // Id do aparelho dono do cookie (para as inscrições de push): 'pc' para o próprio computador, null sem acesso.
  function aparelhoDoCookie(cabecalho, local) {
    const m = String(cabecalho || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
    const c = m ? m[1] : null;
    if (!c) return null;
    if (local && c.length === TOKEN.length && crypto.timingSafeEqual(Buffer.from(c), Buffer.from(TOKEN))) return 'pc';
    return rede.aparelhoDaChave(c)?.id || null;
  }

  function statusDoErro(e) {
    if (e instanceof ErroAtualizacao) return e.status;
    const erros400 = [Erro400, ErroVigia, ErroGit, ErroTarefa, ErroPreview, ErroProjeto, ErroConta, ErroPush, ErroMcp, ErroCatalogo];
    return erros400.some((C) => e instanceof C) ? 400 : 500;
  }

  // Acesso pelo celular: escuta também nos IPs da rede local (só quando ligado), com o mesmo handler do servidor principal.
  // Escutar no IP específico (e não em 0.0.0.0) não conflita com a porta já aberta em 127.0.0.1.
  const servidoresRede = new Map();
  let servidorPrincipal = null;
  const registrarServidor = (srv) => { servidorPrincipal = srv; };
  async function ligarRede() {
    const atender = servidorPrincipal?.listeners('request')[0];
    if (!atender) throw new Error('servidor principal não registrado');
    for (const { ip } of ipsDaRede()) {
      if (servidoresRede.has(ip)) continue;
      await new Promise((ok) => {
        const srv = http.createServer(atender);
        srv.once('error', (e) => { console.error(`rede ${ip}: ${e.message}`); ok(); });
        srv.listen(PORTA, ip, () => { servidoresRede.set(ip, srv); console.log(`acesso pela rede em http://${ip}:${PORTA}`); ok(); });
      });
    }
  }
  function desligarRede() {
    for (const [ip, srv] of servidoresRede) { srv.close(); srv.closeAllConnections?.(); servidoresRede.delete(ip); }
  }

  // "Olá Taylor": abre uma conversa nova em modo voz; "Taylor" e "Taylor, para" viram eventos para a tela.
  async function aoDespertar() {
    voz.aquecer();
    const cfg = sessoes.config();
    const s = await sessoes.criar({ pasta: cfg.taylorPasta || os.homedir(), modo: cfg.taylorModo || 'bypassPermissions', titulo: 'Taylor' });
    const id = s.meta.id;
    auditoria.registrar({ cat: 'sessao', gatilho: 'voz', acao: 'Acordou com "Olá Taylor"', resumo: `abriu uma conversa de voz em ${path.basename(s.meta.pasta || '') || 'casa'}`,
      resultado: 'ok', ator: { tipo: 'taylor', id, nome: 'Taylor' }, pasta: s.meta.pasta, extra: `modo ${s.meta.modo || cfg.taylorModo || 'bypassPermissions'}` });
    emitir(null, { k: 'taylor', acao: 'despertar', sessao: id });
    if (eventos.listenerCount('ev') === 0) abrirNavegador(`http://127.0.0.1:${PORTA}/conversa/${id}?taylor=1`);
  }
  const taylor = new Taylor({ area: AREA, ...(opcoes.taylor || {}), log: (m) => console.error(m),
    aoDespertar, aoNome: ({ conf } = {}) => emitir(null, { k: 'taylor', acao: 'nome', ...(typeof conf === 'number' ? { conf } : {}) }), aoParar: () => emitir(null, { k: 'taylor', acao: 'parar' }) });
  if (sessoes.config().taylorOuvir !== false) { taylor.ligar(); if (taylor.estado().instalada) voz.aquecer(); }

  // Desliga tudo (sessões, vigias, previews, portas) e sai. Usado por /api/desligar, sinais e pela atualização.
  let encerrando = false;
  function encerrar() {
    if (encerrando) return;
    encerrando = true;
    sessoes.encerrarTodas();
    auditoria.encerrar();
    pontePc.fechar();
    taylor.desligar();
    voz.fechar();
    vigias.encerrar();
    previews.pararTodos();
    desligarRede();
    eventos.emit('encerrar');
    if (servidorPrincipal) {
      servidorPrincipal.close();
      servidorPrincipal.closeAllConnections?.();
    }
    setTimeout(() => process.exit(0), 300);
  }

  const n = {
    VERSAO, PORTA, COOKIE, TOKEN, AREA, APP, PLUGIN, DADOS, AQUI, TIPOS,
    sessoes, mcpRegistro, mcpCatalogo, mcpAdicionarDoCatalogo: (a) => adicionarDoCatalogo({ registro: mcpRegistro, catalogo: mcpCatalogo, ...a }), conectoresMcp: () => conectores, montarGasto, vigias, tarefas, previews, contas, rede, projetos, voz, taylor, atualizador, registroUso, push, aparelhoDoCookie,
    auditoria, CATEGORIAS_AUDITORIA, GATILHOS_AUDITORIA,
    TIPOS_VIGIA,
    eventos, emitir,
    ligarRede, desligarRede, servidoresRede, registrarServidor, encerrar,
    autoMerge, contexto, montarLimites, sugerirPastas, sessoesTerminal, reposConhecidos,
    salvarAnexo, montarConteudo, issues, statusDoErro,
    iniciarTarefa, escolherVersao, anotarVigia, rodar,
    ehLocal, ehPrivado, origemReq, ehLocalReq, autorizado, nomeDoAparelho,
    // usados por rotas (rede, contas, projetos, voz, sessões): os route handlers não importam os módulos de back
    ipsDaRede, estadoTailscale, ligarServeTailscale, instalarTailscale, loginTailscale, abrirNoNavegador,
    estadoContas, abrirLogin, instalarIa, IAS, abrirNoVscode, abrirArquivoNoVscode, usarChaveNoGemini, statusLogin, comando,
    criarProjeto, problemaNoNome, workfolderPadrao, sugerirComando, raizDoRepo, NOTA_VOZ, NOTA_VOZ_JOREL, passarParaJorel, passarParaTaylor, MODOS_JOREL, lerCaderno,
    Erro400, ErroAtualizacao, ErroProjeto, ErroConta,
  };
  globalThis.__devarea = n;
  return n;
}
