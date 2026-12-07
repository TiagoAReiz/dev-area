// Tela do dev-area: lista de conversas + chat com o Claude Code.
import { criarVoz } from './voz.js';
import { criarAtualizador } from './atualizar.js';
let voz = null;
let atualizador = null;
const $ = (s) => document.querySelector(s);
const el = (tag, attrs = {}, ...filhos) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const f of filhos.flat()) if (f != null && f !== false) e.append(f);
  return e;
};

const IAS_OPCOES = [['claude', 'Claude'], ['codex', 'Codex'], ['gemini', 'Gemini']];
const NOME_IA = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini' };
const MODELOS = [['', 'Modelo padrão'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
const MODOS = [['default', 'Pede permissão'], ['acceptEdits', 'Aceita edições'], ['plan', 'Só planeja'], ['bypassPermissions', 'Liberado (sem perguntar)']];
const STATUS = { nova: 'nova', trabalhando: 'trabalhando', esperando: 'precisa de você', pronta: 'pronta', parada: 'parada', erro: 'erro', limite: 'esperando o limite' };
const STATUS_AG = { rodando: 'rodando', pausado: 'pausado', concluido: 'concluído', falhou: 'falhou', parado: 'parado', interrompido: 'interrompido' };
const CHIPS = [
  ['Implementar', 'Implementa '],
  ['Abrir PR', 'Abre um PR com as mudanças atuais.'],
  ['Meus PRs', 'Como estão meus PRs abertos? CI, reviews e o que falta pra cada um.'],
  ['Revisar', 'Revisa as mudanças atuais procurando bugs e o que dá pra simplificar.'],
  ['GMUD', 'Abre a GMUD para '],
  ['Entender o projeto', 'Me explica a arquitetura deste projeto: módulos, fluxos e onde fica cada coisa.'],
  ['Brainstorm', 'Quero pensar junto sobre '],
  ['Responder mensagem', 'Responde no Slack '],
  ['Vídeo / link', 'Assiste e me explica o passo a passo: '],
  ['Ficar de olho', 'Fica de olho em '],
];
const EFFORTS = [['', 'Effort padrão'], ['low', 'Effort low'], ['medium', 'Effort medium'], ['high', 'Effort high'], ['xhigh', 'Effort xhigh'], ['max', 'Effort max']];
const QUANDO = {
  aprovado: 'for aprovado', 'ci-verde': 'o CI passar', 'ci-falhou': 'o CI falhar', 'ci-terminou': 'o CI terminar (qualquer resultado)',
  comentario: 'tiver comentário/review novo', mergeado: 'for mergeado', fechado: 'for fechado ou mergeado', mudou: 'qualquer coisa mudar',
  terminou: 'terminar (qualquer resultado)', sucesso: 'der certo', falhou: 'falhar', falha: 'falhar', contem: 'a saída mostrar o texto',
  condicao: 'a condição acontecer',
  linha: 'imprimir uma linha (que bata o filtro)', saiu: 'o script terminar',
};

const estado = {
  sessoes: new Map(), terminal: [], atual: null, termAtual: null, visao: 'inicio',
  eventos: [], pendentes: new Set(), delta: '', anexos: [], filtro: '',
  versao: '', notifPedida: false, vigias: new Map(), tiposVigia: {},
  uso: null, limites: null, limite: null, limiteDispensado: null, popCtx: null, agAberto: new Map(),
};

// replaceChildren/append transformam null em texto "null": filtra antes
const trocar = (no, ...filhos) => no.replaceChildren(...filhos.flat().filter((f) => f != null && f !== false));

// ---------------------------------------------------------------- API
async function api(metodo, url, corpo, headers = {}) {
  const r = await fetch(url, {
    method: metodo,
    headers: corpo instanceof Blob ? headers : { 'content-type': 'application/json', ...headers },
    body: corpo == null ? undefined : corpo instanceof Blob ? corpo : JSON.stringify(corpo),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || `erro ${r.status}`);
  return j;
}
function toast(txt, ms = 2600) {
  const t = $('#toast'); t.textContent = txt; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms);
}

// ---------------------------------------------------------------- formatação
function quando(t) {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'agora';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  const d = new Date(t); return `${d.getDate()}/${d.getMonth() + 1}`;
}
const ha = (t) => (quando(t) === 'agora' ? 'agora' : `há ${quando(t)}`);
function quandoFuturo(t) {
  const s = Math.round((t - Date.now()) / 1000);
  if (s <= 5) return 'agora';
  if (s < 90) return `em ${s}s`;
  return `em ${Math.round(s / 60)} min`;
}
const nomePasta = (p) => (p || '').split(/[\\/]/).filter(Boolean).pop() || p;
const segundos = (ms) => (!ms ? '' : ms < 60000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60000)}min ${Math.round((ms % 60000) / 1000)}s`);
const iconeTipo = (t) => (t.startsWith('video/') ? '🎬' : t === 'application/pdf' ? '📄' : t.startsWith('image/') ? '🖼' : '📎');
function tokens(n) {
  if (n == null) return '—';
  if (n >= 1e6) return `${(n / 1e6).toFixed(n % 1e6 ? 1 : 0).replace('.', ',')}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}
function relogio(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
function paraMs(t) {
  if (t == null || t === '') return null;
  if (typeof t === 'number') return t < 1e12 ? t * 1000 : t;
  const n = Number(t);
  if (!Number.isNaN(n)) return n < 1e12 ? n * 1000 : n;
  const d = Date.parse(t); return Number.isNaN(d) ? null : d;
}
function emQuanto(t) {
  const ms = paraMs(t);
  if (ms == null) return '';
  const min = Math.round((ms - Date.now()) / 60000);
  if (min <= 0) return 'em instantes';
  if (min < 60) return `em ${min} min`;
  if (min < 1440) return `em ${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`;
  return `em ${Math.floor(min / 1440)}d ${Math.floor((min % 1440) / 60)}h`;
}
function horaLocal(t) {
  const ms = paraMs(t);
  if (ms == null) return '';
  const d = new Date(ms); const hoje = new Date();
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === hoje.toDateString() ? `hoje ${hora}` : `${d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })} ${hora}`;
}
const nivelCtx = (pct) => (pct >= 90 ? 'n90' : pct >= 70 ? 'n70' : '');

// ---------------------------------------------------------------- tempo real
function conectar() {
  const es = new EventSource('/api/eventos');
  const con = (on) => {
    const c = $('#conexao');
    c.className = `conexao ${on ? 'on' : 'off'}`;
    c.querySelector('span').textContent = on ? 'conectado' : 'sem conexão, tentando…';
    c.title = on ? 'conectado ao servidor da tela' : 'sem conexão com o servidor da tela (reconecta sozinho)';
  };
  es.onopen = () => { con(true); carregarEstado(); carregarUso(); setTimeout(() => carregarLimites(), 3000); };
  es.onerror = () => con(false);
  es.onmessage = (m) => {
    const { sid, ev } = JSON.parse(m.data);
    if (ev.k === 'uso') { estado.uso = ev.uso; desenharUso(); return; }
    if (ev.k === 'atualizacao') { atualizador?.aoEvento(ev.atualizacao); return; }
    if (ev.k === 'rede') { if (!$('#modal-celular').hidden) desenharCelular(ev.rede); return; }
    if (ev.k === 'limite') { aoLimite(ev.info); return; }
    if (ev.k === 'limites') { aoMudarLimites(ev); return; }
    if (ev.k === 'meta') { atualizarMeta(ev.meta); return; }
    if (ev.k === 'apagada') { estado.sessoes.delete(sid); if (estado.atual === sid) irInicio(); desenharLista(); return; }
    if (ev.k === 'vigia') { aoMudarVigia(ev); return; }
    if (ev.k === 'tarefa') { aoMudarTarefa(ev); return; }
    if (ev.k === 'config') { estado.config = ev.config; return; }
    if (ev.k === 'contas') { api('GET', '/api/estado').then((j) => { estado.contas = j.contas || {}; desenharCabecalho(); }).catch(() => {}); if (!$('#modal-contas').hidden) desenharContas(); return; }
    if (ev.k === 'projeto-novo') { if (!$('#modal-projeto').hidden) $('#pn-progresso').textContent = ev.texto; return; }
    if (ev.k === 'preview') { estado.previews[sid] = { ...(estado.previews[sid] || {}), preview: ev.preview }; if (sid === estado.atual) desenharBotaoPreview(); return; }
    if (sid !== estado.atual) return;
    if (ev.k === 'delta') { estado.delta = ev.texto; desenharDelta(); voz?.aoDelta(ev.texto); return; }
    if (ev.k === 'texto' || ev.k === 'fim') estado.delta = '';
    if (ev.k === 'fim' || (ev.k === 'aviso' && /Descartei|Voltei|Worktree/.test(ev.texto || ''))) atualizarDiff(sid);
    if (ev.k === 'permissao' || ev.k === 'pergunta') estado.pendentes.add(ev.id);
    if (ev.k === 'resposta') estado.pendentes.delete(ev.id);
    estado.eventos.push(ev);
    desenharLinha();
    voz?.aoEvento(ev);
  };
  setInterval(carregarTerminal, 5000);
}
async function carregarEstado() {
  const j = await api('GET', '/api/estado');
  if (atualizador?.aoEstado(j, estado.versao)) return; // servidor voltou numa versão nova: recarrega
  estado.versao = j.versao; $('#versao').textContent = `tela ${j.versao}`;
  estado.contas = j.contas || {};
  // no celular (acesso pela rede) a configuração de rede não aparece
  estado.local = j.local !== false;
  $('#btn-celular').hidden = !estado.local;
  document.body.classList.toggle('remoto', !estado.local);
  estado.sessoes = new Map(j.sessoes.map((s) => [s.id, s]));
  estado.terminal = j.terminal;
  estado.vigias = new Map((j.vigias || []).map((v) => [v.id, v]));
  estado.tarefas = new Map((j.tarefas || []).map((x) => [x.id, x]));
  estado.config = j.config || { compactarEm: 75 };
  contarQuadro();
  estado.tiposVigia = j.tiposVigia || {};
  desenharLista(); desenharRecentes(); atualizarTitulo();
  if (estado.visao === 'agentes') desenharTodosAgentes();
  if (estado.atual && estado.sessoes.has(estado.atual)) abrirSessao(estado.atual, { manterRolagem: true });
}
async function carregarTerminal() {
  try {
    const j = await api('GET', '/api/estado');
    estado.terminal = j.terminal;
    estado.vigias = new Map((j.vigias || []).map((v) => [v.id, v]));
    desenharLista();
  } catch { /* offline */ }
}
async function carregarUso(forcar = false) {
  try {
    const j = await api('GET', `/api/uso${forcar ? '?forcar' : ''}`);
    estado.uso = j.uso || null;
  } catch { /* sem uso */ }
  desenharUso();
}

function atualizarMeta(meta) {
  const antes = estado.sessoes.get(meta.id);
  estado.sessoes.set(meta.id, meta);
  if (antes && antes.status !== meta.status) avisarMudanca(meta);
  desenharLista();
  if (meta.id === estado.atual) {
    desenharCabecalho();
    desenharAgentes();
    if (antes && antes.status !== meta.status) desenharLinha({ rolar: false });
    else atualizarCartoesAgente();
  }
  if (estado.visao === 'agentes') desenharTodosAgentes();
  // quadro: redesenha só se a conversa é de uma tarefa e algo visível mudou (status ou agentes)
  if (estado.visao === 'quadro' && meta.tarefa && (!antes || antes.status !== meta.status || antes.agentesAtivos !== meta.agentesAtivos)) {
    if (meta.status === 'pronta') atualizarDiff(meta.id);
    desenharQuadro();
  }
  atualizarTitulo();
}
async function acaoLimite(id, acao) {
  try { await api('POST', `/api/sessoes/${id}/limite`, { acao }); } catch (e) { toast(e.message); }
}
function atualizarTitulo() {
  const n = [...estado.sessoes.values()].filter((s) => s.status === 'esperando').length;
  document.title = n ? `(${n}) dev-area` : 'dev-area';
}
function avisarMudanca(meta) {
  if (!['esperando', 'pronta', 'erro', 'limite'].includes(meta.status)) return;
  if (!document.hidden && meta.id === estado.atual) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const n = new Notification(meta.titulo || 'dev-area', {
    body: meta.status === 'esperando' ? 'Precisa de você (permissão ou pergunta)' : meta.status === 'erro' ? 'Parou com erro'
      : meta.status === 'limite' ? `Limite da assinatura: continua sozinha às ${horaCurta(meta.retomarEm)}`
      : meta.agentesAtivos ? `Respondeu; ${meta.agentesAtivos} agente(s) seguem rodando` : 'Terminou',
    tag: meta.id,
  });
  n.onclick = () => { window.focus(); abrirSessao(meta.id); n.close(); };
}
function horaCurta(ms) { return ms ? new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '?'; }
function pedirNotificacao() {
  if (estado.notifPedida || !('Notification' in window) || Notification.permission !== 'default') return;
  estado.notifPedida = true;
  Notification.requestPermission();
}

// ---------------------------------------------------------------- lista lateral
const ativosDe = (s) => s.agentesAtivos || 0;
const totalAtivos = () => [...estado.sessoes.values()].reduce((t, s) => t + ativosDe(s), 0);
const clicavel = (attrs, ...filhos) => el('div', { ...attrs, tabindex: '0', role: 'button',
  onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); attrs.onclick(e); } } }, ...filhos);

function itemSessao(s) {
  const ag = ativosDe(s);
  const ocupada = ['trabalhando', 'esperando'].includes(s.status);
  const classePonto = ag && !ocupada ? 'rodando' : s.status;
  const pct = s.contexto?.pct;
  const nv = pct != null ? nivelCtx(pct) : '';
  const statusTxt = STATUS[s.status] || s.status;
  return clicavel({ class: `item${s.id === estado.atual ? ' ativo' : ''}${s.status === 'esperando' ? ' precisa' : ''}`,
    'data-sid': s.id, onclick: () => abrirSessao(s.id),
    title: `${s.pasta}${pct != null ? `\nContexto: ${tokens(s.contexto.usados)} de ${tokens(s.contexto.max)} (${pct}%)` : ''}${ag ? `\n${ag} agente(s) rodando` : ''}`,
    'aria-label': `${s.titulo || 'Nova conversa'}: ${statusTxt}${ag ? `, ${ag} agentes rodando` : ''}` },
  el('span', { class: `ponto ${classePonto}`, 'aria-hidden': 'true' }),
  el('span', { class: 't', textContent: s.titulo || 'Nova conversa' }),
  el('span', { class: 'q', textContent: quando(s.atualizada) }),
  el('span', { class: 's' },
    el('span', { class: 'txt', textContent: `${nomePasta(s.pasta)} · ${statusTxt}` }),
    ag ? el('span', { class: 'ag-tag', textContent: `${ag} agente${ag > 1 ? 's' : ''} rodando` }) : null,
    nv ? el('span', { class: `ctx-tag ${nv}`, title: 'Contexto da conversa', textContent: `ctx ${Math.round(pct)}%` }) : null),
  pct != null ? el('span', { class: `ctx-fio ${nv}`, 'aria-hidden': 'true' }, el('i', { style: `width:${Math.min(100, pct)}%` })) : null);
}

function desenharLista() {
  const f = estado.filtro.toLowerCase();
  const todas = [...estado.sessoes.values()].filter((s) => !f || `${s.titulo} ${s.pasta}`.toLowerCase().includes(f));
  const precisa = todas.filter((s) => !s.arquivada && s.status === 'esperando');
  const ativas = todas.filter((s) => !s.arquivada && s.status !== 'esperando');
  const arquivadas = todas.filter((s) => s.arquivada);
  const term = estado.terminal.filter((s) => !f || `${s.pedido} ${s.pasta}`.toLowerCase().includes(f));
  const lista = $('#lista');
  const rolagem = lista.scrollTop;
  trocar(lista, );
  if (precisa.length) lista.append(el('div', { class: 'grupo-titulo chama', textContent: `◆ Precisa de você (${precisa.length})` }), ...precisa.map(itemSessao));
  const vigias = [...estado.vigias.values()]
    .filter((v) => ['ativo', 'pausado', 'erro'].includes(v.estado) || Date.now() - (v.disparos?.slice(-1)[0]?.t || 0) < 6 * 3600 * 1000)
    .filter((v) => !f || `${v.titulo} ${v.entao}`.toLowerCase().includes(f))
    .sort((a, b) => (a.estado === 'ativo' ? 0 : 1) - (b.estado === 'ativo' ? 0 : 1) || b.criado - a.criado);
  if (vigias.length) {
    lista.append(el('div', { class: 'grupo-titulo', textContent: `Vigiando (${vigias.filter((v) => v.estado === 'ativo').length})` }));
    for (const v of vigias) lista.append(itemVigia(v));
  }
  lista.append(el('div', { class: 'grupo-titulo', textContent: 'Conversas' }));
  lista.append(...(ativas.length ? ativas.map(itemSessao) : [el('div', { class: 'vazio-lista', textContent: 'Nenhuma ainda. Comece uma nova.' })]));
  if (term.length) {
    lista.append(el('div', { class: 'grupo-titulo', textContent: 'No terminal' }));
    for (const s of term) {
      lista.append(clicavel({ class: `item${s.sid === estado.termAtual ? ' ativo' : ''}`, onclick: () => abrirTerminal(s), title: s.pasta },
        el('span', { class: `ponto ${s.status}`, 'aria-hidden': 'true' }), el('span', { class: 't', textContent: s.pedido || nomePasta(s.pasta) }),
        el('span', { class: 'q', textContent: quando(s.t) }),
        el('span', { class: 's' }, el('span', { class: 'txt', textContent: `${nomePasta(s.pasta)} · ${STATUS[s.status]}` }),
          s.agentes ? el('span', { class: 'ag-tag', textContent: `${s.agentes} agente(s)` }) : null)));
    }
  }
  if (arquivadas.length) {
    const aberto = lista.dataset.arqAberto === '1';
    const det = el('details', { open: aberto, ontoggle: (e) => { lista.dataset.arqAberto = e.target.open ? '1' : ''; } },
      el('summary', { class: 'grupo-titulo', textContent: `Arquivadas (${arquivadas.length})` }), ...arquivadas.map(itemSessao));
    lista.append(det);
  }
  lista.scrollTop = rolagem;
  desenharContadorAgentes();
}

function desenharContadorAgentes() {
  const n = totalAtivos();
  const b = $('#agentes-global');
  const convs = [...estado.sessoes.values()].filter((s) => ativosDe(s)).length;
  b.hidden = !n && estado.visao !== 'agentes';
  trocar(b, 
    el('span', { class: `ponto ${n ? 'rodando' : 'concluido'}`, 'aria-hidden': 'true' }),
    el('span', {}, el('b', { textContent: n ? `${n} agente${n > 1 ? 's' : ''} rodando` : 'Nenhum agente rodando' }),
      n ? ` em ${convs} conversa${convs > 1 ? 's' : ''}` : '',
      el('small', { textContent: 'Fechar a janela não para nada' })),
    el('span', { class: 'seta', 'aria-hidden': 'true', textContent: '→' }));
  b.title = 'Ver todos os agentes (fechar a janela não para os agentes: o servidor continua)';
}

// ---------------------------------------------------------------- vigias
const ICONE_VIGIA = { ativo: '◎', pausado: '‖', erro: '▲', disparou: '●', expirou: '⌛' };
function itemVigia(v) {
  const acao = (rota, metodo = 'POST') => (e) => {
    e.stopPropagation();
    api(metodo, `/api/vigias/${v.id}${rota}`).then(() => carregarTerminal()).catch((x) => toast(x.message));
  };
  const proxima = v.estado !== 'ativo' ? v.estado : v.tipo === 'script' ? 'contínuo' : `checa ${quandoFuturo(v.proxima)}`;
  return clicavel({ class: `item vigia ${v.estado}`, title: `${v.situacao}${v.entao ? `\n\nEntão: ${v.entao}` : ''}`,
    onclick: () => { if (v.conversa && estado.sessoes.has(v.conversa)) abrirSessao(v.conversa); } },
  el('span', { class: 'olho', 'aria-hidden': 'true', textContent: ICONE_VIGIA[v.estado] || '◎' }),
  el('span', { class: 't', textContent: v.titulo }),
  el('span', { class: 'q', textContent: v.estado === 'disparou' ? quando(v.disparos.slice(-1)[0].t) : '' }),
  el('span', { class: 'ops' },
    v.estado === 'ativo' || v.estado === 'erro' ? el('button', { textContent: '↻', title: 'Checar agora', 'aria-label': 'Checar agora', onclick: acao('/checar') }) : null,
    v.estado === 'ativo' ? el('button', { textContent: '⏸', title: 'Pausar', 'aria-label': 'Pausar', onclick: acao('/pausar') }) : null,
    v.estado === 'pausado' ? el('button', { textContent: '▶', title: 'Retomar', 'aria-label': 'Retomar', onclick: acao('/retomar') }) : null,
    el('button', { textContent: '✕', title: v.estado === 'ativo' ? 'Cancelar' : 'Remover', 'aria-label': v.estado === 'ativo' ? 'Cancelar vigia' : 'Remover vigia', onclick: acao('', 'DELETE') })),
  el('span', { class: 's' }, el('span', { class: 'txt', textContent: `${v.situacao}${v.estado === 'ativo' ? ` · ${proxima}` : ''}` })));
}
function aoMudarVigia(ev) {
  const v = ev.vigia;
  if (ev.acao === 'cancelado') estado.vigias.delete(v.id); else estado.vigias.set(v.id, v);
  desenharLista();
  if (estado.atual) desenharCabecalho();
  if (ev.acao === 'disparou') {
    toast(`🔔 ${v.titulo}`, 5000);
    if ('Notification' in window && Notification.permission === 'granted' && (document.hidden || v.conversa !== estado.atual)) {
      const n = new Notification(`🔔 ${v.titulo}`, { body: (ev.resumo || '').split('\n')[0], tag: `vigia-${v.id}` });
      n.onclick = () => { window.focus(); if (v.conversa) abrirSessao(v.conversa); n.close(); };
    }
  }
}

let tipoVigia = 'pr';
async function abrirModalVigia() {
  const s = estado.sessoes.get(estado.atual);
  if (!s) return;
  for (const id of ['vg-pr', 'vg-branch', 'vg-run', 'vg-comando', 'vg-texto', 'vg-verificar', 'vg-condicao', 'vg-script', 'vg-filtro', 'vg-entao']) $(`#${id}`).value = '';
  $('#vg-repetir').checked = false;
  escolherTipoVigia('pr');
  $('#modal-vigia').hidden = false;
  $('#vg-tipo button.sel')?.focus();
  try {
    const ctx = await api('GET', `/api/contexto?pasta=${encodeURIComponent(s.pasta)}`);
    if (ctx.pr) $('#vg-pr').value = String(ctx.pr.number);
    if (ctx.branch && ctx.branch !== 'HEAD') $('#vg-branch').value = ctx.branch;
    if (!ctx.pr && ctx.branch) escolherTipoVigia('ci');
  } catch { /* sem git/gh */ }
}
function fecharModalVigia() { $('#modal-vigia').hidden = true; $('#btn-vigiar').focus(); }
function escolherTipoVigia(tipo) {
  tipoVigia = tipo;
  document.querySelectorAll('#vg-tipo button').forEach((b) => { b.classList.toggle('sel', b.dataset.tipo === tipo); b.setAttribute('aria-pressed', String(b.dataset.tipo === tipo)); });
  document.querySelectorAll('.vg-campos').forEach((d) => { d.hidden = d.dataset.para !== tipo; });
  const quandos = (estado.tiposVigia[tipo]?.quando) || [];
  opcoes($('#vg-quando'), quandos.length ? quandos.map((q) => [q, QUANDO[q] || q]) : [['', '—']], quandos[0] ?? '');
  $('#vg-quando').closest('label').hidden = tipo === 'claude';
  // script contínuo: um evento por ocorrência, como o Monitor (desmarque para parar no primeiro)
  $('#vg-repetir').checked = tipo === 'script';
  atualizarCampoTexto();
}
function atualizarCampoTexto() { $('#vg-texto-l').hidden = !(tipoVigia === 'comando' && $('#vg-quando').value === 'contem'); }
async function criarVigiaDoModal(e) {
  e.preventDefault();
  const botao = $('#vg-criar');
  botao.disabled = true;
  try {
    await api('POST', '/api/vigias', {
      tipo: tipoVigia, quando: tipoVigia === 'claude' ? 'condicao' : $('#vg-quando').value, entao: $('#vg-entao').value.trim(),
      repetir: $('#vg-repetir').checked, conversa: estado.atual,
      alvo: { pr: $('#vg-pr').value.trim() || undefined, branch: $('#vg-run').value.trim() ? undefined : $('#vg-branch').value.trim() || undefined,
        run: $('#vg-run').value.trim() || undefined, comando: $('#vg-comando').value.trim() || undefined, texto: $('#vg-texto').value || undefined,
        verificar: $('#vg-verificar').value.trim() || undefined, condicao: $('#vg-condicao').value.trim() || undefined,
        script: $('#vg-script').value.trim() || undefined, filtro: $('#vg-filtro').value.trim() || undefined },
    });
    fecharModalVigia();
    toast('Vigia criado');
  } catch (x) {
    toast(x.message, 5000);
  } finally {
    botao.disabled = false;
  }
}

// ---------------------------------------------------------------- mudanças (diff), checkpoints, worktree, auto merge
estado.diffs = estado.diffs || {};       // id da conversa -> último diff
estado.comentarios = [];                 // [{arquivo, linha, trecho, texto}]

async function atualizarDiff(id = estado.atual) {
  const s = estado.sessoes.get(id);
  if (!s?.temGit) return null;
  try {
    const { diff } = await api('GET', `/api/sessoes/${id}/diff`);
    estado.diffs[id] = diff;
    if (id === estado.atual) { desenharBotaoMudancas(); if (!$('#gaveta-diff').hidden) desenharGaveta(); }
    return diff;
  } catch { return null; }
}
function desenharBotaoMudancas() {
  const s = estado.sessoes.get(estado.atual);
  const d = estado.diffs[estado.atual];
  $('#btn-mudancas').hidden = !s?.temGit || s?.worktree?.removida;
  const n = d?.totais?.arquivos || 0;
  trocar($('#n-mudancas'), n ? el('span', { class: 'n-mud' }, el('b', { textContent: String(n) }),
    el('span', { class: 'add', textContent: ` +${d.totais.add}` }), el('span', { class: 'del', textContent: ` −${d.totais.del}` })) : null);
}

// diff unificado -> [{caminho, linhas:[{tipo:'ctx'|'add'|'del'|'hunk'|'info', velho, novo, texto}]}]
function parseDiff(texto) {
  const arquivos = [];
  let atual = null; let velho = 0; let novo = 0;
  for (const linha of String(texto || '').split('\n')) {
    if (linha.startsWith('diff --git ')) {
      const m = linha.match(/^diff --git a\/(.*) b\/(.*)$/);
      atual = { caminho: m ? m[2] : linha.slice(11), linhas: [] };
      arquivos.push(atual);
      continue;
    }
    if (!atual) continue;
    if (linha.startsWith('+++ ')) { const c = linha.slice(4).replace(/^b\//, ''); if (c !== '/dev/null') atual.caminho = c; continue; }
    if (linha.startsWith('--- ') || /^(index |new file|deleted file|similarity|rename |old mode|new mode)/.test(linha)) continue;
    if (linha.startsWith('Binary files')) { atual.linhas.push({ tipo: 'info', texto: 'arquivo binário' }); continue; }
    const h = linha.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/);
    if (h) { velho = Number(h[1]); novo = Number(h[2]); atual.linhas.push({ tipo: 'hunk', texto: linha }); continue; }
    if (linha.startsWith('+')) atual.linhas.push({ tipo: 'add', novo: novo++, texto: linha.slice(1) });
    else if (linha.startsWith('-')) atual.linhas.push({ tipo: 'del', velho: velho++, texto: linha.slice(1) });
    else if (linha.startsWith(' ')) atual.linhas.push({ tipo: 'ctx', velho: velho++, novo: novo++, texto: linha.slice(1) });
    else if (linha.startsWith('\\')) atual.linhas.push({ tipo: 'info', texto: linha.slice(2) });
  }
  return arquivos;
}

async function abrirGaveta() {
  $('#gaveta-diff').hidden = false;
  document.body.classList.add('com-gaveta');
  desenharGaveta();
  await atualizarDiff();
  $('#gd-fechar').focus();
}
function fecharGaveta() { $('#gaveta-diff').hidden = true; document.body.classList.remove('com-gaveta'); $('#btn-mudancas').focus(); }

function desenharGaveta() {
  const s = estado.sessoes.get(estado.atual);
  const d = estado.diffs[estado.atual];
  $('#gd-totais').textContent = d?.totais ? `${d.totais.arquivos} arquivo${d.totais.arquivos === 1 ? '' : 's'} · +${d.totais.add} −${d.totais.del}` : 'carregando…';
  $('#gd-base').textContent = s?.worktree ? `${s.worktree.branch} ← ${s.worktree.base}` : d?.base ? `desde ${d.base.slice(0, 8)} (início da conversa)` : '';
  const nCom = estado.comentarios.length;
  $('#gd-enviar').hidden = !nCom;
  $('#gd-enviar').textContent = `Enviar ${nCom} comentário${nCom === 1 ? '' : 's'} pro Claude`;
  const arquivos = d?.repo ? parseDiff(d.texto) : [];
  // lista lateral
  trocar($('#gd-arquivos'), ...(d?.arquivos || []).map((f) => el('div', { class: 'gd-arq' },
    el('button', { class: 'gd-arq-nome', title: f.caminho, onclick: () => document.getElementById(`gd-f-${cssId(f.caminho)}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }) },
      el('span', { class: `gd-st st-${f.status === '?' ? 'A' : f.status}`, textContent: f.status === '?' ? 'A' : f.status }),
      el('span', { class: 'mono', textContent: f.caminho }),
      el('span', { class: 'gd-n' }, el('span', { class: 'add', textContent: `+${f.add || 0}` }), ' ', el('span', { class: 'del', textContent: `−${f.del || 0}` }))),
    botaoConfirmar('Descartar', `Descartar mudanças em ${f.caminho}?`, async () => {
      const r = await api('POST', `/api/sessoes/${estado.atual}/descartar`, { caminho: f.caminho });
      estado.diffs[estado.atual] = r.diff; desenharGaveta(); desenharBotaoMudancas(); toast(`${f.caminho}: mudanças descartadas`);
    }))));
  if (d && !d.arquivos?.length) trocar($('#gd-arquivos'), el('p', { class: 'sub', textContent: d.removida ? 'Worktree removida.' : 'Nada mudou ainda.' }));
  // diffs
  trocar($('#gd-diff'), ...arquivos.map((a) => el('section', { class: 'gd-file', id: `gd-f-${cssId(a.caminho)}` },
    el('h4', { class: 'mono', textContent: a.caminho }),
    el('table', { class: 'gd-tab' }, el('tbody', {}, ...a.linhas.map((l) => linhaDiff(a.caminho, l)))))),
  d?.truncado ? el('p', { class: 'sub', textContent: 'Diff grande demais: mostrando só o começo.' }) : null,
  d?.novosOmitidos ? el('p', { class: 'sub', textContent: `+${d.novosOmitidos} arquivos novos sem conteúdo aqui.` }) : null);
  // rodapé
  trocar($('#gd-rodape'),
    el('span', { class: 'sub', textContent: 'Clique numa linha para comentar. Os comentários vão juntos pro Claude.' }),
    el('span', { class: 'gd-acoes' },
      el('button', { class: 'pequeno', textContent: 'Abrir PR', onclick: () => enviarTexto('Abre um PR com estas mudanças.') }),
      el('button', { class: 'pequeno', textContent: '⇢ Auto merge', onclick: autoMerge }),
      s?.worktree && !s.worktree.removida ? botaoConfirmar('Remover worktree', 'Remover a worktree? (a branch fica se tiver commits)', removerWorktree) : null));
}
const cssId = (s) => String(s).replace(/[^a-zA-Z0-9_-]/g, '_');

function linhaDiff(arquivo, l) {
  if (l.tipo === 'hunk' || l.tipo === 'info') return el('tr', { class: `gd-${l.tipo}` }, el('td', { colSpan: 3, class: 'mono', textContent: l.texto }));
  const num = l.novo ?? l.velho;
  const coment = estado.comentarios.filter((c) => c.arquivo === arquivo && c.linha === num && c.tipo === l.tipo);
  const tr = el('tr', { class: `gd-${l.tipo}${coment.length ? ' com-coment' : ''}`, title: 'Clique para comentar esta linha', tabIndex: 0,
    onclick: () => abrirComentario(tr, arquivo, l),
    onkeydown: (e) => { if (e.key === 'Enter') abrirComentario(tr, arquivo, l); } },
  el('td', { class: 'gd-num', textContent: l.velho ?? '' }), el('td', { class: 'gd-num', textContent: l.novo ?? '' }),
  el('td', { class: 'gd-cod mono', textContent: `${l.tipo === 'add' ? '+' : l.tipo === 'del' ? '−' : ' '} ${l.texto}` }));
  if (!coment.length) return tr;
  const frag = document.createDocumentFragment();
  frag.append(tr, ...coment.map((c) => el('tr', { class: 'gd-coment' }, el('td', { colSpan: 3 }, el('div', { class: 'gd-c' },
    el('span', { textContent: `💬 ${c.texto}` }),
    el('button', { class: 'fantasma pequeno', textContent: '✕', 'aria-label': 'Remover comentário', onclick: () => { estado.comentarios.splice(estado.comentarios.indexOf(c), 1); desenharGaveta(); } }))))));
  return frag;
}
function abrirComentario(tr, arquivo, l) {
  if (tr.nextElementSibling?.classList.contains('gd-editor')) { tr.nextElementSibling.querySelector('textarea').focus(); return; }
  const ta = el('textarea', { rows: 2, placeholder: 'O que mudar aqui? (Enter salva, Esc cancela)' });
  const salvar = () => {
    const texto = ta.value.trim();
    if (texto) estado.comentarios.push({ arquivo, linha: l.novo ?? l.velho, tipo: l.tipo, trecho: l.texto.trim().slice(0, 120), texto });
    desenharGaveta();
  };
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); salvar(); } if (e.key === 'Escape') { e.stopPropagation(); desenharGaveta(); } };
  const ed = el('tr', { class: 'gd-editor' }, el('td', { colSpan: 3 }, ta,
    el('div', { class: 'botoes' }, el('button', { class: 'primario pequeno', textContent: 'Comentar', onclick: salvar }),
      el('button', { class: 'pequeno', textContent: 'Cancelar', onclick: () => desenharGaveta() }))));
  tr.after(ed);
  ta.focus();
}
async function enviarComentarios() {
  if (!estado.comentarios.length) return;
  const linhas = estado.comentarios.map((c) => `- \`${c.arquivo}\` linha ${c.linha}${c.tipo === 'del' ? ' (removida)' : ''} — \`${c.trecho}\`: ${c.texto}`);
  await enviarTexto(`Revisei as mudanças. Ajuste isto:\n${linhas.join('\n')}`);
  estado.comentarios = [];
  fecharGaveta();
}
async function enviarTexto(texto) {
  await api('POST', `/api/sessoes/${estado.atual}/mensagens`, { texto, anexos: [] }).catch((e) => toast(e.message, 5000));
}

// botão com confirmação em 2 cliques (sem diálogo do navegador)
function botaoConfirmar(rotulo, pergunta, acao) {
  const b = el('button', { class: 'perigo pequeno', textContent: rotulo, title: pergunta });
  b.onclick = async (e) => {
    e.stopPropagation();
    if (b.dataset.armado) {
      delete b.dataset.armado; b.disabled = true;
      try { await acao(); } catch (x) { toast(x.message, 5000); } finally { b.disabled = false; b.textContent = rotulo; }
      return;
    }
    b.dataset.armado = '1'; b.textContent = 'Confirmar?';
    setTimeout(() => { if (b.isConnected) { delete b.dataset.armado; b.textContent = rotulo; } }, 4000);
  };
  return b;
}

async function autoMerge() {
  const metodo = localStorage.getItem('metodoMerge') || 'merge';
  try {
    const r = await api('POST', `/api/sessoes/${estado.atual}/automerge`, { metodo });
    if (r.semPr) toast('Ainda não tem PR: pedi pro Claude abrir e ligar o auto merge.', 6000);
    else if (r.estado === 'disparou') toast(`PR #${r.pr}: ${r.situacao.split('\n')[0]}`, 7000);
    else toast(`Auto merge ligado no PR #${r.pr}: mergeio sozinho quando aprovarem e o CI passar.`, 7000);
  } catch (e) { toast(e.message, 6000); }
}
async function removerWorktree() {
  const r = await api('DELETE', `/api/sessoes/${estado.atual}/worktree`);
  toast(r.branchApagada ? 'Worktree e branch removidas' : 'Worktree removida (a branch ficou: tem commits próprios)', 6000);
  fecharGaveta();
}

// ↶ voltar os arquivos para antes de uma mensagem (1º clique simula e mostra o que muda; 2º executa)
// O estado "armado" fica em estado.voltarArmado (e não no botão): a linha do tempo é redesenhada
// a cada evento, e o botão novo precisa continuar armado entre o 1º e o 2º clique.
function botaoVoltar(ev) {
  const armado = estado.voltarArmado?.uuid === ev.uuid && estado.voltarArmado.expira > Date.now() ? estado.voltarArmado : null;
  const b = el('button', { class: 'btn-voltar fantasma pequeno', 'aria-label': 'Voltar os arquivos para antes desta mensagem',
    textContent: armado ? `↶ voltar ${armado.n} arquivo${armado.n === 1 ? '' : 's'}? clique de novo` : '↶',
    title: armado ? armado.arquivos.join('\n') : 'Voltar os arquivos para antes desta mensagem' });
  if (armado) b.dataset.armado = '1';
  b.onclick = async (e) => {
    e.stopPropagation();
    const rota = `/api/sessoes/${estado.atual}/voltar/${encodeURIComponent(ev.uuid)}`;
    try {
      if (estado.voltarArmado?.uuid === ev.uuid && estado.voltarArmado.expira > Date.now()) {
        estado.voltarArmado = null;
        b.disabled = true;
        await api('POST', rota, {});
        toast('Arquivos voltaram para antes dessa mensagem');
        atualizarDiff();
        return;
      }
      const { resultado } = await api('POST', rota, { simular: true });
      const arquivos = (resultado.filesChanged || []).map((f) => f.split(/[\\/]/).pop());
      if (!arquivos.length) { toast('Nada para voltar a partir dessa mensagem'); return; }
      estado.voltarArmado = { uuid: ev.uuid, n: arquivos.length, arquivos, expira: Date.now() + 8000 };
      desenharLinha({ rolar: false });
      setTimeout(() => { if (estado.voltarArmado?.uuid === ev.uuid) { estado.voltarArmado = null; desenharLinha({ rolar: false }); } }, 8000);
    } catch (x) { toast(x.message, 6000); }
  };
  return b;
}

// nova conversa: projeto pelo seletor (no PC, repo do GitHub que clona ao escolher, ou caminho colado)
function definirPastaNova(pasta) {
  $('#nova-pasta').value = pasta || '';
  trocar($('#nova-projeto'), seletorProjeto({ valor: pasta || '', aoEscolher: (p) => {
    $('#nova-pasta').value = p.pasta; localStorage.setItem('ultimaPasta', p.pasta); checarWorktree(); focarSemTeclado($('#entrada'));
  } }));
  checarWorktree();
}

// nova conversa: oferece worktree quando a pasta é um repo git
let tWt;
function checarWorktree() {
  clearTimeout(tWt);
  tWt = setTimeout(async () => {
    const pasta = $('#nova-pasta').value.trim();
    if (!pasta) { $('#nova-wt-l').hidden = true; return; }
    try {
      const ctx = await api('GET', `/api/contexto?pasta=${encodeURIComponent(pasta)}`);
      $('#nova-wt-l').hidden = !ctx.branch;
      if (ctx.branch) $('#nova-wt').checked = localStorage.getItem('ultimoWorktree') !== '0';
    } catch { $('#nova-wt-l').hidden = true; }
  }, 350);
}

// ---------------------------------------------------------------- quadro de tarefas (+ melhor de N)
estado.tarefas = estado.tarefas || new Map();
const COLUNAS_QUADRO = [['fazer', 'A fazer'], ['rodando', 'Rodando'], ['revisao', 'Revisão'], ['feito', 'Feito']];
const VERSOES = [
  ['1', '1 versão'],
  ['2', '2 versões · Opus × Sonnet'],
  ['3', '3 versões · Opus × Sonnet × Haiku'],
  ['2ia', '2 versões · Claude × Codex'],
  ['3ia', '3 versões · Claude × Codex × Gemini'],
  ['2m', '2 versões · mesmo modelo'],
];

function irQuadro() {
  estado.atual = null; estado.termAtual = null;
  mostrar('quadro'); desenharLista(); desenharQuadro();
  history.replaceState(null, '', '#quadro');
}
function aoMudarTarefa(ev) {
  if (ev.acao === 'apagada') estado.tarefas.delete(ev.tarefa.id); else estado.tarefas.set(ev.tarefa.id, ev.tarefa);
  contarQuadro();
  if (estado.visao === 'quadro') desenharQuadro();
}
function contarQuadro() {
  const ativos = [...estado.tarefas.values()].filter((t) => t.coluna === 'rodando' || t.coluna === 'revisao').length;
  $('#n-quadro').textContent = ativos ? String(ativos) : '';
}

function desenharQuadro() {
  contarQuadro();
  montarSeletorQuadro();
  const filtro = localStorage.getItem('projetoQuadro') || '';
  const todas = [...estado.tarefas.values()].filter((t) => !filtro || mesmaPasta(t.pasta, filtro)).sort((a, b) => (a.ordem ?? a.criada) - (b.ordem ?? b.criada));
  const cols = COLUNAS_QUADRO.map(([id, nome]) => {
    const cards = todas.filter((t) => t.coluna === id);
    const col = el('section', { class: `qd-col qd-${id}`, 'aria-label': nome },
      el('h2', {}, nome, el('span', { class: 'qd-n', textContent: String(cards.length) })),
      el('div', { class: 'qd-cards' }, ...cards.map(cardTarefa)),
      id === 'fazer' && !cards.length ? el('p', { class: 'sub qd-vazio', textContent: 'Crie uma tarefa ou importe issues do GitHub.' }) : null);
    // soltar card arrastado
    col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('alvo'); });
    col.addEventListener('dragleave', () => col.classList.remove('alvo'));
    col.addEventListener('drop', async (e) => {
      e.preventDefault(); col.classList.remove('alvo');
      const tid = e.dataTransfer.getData('text/tarefa');
      const t = estado.tarefas.get(tid);
      if (!t || t.coluna === id) return;
      if (id === 'rodando') return iniciarTarefa(t, '1');
      await api('PATCH', `/api/tarefas/${tid}`, { coluna: id }).catch((x) => toast(x.message));
    });
    return col;
  });
  trocar($('#quadro-colunas'), ...cols);
}

function cardTarefa(t) {
  const versoes = (t.conversas || []).map((c) => ({ ...c, s: estado.sessoes.get(c.id) }));
  const card = el('article', { class: `qd-card${versoes.some((v) => v.s?.status === 'esperando') ? ' pede' : ''}`, draggable: true, tabIndex: 0 },
    el('div', { class: 'qd-topo' },
      el('b', { textContent: t.titulo }),
      t.origem?.url ? el('a', { href: t.origem.url, target: '_blank', class: 'qd-issue', textContent: `#${t.origem.numero}`, onclick: (e) => e.stopPropagation() }) : null),
    el('div', { class: 'qd-meta sub' }, el('span', { class: 'mono', textContent: nomePasta(t.pasta), title: t.pasta }), t.modelo ? ` · ${t.modelo}` : ''),
    t.descricao ? el('p', { class: 'qd-desc', textContent: t.descricao.slice(0, 180) + (t.descricao.length > 180 ? '…' : '') }) : null,
    versoes.length ? el('div', { class: 'qd-versoes' }, ...versoes.map((v) => linhaVersao(t, v, versoes.length > 1))) : null,
    el('div', { class: 'qd-acoes' }, ...acoesDoCard(t)));
  card.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/tarefa', t.id); card.classList.add('arrastando'); });
  card.addEventListener('dragend', () => card.classList.remove('arrastando'));
  card.addEventListener('keydown', (e) => { if (e.key === 'Enter' && versoes[0]) abrirSessao(versoes[0].id); });
  return card;
}

function linhaVersao(t, v, varias) {
  const s = v.s;
  const d = estado.diffs[v.id];
  if (s?.temGit && !d && (t.coluna === 'revisao' || t.coluna === 'rodando')) atualizarDiff(v.id).then(() => { if (estado.visao === 'quadro') desenharQuadro(); });
  const st = s?.status || v.status || 'nova';
  return el('div', { class: `qd-versao${t.escolhida === v.id && varias ? ' escolhida' : ''}` },
    el('span', { class: `ponto ${st}`, 'aria-hidden': 'true' }),
    el('span', { class: 'qd-v-nome' }, varias ? `v${v.versao}` : 'conversa', v.modelo ? el('small', { class: 'sub', textContent: ` ${v.modelo}` }) : null),
    el('span', { class: 'qd-v-st sub', textContent: `${STATUS[st] || st}${s?.agentesAtivos ? ` · ${s.agentesAtivos} agente(s)` : ''}` }),
    d?.totais ? el('span', { class: 'qd-v-diff' }, `${d.totais.arquivos} arq `, el('span', { class: 'add', textContent: `+${d.totais.add}` }), ' ', el('span', { class: 'del', textContent: `−${d.totais.del}` })) : el('span'),
    el('span', { class: 'qd-v-acoes' },
      el('button', { class: 'pequeno', textContent: 'Abrir', onclick: (e) => { e.stopPropagation(); abrirSessao(v.id); } }),
      varias && t.coluna === 'revisao' ? botaoConfirmarPrimario('Escolher', `Ficar com a v${v.versao}? As outras versões perdem a worktree e são arquivadas.`, async () => {
        const r = await api('POST', `/api/tarefas/${t.id}/escolher`, { conversa: v.id });
        toast(r.avisos?.length ? `Escolhida. Avisos: ${r.avisos.join('; ')}` : `Ficou a v${v.versao}; as outras foram descartadas.`, 6000);
      }) : null));
}
function botaoConfirmarPrimario(rotulo, pergunta, acao) {
  const b = botaoConfirmar(rotulo, pergunta, acao);
  b.className = 'primario pequeno';
  return b;
}

function acoesDoCard(t) {
  const out = [];
  if (t.coluna === 'fazer') {
    const sel = el('select', { class: 'qd-sel', 'aria-label': 'Quantas versões', onclick: (e) => e.stopPropagation() });
    opcoes(sel, VERSOES, localStorage.getItem('versoesQuadro') || '1');
    out.push(sel, el('button', { class: 'primario pequeno', textContent: '▶ Iniciar', onclick: (e) => { e.stopPropagation(); localStorage.setItem('versoesQuadro', sel.value); iniciarTarefa(t, sel.value); } }));
  }
  if (t.coluna === 'revisao' && (t.conversas || []).length === 1) {
    out.push(el('button', { class: 'pequeno', textContent: '± Revisar', onclick: async (e) => { e.stopPropagation(); await abrirSessao(t.conversas[0].id); abrirGaveta(); } }));
  }
  if (t.coluna === 'revisao' || t.coluna === 'rodando') out.push(el('button', { class: 'pequeno', textContent: '✓ Feito', onclick: (e) => { e.stopPropagation(); api('PATCH', `/api/tarefas/${t.id}`, { coluna: 'feito' }); } }));
  out.push(el('button', { class: 'pequeno', textContent: '↗ VS Code', title: 'Abrir a pasta da tarefa (ou da versão escolhida) no VS Code', onclick: (e) => { e.stopPropagation(); abrirVscode({ tarefa: t.id }); } }));
  if (t.coluna === 'feito') out.push(el('button', { class: 'pequeno', textContent: '↺ Reabrir', onclick: (e) => { e.stopPropagation(); api('PATCH', `/api/tarefas/${t.id}`, { coluna: 'fazer' }); } }));
  out.push(botaoConfirmar('✕', 'Apagar o card? (as conversas continuam)', () => api('DELETE', `/api/tarefas/${t.id}`)));
  return out;
}

async function iniciarTarefa(t, escolha) {
  const versoes = escolha === '2m' ? 2 : escolha === '2ia' ? 2 : escolha === '3ia' ? 3 : Number(escolha) || 1;
  const modelos = escolha === '2' ? ['opus', 'sonnet'] : escolha === '3' ? ['opus', 'sonnet', 'haiku'] : [];
  const ias = escolha === '2ia' ? ['claude', 'codex'] : escolha === '3ia' ? ['claude', 'codex', 'gemini'] : [];
  toast(versoes > 1 ? `Iniciando ${versoes} versões (uma worktree cada)…` : 'Iniciando…');
  try {
    await api('POST', `/api/tarefas/${t.id}/iniciar`, { versoes, modelos, ias, modo: localStorage.getItem('ultimoModo') || 'acceptEdits' });
    await carregarTerminal();
  } catch (x) { toast(x.message, 6000); }
}

// nova tarefa
function abrirNovaTarefa() {
  $('#tf-titulo').value = ''; $('#tf-desc').value = '';
  const pastaTf = localStorage.getItem('projetoQuadro') || localStorage.getItem('ultimaPasta') || '';
  $('#tf-pasta').value = pastaTf;
  trocar($('#tf-projeto'), seletorProjeto({ valor: pastaTf, aoEscolher: (p) => { $('#tf-pasta').value = p.pasta; } }));
  opcoes($('#tf-modelo'), MODELOS, localStorage.getItem('ultimoModelo') || '');
  $('#modal-tarefa').hidden = false;
  $('#tf-titulo').focus();
}
async function criarTarefa(iniciar) {
  const corpo = { titulo: $('#tf-titulo').value.trim(), descricao: $('#tf-desc').value.trim(), pasta: $('#tf-pasta').value.trim(), modelo: $('#tf-modelo').value };
  try {
    const { tarefa } = await api('POST', '/api/tarefas', corpo);
    estado.tarefas.set(tarefa.id, tarefa);
    localStorage.setItem('ultimaPasta', corpo.pasta);
    $('#modal-tarefa').hidden = true;
    if (iniciar) await iniciarTarefa(tarefa, localStorage.getItem('versoesQuadro') || '1');
    else toast('Tarefa criada');
  } catch (x) { toast(x.message, 5000); }
}

// importar issues
async function abrirIssues() {
  const pastaIs = localStorage.getItem('projetoQuadro') || localStorage.getItem('ultimaPasta') || '';
  $('#is-pasta').value = pastaIs;
  trocar($('#is-projeto'), seletorProjeto({ valor: pastaIs, aoEscolher: (p) => { $('#is-pasta').value = p.pasta; localStorage.setItem('ultimaPasta', p.pasta); buscarIssues(); } }));
  trocar($('#is-lista'));
  $('#is-importar').disabled = true;
  $('#modal-issues').hidden = false;
  if ($('#is-pasta').value) buscarIssues();
}
async function buscarIssues() {
  const pasta = $('#is-pasta').value.trim();
  trocar($('#is-lista'), el('p', { class: 'sub', textContent: 'Buscando…' }));
  try {
    const { issues } = await api('GET', `/api/issues?pasta=${encodeURIComponent(pasta)}`);
    if (!issues.length) { trocar($('#is-lista'), el('p', { class: 'sub', textContent: 'Nenhuma issue aberta.' })); return; }
    trocar($('#is-lista'), ...issues.map((i) => el('label', { class: `is-item${i.noQuadro ? ' ja' : ''}` },
      el('input', { type: 'checkbox', disabled: i.noQuadro, onchange: () => { $('#is-importar').disabled = !$('#is-lista').querySelector('input:checked'); } }),
      el('span', {}, el('b', { textContent: `#${i.number} ${i.title}` }),
        el('small', { class: 'sub', textContent: i.noQuadro ? ' · já está no quadro' : (i.labels || []).map((l) => ` · ${l.name}`).join('') })))));
    $('#is-lista')._issues = issues;
  } catch (x) { trocar($('#is-lista'), el('p', { class: 'sub', textContent: x.message })); }
}
async function importarIssues() {
  const pasta = $('#is-pasta').value.trim();
  const issues = $('#is-lista')._issues || [];
  const marcadas = [...$('#is-lista').querySelectorAll('input')].map((c, i) => (c.checked ? issues[i] : null)).filter(Boolean);
  let n = 0;
  for (const i of marcadas) {
    try {
      await api('POST', '/api/tarefas', { titulo: i.title, descricao: i.body || '', pasta, origem: { tipo: 'github', numero: i.number, url: i.url } });
      n++;
    } catch (x) { toast(`#${i.number}: ${x.message}`, 5000); }
  }
  localStorage.setItem('ultimaPasta', pasta);
  $('#modal-issues').hidden = true;
  toast(`${n} issue${n === 1 ? '' : 's'} importada${n === 1 ? '' : 's'}`);
}

// ---------------------------------------------------------------- preview (servidor de dev por conversa)
estado.previews = estado.previews || {};
async function carregarPreview(id = estado.atual) {
  try { const r = await api('GET', `/api/sessoes/${id}/preview`); estado.previews[id] = r; if (id === estado.atual) desenharBotaoPreview(); } catch { /* */ }
}
function desenharBotaoPreview() {
  const p = estado.previews[estado.atual]?.preview;
  const b = $('#btn-preview');
  b.className = `pequeno pv-${p?.status || 'off'}`;
  trocar(b, p?.status === 'rodando' ? el('span', { class: 'ponto pronta', 'aria-hidden': 'true' }) : p?.status === 'subindo' ? el('span', { class: 'ponto trabalhando', 'aria-hidden': 'true' }) : el('span', { 'aria-hidden': 'true', textContent: '▶' }),
    p?.status === 'rodando' ? ` :${p.porta}` : p?.status === 'subindo' ? ' subindo…' : p?.status === 'parado' ? ' Preview parou' : ' Preview');
  if (!$('#pop-preview').hidden) desenharPopPreview();
}
function alternarPopPreview(e) {
  e?.stopPropagation();
  const pop = $('#pop-preview');
  pop.hidden = !pop.hidden;
  if (!pop.hidden) { desenharPopPreview(); carregarPreview(); }
}
function desenharPopPreview() {
  const info = estado.previews[estado.atual] || {};
  const p = info.preview;
  const pop = $('#pop-preview');
  if (!p || p.status === 'parado') {
    const inp = el('input', { class: 'mono', value: info.salvo || info.sugerido || '', placeholder: 'npm run dev -- --port {porta}', 'aria-label': 'Comando do servidor de dev' });
    trocar(pop, el('b', { textContent: 'Preview desta conversa' }),
      el('p', { class: 'sub', textContent: 'Sobe o servidor de dev na pasta da conversa (worktree), numa porta só dela. {porta} vira a porta; PORT também vai no ambiente.' }),
      inp,
      p?.status === 'parado' ? el('pre', { class: 'pv-log mono', textContent: (p.log || []).slice(-12).join('\n') || `saiu com código ${p.codigo}` }) : null,
      el('div', { class: 'botoes' }, el('button', { class: 'primario pequeno', textContent: '▶ Subir', onclick: async () => {
        try { const r = await api('POST', `/api/sessoes/${estado.atual}/preview`, { comando: inp.value.trim() }); estado.previews[estado.atual] = { ...info, preview: r.preview, salvo: inp.value.trim() }; desenharBotaoPreview(); }
        catch (x) { toast(x.message, 5000); }
      } })));
    inp.onkeydown = (e) => { if (e.key === 'Enter') pop.querySelector('.primario').click(); };
    setTimeout(() => inp.focus(), 0);
    return;
  }
  trocar(pop,
    el('div', { class: 'pv-cab' }, el('span', { class: `ponto ${p.status === 'rodando' ? 'pronta' : 'trabalhando'}`, 'aria-hidden': 'true' }),
      el('b', { textContent: p.status === 'rodando' ? 'No ar' : 'Subindo…' }), el('span', { class: 'sub mono', textContent: ` · porta ${p.porta}` })),
    el('a', { class: 'pv-url mono', href: p.url, target: '_blank', rel: 'noopener', textContent: `${p.url} ↗` }),
    el('pre', { class: 'pv-log mono', textContent: (p.log || []).slice(-14).join('\n') || '(sem saída ainda)' }),
    el('div', { class: 'botoes' },
      el('button', { class: 'pequeno', textContent: 'Pedir pro Claude testar', onclick: () => { enviarTexto(`Abra ${p.url} no navegador (Claude in Chrome), teste o que mudou nesta conversa e me diga o que achou.`); $('#pop-preview').hidden = true; } }),
      el('button', { class: 'perigo pequeno', textContent: '■ Parar', onclick: async () => { await api('DELETE', `/api/sessoes/${estado.atual}/preview`); estado.previews[estado.atual] = { ...info, preview: null }; desenharBotaoPreview(); } })));
}

// ---------------------------------------------------------------- paleta (Ctrl+K): conversas, tarefas, ações e histórico
const paleta = { itens: [], sel: 0, historico: [] };
function abrirPaleta() {
  $('#paleta').hidden = false;
  $('#paleta-busca').value = '';
  paleta.historico = [];
  montarPaleta();
  $('#paleta-busca').focus();
}
function fecharPaleta() { $('#paleta').hidden = true; }
function acoesDaPaleta() {
  const s = estado.sessoes.get(estado.atual);
  const a = [
    ['+', 'Nova conversa', irInicio], ['▦', 'Quadro de tarefas', irQuadro], ['+', 'Nova tarefa', () => { irQuadro(); abrirNovaTarefa(); }],
    ['⇣', 'Importar issues do GitHub', () => { irQuadro(); abrirIssues(); }], ['✦', 'Criar projeto novo', () => { irInicio(); abrirProjetoNovo(); }], ['◌', 'Agentes rodando', irAgentes], ['📱', 'Celular na rede local', abrirCelular],
    ['◔', 'Limites das IAs', abrirLimites],
  ];
  if (s && estado.visao === 'conversa') {
    a.push(['±', 'Mudanças desta conversa', abrirGaveta], ['▶', 'Preview desta conversa', () => alternarPopPreview()], ['◎', 'Vigiar algo', abrirModalVigia]);
    if (s.temGit) a.push(['⇢', 'Auto merge', autoMerge]);
  }
  const atz = atualizador?.acaoDaPaleta();
  if (atz) a.push(atz);
  return a.map(([icone, nome, fn]) => ({ tipo: 'ação', icone, nome, fn }));
}
const normalizar = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function montarPaleta() {
  const q = normalizar($('#paleta-busca').value.trim());
  const bate = (txt) => !q || normalizar(txt).includes(q);
  const itens = [];
  for (const a of acoesDaPaleta()) if (bate(a.nome)) itens.push(a);
  const convs = [...estado.sessoes.values()].sort((x, y) => y.atualizada - x.atualizada).filter((s) => bate(`${s.titulo} ${s.pasta} ${s.worktree?.branch || ''}`)).slice(0, q ? 12 : 6);
  for (const s of convs) itens.push({ tipo: 'conversa', icone: '●', classe: s.status, nome: s.titulo || 'Nova conversa', sub: `${nomePasta(s.pasta)} · ${STATUS[s.status] || s.status}`, fn: () => abrirSessao(s.id) });
  for (const t of [...estado.tarefas.values()].filter((x) => q && bate(x.titulo)).slice(0, 6)) itens.push({ tipo: 'tarefa', icone: '▦', nome: t.titulo, sub: COLUNAS_QUADRO.find(([c]) => c === t.coluna)?.[1], fn: irQuadro });
  for (const r of paleta.historico) itens.push({ tipo: 'histórico', icone: '💬', nome: r.titulo, sub: `${r.de}: ${r.trecho}`, fn: () => abrirSessao(r.id) });
  paleta.itens = itens;
  paleta.sel = Math.min(paleta.sel, Math.max(0, itens.length - 1));
  let ultimoTipo = '';
  trocar($('#paleta-lista'), ...itens.flatMap((it, i) => {
    const cab = it.tipo !== ultimoTipo ? el('div', { class: 'pl-grupo', textContent: { ação: 'Ações', conversa: 'Conversas', tarefa: 'Tarefas', histórico: 'No histórico' }[it.tipo] }) : null;
    ultimoTipo = it.tipo;
    return [cab, el('div', { class: `pl-item${i === paleta.sel ? ' sel' : ''}`, role: 'option', 'aria-selected': String(i === paleta.sel),
      onmousemove: () => { if (paleta.sel !== i) { paleta.sel = i; montarPaleta(); } }, onclick: () => executarPaleta(i) },
    el('span', { class: `pl-ic ${it.classe ? `ponto-txt ${it.classe}` : ''}`, textContent: it.icone }),
    el('span', { class: 'pl-nome' }, it.nome, it.sub ? el('small', { class: 'sub', textContent: ` ${it.sub}` }) : null))];
  }), !itens.length ? el('p', { class: 'sub pl-vazio', textContent: q.length >= 2 ? 'Procurando no histórico…' : 'Nada encontrado.' }) : null);
  $('#paleta-lista').querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
}
function executarPaleta(i) { const it = paleta.itens[i]; if (!it) return; fecharPaleta(); it.fn(); }
let tBusca;
function aoDigitarPaleta() {
  paleta.sel = 0;
  paleta.historico = [];
  montarPaleta();
  clearTimeout(tBusca);
  const q = $('#paleta-busca').value.trim();
  if (q.length < 2) return;
  tBusca = setTimeout(async () => {
    try {
      const { resultados } = await api('GET', `/api/busca?q=${encodeURIComponent(q)}`);
      if ($('#paleta-busca').value.trim() !== q) return;
      paleta.historico = resultados.slice(0, 15);
      montarPaleta();
    } catch { /* */ }
  }, 250);
}

// ---------------------------------------------------------------- celular (acesso pela rede local)
async function abrirCelular() {
  $('#modal-celular').hidden = false;
  const { rede, tailscale } = await api('GET', '/api/rede');
  estado.tailscale = tailscale;
  desenharCelular(rede);
  if (rede.ativo) gerarQr();
  $('#cel-ativo').focus();
}
function fecharCelular() { $('#modal-celular').hidden = true; $('#btn-celular').focus(); }
// Tailscale: de qualquer lugar, com HTTPS (o microfone funciona), sem expor nada na internet
function desenharTailscale() {
  const ts = estado.tailscale || {};
  const box = $('#cel-ts');
  if (!box) return;
  const qrTs = (ligado) => { estado.qrTailscale = ligado; gerarQr(); };
  if (!ts.servindo) {
    const txt = estado.tsPasso || (!ts.instalado ? (ts.erroInstalacao ? `Não deu para instalar: ${ts.erroInstalacao}` : 'O Tailscale não está instalado neste PC. O botão instala, abre o login e liga o HTTPS.')
      : !ts.logado ? 'O Tailscale está instalado mas não conectado. O botão abre o login no navegador e depois liga o HTTPS.'
        : `Conectado como ${ts.dns}. Ligue o HTTPS para usar a tela de qualquer lugar (inclusive o microfone).`);
    trocar(box, el('b', { textContent: '🌐 De qualquer lugar (Tailscale)' }),
      el('p', { class: 'sub', textContent: txt }),
      estado.tsLogin ? el('p', { class: 'sub' }, 'Não abriu? ', el('a', { href: estado.tsLogin, target: '_blank', rel: 'noopener', textContent: 'entrar no Tailscale' })) : null,
      el('p', { class: 'sub', textContent: 'Instale o Tailscale também no celular e entre com a mesma conta. Nada fica exposto na internet: só os seus aparelhos enxergam a tela.' }),
      el('button', { class: 'primario pequeno', textContent: estado.tsPasso ? 'Ativando…' : 'Ativar HTTPS do Tailscale', disabled: !!estado.tsPasso, onclick: ativarTailscale }));
  } else {
    trocar(box, el('b', { textContent: '🌐 De qualquer lugar (Tailscale)' }),
      el('p', { class: 'sub' }, 'Ligado: ', el('code', { class: 'mono', textContent: ts.url })),
      el('div', { class: 'cel-ts-acoes' },
        el('button', { class: estado.qrTailscale ? 'primario pequeno' : 'pequeno', textContent: 'QR pelo Tailscale', onclick: () => { qrTs(true); desenharTailscale(); } }),
        el('button', { class: !estado.qrTailscale ? 'primario pequeno' : 'pequeno', textContent: 'QR da rede local', onclick: () => { qrTs(false); desenharTailscale(); } }),
        el('button', { class: 'perigo pequeno', textContent: 'Desligar HTTPS', onclick: async () => {
          try { estado.tailscale = (await api('POST', '/api/rede/tailscale', { ligar: false })).tailscale; qrTs(false); desenharTailscale(); }
          catch (x) { toast(x.message, 7000); }
        } })));
  }
}
// Ativar do zero: instala se faltar, abre o login no navegador e espera, depois liga o tailscale serve
async function ativarTailscale() {
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const passo = (t) => { estado.tsPasso = t; desenharTailscale(); };
  const status = async () => (estado.tailscale = (await api('GET', '/api/rede')).tailscale);
  const aberto = () => !$('#modal-celular').hidden;
  try {
    let ts = estado.tailscale || {};
    if (!ts.instalado) {
      passo('Instalando o Tailscale… pode levar alguns minutos (se o Windows pedir permissão, aceite).');
      ts = (await api('POST', '/api/rede/tailscale/instalar')).tailscale;
      for (let i = 0; i < 300 && !ts.instalado && !ts.erroInstalacao && aberto(); i++) { await esperar(3000); ts = await status(); }
      if (ts.erroInstalacao) throw new Error(ts.erroInstalacao);
      if (!ts.instalado) return;
    }
    for (let i = 0; i < 10 && ts.instalado && !ts.logado && ts.erro; i++) { await esperar(1500); ts = await status(); } // serviço subindo
    if (!ts.logado) {
      passo('Abrindo o login do Tailscale no navegador…');
      const r = await api('POST', '/api/rede/tailscale/login');
      estado.tsLogin = r.url; ts = r.tailscale;
      passo('Entre na sua conta na aba que abriu e autorize este PC. Fico esperando…');
      for (let i = 0; i < 200 && !ts.logado && aberto(); i++) { await esperar(3000); ts = await status(); }
      if (!ts.logado) return;
    }
    if (!$('#cel-ativo').checked) { // o repasse do Tailscale só é aceito com o acesso pelo celular ligado
      passo('Ligando o acesso pelo celular…');
      desenharCelular((await api('POST', '/api/rede', { ativo: true })).rede);
    }
    passo('Ligando o HTTPS…');
    estado.tailscale = (await api('POST', '/api/rede/tailscale', { ligar: true })).tailscale;
    estado.qrTailscale = true; gerarQr();
    toast('HTTPS do Tailscale ligado');
  } catch (x) { toast(x.message, 8000); }
  finally { estado.tsPasso = null; estado.tsLogin = null; desenharTailscale(); }
}
function desenharCelular(rede) {
  desenharTailscale();
  $('#cel-ativo').checked = rede.ativo;
  $('#cel-corpo').hidden = !rede.ativo;
  const sel = $('#cel-ip');
  const atual = sel.value;
  opcoes(sel, rede.ips.length ? rede.ips.map((x) => [x.ip, `${x.ip} (${x.interface})`]) : [['', 'nenhuma rede encontrada']], atual || rede.ips[0]?.ip || '');
  $('#cel-ip-l').hidden = rede.ips.length < 2;
  const lista = $('#cel-aparelhos');
  trocar(lista, ...(rede.aparelhos.length ? rede.aparelhos.map((a) => el('div', { class: 'cel-aparelho' },
    el('span', { class: 'mono', textContent: '📱' }),
    el('span', {}, el('b', { textContent: a.nome }), el('small', { class: 'sub', textContent: ` · pareado ${quando(a.criado)}${a.ultimoUso ? ` · visto ${quando(a.ultimoUso)}` : ''}` })),
    el('button', { class: 'perigo pequeno', textContent: 'Revogar', onclick: async () => {
      await api('DELETE', `/api/rede/aparelhos/${a.id}`);
      toast(`${a.nome}: acesso revogado`);
    } })))
    : [el('p', { class: 'sub', textContent: 'Nenhum aparelho ainda.' })]));
}
async function gerarQr() {
  try {
    const r = await api('POST', '/api/rede/parear', estado.qrTailscale ? { tailscale: true } : { ip: $('#cel-ip').value || undefined });
    $('#cel-qr-img').innerHTML = r.svg; // SVG gerado pelo próprio servidor (biblioteca qrcode)
    $('#cel-url').textContent = r.url;
  } catch (e) { toast(e.message, 5000); }
}
async function alternarRede() {
  const ativo = $('#cel-ativo').checked;
  const r = await api('POST', '/api/rede', { ativo }).catch((e) => { toast(e.message, 5000); return null; });
  if (!r) return;
  desenharCelular(r.rede);
  if (ativo && !r.escutando.length) toast('Não consegui abrir na rede. O firewall bloqueou? Veja o log do servidor.', 6000);
  if (ativo) gerarQr(); else toast('Acesso pela rede desligado');
}

function desenharRecentes() {
  const pastas = [...new Set([...estado.sessoes.values()].sort((a, b) => b.atualizada - a.atualizada).map((s) => s.pasta))].slice(0, 8);
  const r = $('#recentes');
  trocar(r, );
  if (!pastas.length) return;
  r.append(el('h3', { textContent: 'Projetos recentes' }),
    el('div', { class: 'pastas-rec' }, pastas.map((p) => el('button', { textContent: nomePasta(p), title: p, onclick: () => { definirPastaNova(p); $('#entrada').focus(); } }))));
}

// ---------------------------------------------------------------- navegação
function mostrar(id) {
  estado.visao = id;
  for (const v of document.querySelectorAll('.visao')) v.hidden = v.id !== id;
  if (id === 'conversa' || id === 'inicio') $(id === 'conversa' ? '#compositor-conversa-lugar' : '#compositor-inicio-lugar').append($('#compositor'));
  fecharLateral();
  fecharPopovers();
}
function irInicio() {
  estado.atual = null; estado.termAtual = null;
  mostrar('inicio'); desenharLista(); desenharRecentes();
  if (!$('#nova-pasta').value) definirPastaNova(localStorage.getItem('ultimaPasta') || '');
  else if (!$('#nova-projeto').childElementCount) definirPastaNova($('#nova-pasta').value);
  focarSemTeclado($('#entrada'));
  history.replaceState(null, '', '/');
}
function irAgentes() {
  estado.atual = null; estado.termAtual = null;
  mostrar('agentes'); desenharLista(); desenharTodosAgentes();
  history.replaceState(null, '', '#agentes');
}
async function abrirSessao(id, { manterRolagem = false, depois } = {}) {
  const trocou = estado.atual !== id;
  estado.atual = id; estado.termAtual = null; estado.delta = '';
  mostrar('conversa'); desenharLista();
  const j = await api('GET', `/api/sessoes/${id}`);
  if (estado.atual !== id) return;
  estado.sessoes.set(id, j.sessao);
  estado.eventos = j.eventos;
  estado.pendentes = new Set(j.pendentes);
  desenharCabecalho();
  desenharAgentes();
  desenharLinha({ rolar: !manterRolagem });
  if (trocou) { estado.comentarios = []; if (!$('#gaveta-diff').hidden) fecharGaveta(); }
  atualizarDiff(id);
  carregarPreview(id);
  $('#pop-preview').hidden = true;
  history.replaceState(null, '', `#${id}`);
  if (trocou || !manterRolagem) focarSemTeclado($('#entrada'));
  depois?.();
}
function abrirTerminal(s) {
  estado.atual = null; estado.termAtual = s.sid;
  mostrar('terminal'); desenharLista();
  $('#term-titulo').textContent = nomePasta(s.pasta);
  $('#term-sub').textContent = `${s.pasta} · ${STATUS[s.status]}${s.padrao ? ` · padrão ${s.padrao}` : ''}${s.agentes ? ` · ${s.agentes} agente(s)` : ''} · ${quando(s.t)}`;
  $('#term-pedido').textContent = s.pedido || '(sem pedido registrado)';
  $('#btn-continuar').onclick = async () => {
    const { sessao } = await api('POST', '/api/sessoes', { pasta: s.pasta, retomar: s.sid, titulo: s.pedido?.slice(0, 70) });
    estado.sessoes.set(sessao.id, sessao);
    abrirSessao(sessao.id);
    toast('Sessão trazida para a tela. Mande uma mensagem para continuar.');
  };
}
// no celular, focar um campo sozinho abre o teclado e cobre metade da tela: só foca quando há mouse
const telaDeToque = () => window.matchMedia('(pointer: coarse)').matches;
function focarSemTeclado(campo) { if (!telaDeToque()) campo?.focus(); }
function abrirLateral() { document.body.classList.add('lateral-aberta'); $('#veu').hidden = false; focarSemTeclado($('#filtro')); }
function fecharLateral() { document.body.classList.remove('lateral-aberta'); $('#veu').hidden = true; }
function navegarConversa(dir) {
  const itens = [...document.querySelectorAll('#lista .item[data-sid]')].filter((x) => x.offsetParent || !window.matchMedia('(min-width: 901px)').matches);
  if (!itens.length) return;
  const i = itens.findIndex((x) => x.dataset.sid === estado.atual);
  const prox = itens[(i + dir + itens.length) % itens.length] || itens[0];
  abrirSessao(prox.dataset.sid);
}

// ---------------------------------------------------------------- cabeçalho
function opcoes(sel, lista, valor) {
  trocar(sel, ...lista.map(([v, t]) => el('option', { value: v, textContent: t })));
  sel.value = valor ?? lista[0][0];
}
function desenharCabecalho() {
  const s = estado.sessoes.get(estado.atual);
  if (!s) return;
  if (document.activeElement !== $('#titulo')) $('#titulo').value = s.titulo || 'Nova conversa';
  $('#cab-pasta').textContent = s.pasta;
  $('#cab-pasta').title = s.pasta;
  const ag = ativosDe(s);
  const st = $('#cab-status');
  st.className = s.status;
  trocar(st, el('span', { class: `ponto ${s.status}`, 'aria-hidden': 'true' }), STATUS[s.status] || s.status,
    ag ? el('span', { class: 'ag-tag', style: 'color:var(--ciano)', textContent: `· ${ag} agente${ag > 1 ? 's' : ''} rodando` }) : null,
    s.status === 'limite' ? el('span', { class: 'cab-limite' }, ` · volta às ${horaCurta(s.retomarEm)} `,
      el('button', { class: 'mini', textContent: 'Retomar agora', title: 'Tenta continuar já (se o limite ainda não voltou, volta a esperar)', onclick: () => acaoLimite(s.id, 'agora') }),
      el('button', { class: 'mini', textContent: 'Cancelar', title: 'Não continuar sozinho', onclick: () => acaoLimite(s.id, 'cancelar') }),
      ...((estado.contas || {})[s.ia || 'claude'] || []).filter((c) => (c.id || null) !== (s.conta || null)).slice(0, 3).map((c) => el('button', { class: 'mini primario', textContent: `Continuar com ${c.nome}`,
        title: 'Troca para esta conta e continua agora, na mesma sessão', onclick: async () => {
          try { await acaoLimite(s.id, 'cancelar'); await api('PATCH', `/api/sessoes/${s.id}`, { conta: c.id || '0' });
            await api('POST', `/api/sessoes/${s.id}/mensagens`, { texto: `Continue de onde parou (troquei para a conta ${c.nome}).` }); }
          catch (x) { toast(x.message, 6000); }
        } }))) : null);
  const contasIa = (estado.contas || {})[s.ia || 'claude'] || [];
  $('#cab-conta').hidden = contasIa.length < 2;
  if (contasIa.length > 1 && document.activeElement !== $('#cab-conta')) opcoes($('#cab-conta'), contasIa.map((c) => [c.id || '0', `👤 ${c.nome}`]), s.conta || '0');
  $('#cab-conta').disabled = ['trabalhando', 'esperando'].includes(s.status);
  if (document.activeElement !== $('#cab-modelo')) opcoes($('#cab-modelo'), MODELOS, s.modelo || '');
  if (document.activeElement !== $('#cab-effort')) opcoes($('#cab-effort'), EFFORTS, s.effort || '');
  const outra = s.ia && s.ia !== 'claude';
  $('#cab-modelo').hidden = outra; $('#cab-effort').hidden = outra;
  document.body.classList.toggle('outra-ia', !!outra);
  if (document.activeElement !== $('#cab-ia')) opcoes($('#cab-ia'), IAS_OPCOES, s.ia || 'claude');
  $('#cab-ia').disabled = ['trabalhando', 'esperando'].includes(s.status);
  if (document.activeElement !== $('#cab-modo')) opcoes($('#cab-modo'), MODOS, s.modo || 'default');
  $('#btn-parar').hidden = !['trabalhando', 'esperando'].includes(s.status);
  const nv = [...estado.vigias.values()].filter((v) => v.conversa === s.id && v.estado === 'ativo').length;
  $('#n-vigias').textContent = nv ? String(nv) : '';
  $('#menu [data-acao=arquivar]').textContent = s.arquivada ? 'Desarquivar' : 'Arquivar';
  const wt = s.worktree && !s.worktree.removida ? s.worktree : null;
  $('#cab-branch').textContent = wt ? `⑂ ${wt.branch} ← ${wt.base}` : '';
  $('#cab-branch').title = wt ? `Worktree isolada: branch ${wt.branch}, criada a partir de ${wt.base}` : '';
  $('#btn-automerge').hidden = !s.temGit || !!s.worktree?.removida;
  $('#menu [data-acao=remover-worktree]').hidden = !wt;
  desenharBotaoMudancas();
  desenharCtx();
}

// ---------------------------------------------------------------- medidor de contexto
function desenharCtx() {
  const s = estado.sessoes.get(estado.atual);
  const c = s?.contexto;
  const box = $('#ctx');
  if (!c || !c.max) { box.hidden = true; $('#pop-ctx').hidden = true; return; }
  box.hidden = false;
  const pct = c.pct ?? (c.usados / c.max) * 100;
  const nv = nivelCtx(pct);
  box.className = `ctx ${nv}`;
  const b = $('#ctx-btn');
  trocar(b, el('span', { class: 'anel', style: `--p:${Math.min(100, pct)}`, 'aria-hidden': 'true' }),
    `${tokens(c.usados)} / ${tokens(c.max)}`, nv ? ` · ${Math.round(pct)}%` : '');
  b.title = `Contexto da conversa: ${pct}% usado${nv ? ' (perto de compactar)' : ''}`;
  b.setAttribute('aria-label', `Contexto da conversa: ${tokens(c.usados)} de ${tokens(c.max)} tokens, ${pct}%. Abrir detalhes`);
  if (!$('#pop-ctx').hidden) desenharPopCtx();
}
function desenharPopCtx() {
  const s = estado.sessoes.get(estado.atual);
  const c = s?.contexto;
  const pop = $('#pop-ctx');
  if (!c) return;
  const pct = c.pct ?? (c.usados / c.max) * 100;
  const nv = nivelCtx(pct);
  const cats = (c.categorias || []).slice(0, 8);
  const cor = (i) => `var(--c${i + 1})`;
  const pctDe = (n) => `${((n / c.max) * 100).toFixed(n / c.max < 0.01 ? 1 : 0).replace('.', ',')}%`;
  const base = (c.usados || 0) + (c.reserva || 0) || c.max; // a pilha mostra a composição do que está ocupado; o anel mostra o total
  trocar(pop, 
    el('h4', {}, el('span', { textContent: `Contexto · ${pct}%` }),
      el('button', { class: 'fantasma pequeno', textContent: '↻ Atualizar', title: 'Medir de novo agora', onclick: atualizarCtx })),
    el('div', { class: 'meta', textContent: `${c.modelo || s.modeloReal || s.modelo || 'modelo padrão'}${c.t ? ` · medido ${quando(c.t) === 'agora' ? 'agora' : `há ${quando(c.t)}`}` : ''}` }),
    el('div', { class: 'ctx-pilha', role: 'img', 'aria-label': `${tokens(c.usados)} usados de ${tokens(c.max)}` },
      cats.map((x, i) => el('i', { style: `width:${(x.tokens / base) * 100}%;background:${cor(i)}`, title: `${x.nome}: ${tokens(x.tokens)}` })),
      c.reserva ? el('i', { class: 'reserva', style: `width:${(c.reserva / base) * 100}%`, title: `Reserva de compactação: ${tokens(c.reserva)}` }) : null),
    el('div', { class: 'ctx-pilha-legenda' }, el('span', { textContent: `${tokens(c.usados)} usados + reserva` }), el('span', { textContent: `${tokens(c.livre ?? (c.max - c.usados))} livres de ${tokens(c.max)}` })),
    el('h5', { textContent: 'Divisão (% da janela)' }),
    el('div', { class: 'ctx-cats' },
      cats.map((x, i) => el('div', { class: 'c' }, el('span', { class: 'sw', style: `background:${cor(i)}` }), el('span', { textContent: x.nome }),
        el('span', { class: 'mono', textContent: tokens(x.tokens) }), el('span', { class: 'mono', textContent: pctDe(x.tokens) }))),
      c.reserva ? el('div', { class: 'c' }, el('span', { class: 'sw reserva' }), el('span', { textContent: 'Reserva (compactação)' }),
        el('span', { class: 'mono', textContent: tokens(c.reserva) }), el('span', { class: 'mono', textContent: pctDe(c.reserva) })) : null,
      c.livre != null ? el('div', { class: 'c' }, el('span', { class: 'sw livre' }), el('span', { textContent: 'Livre' }),
        el('span', { class: 'mono', textContent: tokens(c.livre) }), el('span', { class: 'mono', textContent: pctDe(c.livre) })) : null),
    nv ? el('div', { class: `ctx-alerta ${nv}`, textContent: nv === 'n90'
      ? '! Acima de 90%: a conversa vai ser compactada a qualquer momento. Para um assunto novo, comece outra conversa.'
      : '▲ Passou de 70%: perto de compactar. Detalhes antigos podem ser resumidos.' }) : null,
    controleCompactacao());
}

// Compactação controlada: limite global (padrão 75%), compactar agora, e o que acontece na compactação.
function controleCompactacao() {
  const limite = estado.config?.compactarEm ?? 75;
  const sel = el('select', { class: 'pequeno', 'aria-label': 'Compactar sozinho em', onchange: async (e) => {
    const r = await api('PATCH', '/api/config', { compactarEm: Number(e.target.value) }).catch((x) => { toast(x.message); return null; });
    if (r) { estado.config = r.config; toast(r.config.compactarEm ? `Compacta sozinho em ${r.config.compactarEm}%` : 'Compactação automática da tela desligada'); }
  } });
  opcoes(sel, [['60', '60%'], ['70', '70%'], ['75', '75%'], ['80', '80%'], ['90', '90%'], ['0', 'desligado (só o Claude Code)']], String(limite));
  const s = estado.sessoes.get(estado.atual);
  const ocupado = ['trabalhando', 'esperando'].includes(s?.status);
  return el('div', { class: 'ctx-compactar' },
    el('div', { class: 'linha' }, el('span', { textContent: 'Compactar sozinho em' }), sel),
    el('button', { class: 'pequeno', textContent: '🗜 Compactar agora', disabled: ocupado, title: ocupado ? 'Espere a resposta terminar' : 'Resume a conversa agora e segue de onde parou',
      onclick: async () => { await api('POST', `/api/sessoes/${estado.atual}/compactar`).catch((x) => toast(x.message)); $('#pop-ctx').hidden = true; } }),
    el('p', { class: 'sub', textContent: 'Compacta entre uma resposta e outra (nunca no meio), espera agentes em segundo plano terminarem, e salva um ponto de retomada antes: pedido, plano, arquivos, git e próximo passo voltam pro Claude logo depois.' }));
}
async function atualizarCtx() {
  const id = estado.atual;
  try {
    const { contexto } = await api('GET', `/api/sessoes/${id}/contexto`);
    const s = estado.sessoes.get(id);
    if (s && contexto) { s.contexto = contexto; desenharCtx(); desenharLista(); }
    else toast('Contexto indisponível agora (a conversa não está ativa).');
  } catch (e) { toast(e.message); }
}
function abrirPopCtx(fixo) {
  estado.popCtx = fixo ? 'fixo' : 'hover';
  desenharPopCtx();
  $('#pop-ctx').hidden = false;
  $('#ctx-btn').setAttribute('aria-expanded', 'true');
}
function fecharPopCtx() {
  estado.popCtx = null;
  $('#pop-ctx').hidden = true;
  $('#ctx-btn').setAttribute('aria-expanded', 'false');
}

// ---------------------------------------------------------------- uso da assinatura
function nivelJanela(j) {
  const sev = String(j.severidade || '').toLowerCase();
  if (/crit|exceed|reject|error|danger|block|high/.test(sev)) return 'critico';
  if (/warn|aviso|medium|approach/.test(sev)) return 'aviso';
  if (j.pct >= 90) return 'critico';
  if (j.pct >= 70) return 'aviso';
  return 'normal';
}
const SEV_IC = { aviso: '▲', critico: '!' };
function linhaJanela(j, detalhe) {
  const nv = nivelJanela(j);
  const pct = Math.round(j.pct ?? 0);
  const reset = j.reseta ? (detalhe ? `reseta ${emQuanto(j.reseta)} · ${horaLocal(j.reseta)}` : `reseta ${emQuanto(j.reseta)}`) : '';
  return el('div', { class: `janela nivel-${nv}`, title: j.reseta ? `Reseta ${horaLocal(j.reseta)}` : '' },
    el('span', { class: 'rot' }, SEV_IC[nv] ? el('span', { class: 'sev-ic', textContent: SEV_IC[nv] }) : null, j.rotulo,
      detalhe && j.ativa ? el('span', { class: 'mono', style: 'font-size:10.5px;color:var(--fraco)', textContent: '(ativa)' }) : null),
    el('span', { class: 'pct', textContent: `${pct}%` }),
    el('span', { class: 'barra', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct), 'aria-label': j.rotulo },
      el('i', { style: `width:${Math.min(100, Math.max(0, j.pct ?? 0))}%` })),
    reset ? el('span', { class: 'reset', textContent: reset }) : null);
}
function limiteAtivo() {
  const l = estado.limite;
  if (!l || !['allowed_warning', 'rejected'].includes(l.status)) return null;
  const fim = paraMs(l.resetsAt);
  if (fim && fim < Date.now()) return null;
  return l;
}
function textoLimite(l) {
  const u = l.utilization != null ? Math.round(l.utilization <= 1 ? l.utilization * 100 : l.utilization) : null;
  const tipo = { five_hour: 'sessão de 5 h', seven_day: 'semana', seven_day_opus: 'semana (Opus)', seven_day_sonnet: 'semana (Sonnet)' }[l.rateLimitType] || (l.rateLimitType || '').replace(/_/g, ' ');
  const reset = l.resetsAt ? ` · reseta ${emQuanto(l.resetsAt)} (${horaLocal(l.resetsAt)})` : '';
  return l.status === 'rejected'
    ? `■ Limite da assinatura atingido${tipo ? ` (${tipo})` : ''}${reset}`
    : `▲ Perto do limite da assinatura${tipo ? ` (${tipo}${u != null ? ` · ${u}%` : ''})` : ''}${reset}`;
}
function desenharUso() {
  const u = estado.uso;
  const box = $('#uso');
  if (!u) {
    // sem a leitura da assinatura do Claude o painel continua acessível pelas outras IAs conectadas
    const outras = (estado.limites?.ias || []).some((it) => it.conectado);
    box.hidden = !outras;
    box.className = 'uso';
    if (outras) trocar($('#uso-resumo'), el('span', { class: 'uso-cab' }, el('span', { textContent: 'Limites das IAs' })),
      el('span', { class: 'janela', textContent: 'Claude: sem leitura da assinatura agora' }));
    desenharFaixaLimite();
    return;
  }
  box.hidden = false;
  const lim = limiteAtivo();
  const pior = (u.janelas || []).map(nivelJanela).reduce((a, n) => (n === 'critico' || a === 'critico' ? 'critico' : n === 'aviso' || a === 'aviso' ? 'aviso' : 'normal'), 'normal');
  box.className = `uso${lim?.status === 'rejected' ? ' bloqueado' : lim || pior !== 'normal' ? ' alerta' : ''}`;
  const janelas = (u.janelas || []).slice(0, 3);
  trocar($('#uso-resumo'), 
    el('span', { class: 'uso-cab' }, el('span', { textContent: 'Assinatura' }), el('span', { class: 'plano', textContent: u.plano || '' })),
    lim ? el('span', { class: 'uso-alerta', textContent: lim.status === 'rejected' ? `■ Limite atingido${lim.resetsAt ? ` · ${emQuanto(lim.resetsAt)}` : ''}` : '▲ Perto do limite' }) : null,
    ...(janelas.length ? janelas.map((j) => linhaJanela(j, false)) : [el('span', { class: 'janela', textContent: u.disponivel ? 'Sem limites informados' : 'Limites indisponíveis' })]));
  desenharMiniLimites();
  if (!$('#modal-limites').hidden) desenharLimites();
  desenharFaixaLimite();
}
function aoLimite(info) {
  const antes = estado.limite?.status;
  estado.limite = info;
  if (info && ['allowed_warning', 'rejected'].includes(info.status) && antes !== info.status) {
    estado.limiteDispensado = null;
    toast(textoLimite(info), 6000);
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) new Notification('dev-area', { body: textoLimite(info), tag: 'limite' });
  }
  desenharUso();
}
function desenharFaixaLimite() {
  const f = $('#faixa-limite');
  const l = limiteAtivo();
  if (!l || estado.limiteDispensado === `${l.status}${l.resetsAt}`) { f.hidden = true; return; }
  f.hidden = false;
  trocar(f, el('div', { class: l.status === 'rejected' ? 'rejeitado' : '' },
    el('span', { textContent: textoLimite(l) }),
    el('button', { class: 'fantasma pequeno', textContent: 'Detalhes', onclick: abrirLimites }),
    el('button', { class: 'fantasma pequeno', textContent: '✕', 'aria-label': 'Dispensar aviso', onclick: () => { estado.limiteDispensado = `${l.status}${l.resetsAt}`; f.hidden = true; } })));
}
// ---------------------------------------------------------------- painel de limites (Claude, Codex, Gemini)
// GET /api/limites: um cartão por IA com janelas (pct ou usado/limite), reset, uso de hoje pela tela e último erro.
function nivelLimite(j) {
  if (j.pct == null) return 'normal';
  return nivelJanela(j);
}
const milhar = (n) => (n >= 1e6 ? `${(n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi` : n >= 1e3 ? `${(n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : String(n || 0));
function textoVolta(t) {
  const ms = paraMs(t);
  if (!ms) return '';
  const d = new Date(ms);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const dia = d.toDateString() === new Date().toDateString() ? '' : ` de ${d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}`;
  return `volta às ${hora}${dia} · ${emQuanto(ms)}`;
}
function linhaLimite(j) {
  const nv = nivelLimite(j);
  const temPct = j.pct != null;
  const valor = temPct ? `${Math.round(j.pct)}%` : j.usado != null ? `${j.usado}${j.limite ? ` / ${j.limite}` : ''}` : '—';
  return el('div', { class: `janela nivel-${nv}` },
    el('span', { class: 'rot' }, SEV_IC[nv] ? el('span', { class: 'sev-ic', textContent: SEV_IC[nv] }) : null, j.rotulo),
    el('span', { class: 'pct', textContent: valor }),
    temPct ? el('span', { class: 'barra', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(j.pct)), 'aria-label': j.rotulo },
      el('i', { style: `width:${Math.min(100, Math.max(0, j.pct))}%` })) : null,
    j.reseta || j.nota ? el('span', { class: 'reset', textContent: [j.nota, j.reseta ? textoVolta(j.reseta) : ''].filter(Boolean).join(' · ') }) : null);
}
function cartaoLimite(it) {
  const pior = it.janelas.map(nivelLimite).reduce((a, n) => (n === 'critico' || a === 'critico' ? 'critico' : n === 'aviso' || a === 'aviso' ? 'aviso' : 'normal'), 'normal');
  const bloq = !!it.bloqueado || (it.id === 'claude' && limiteAtivo()?.status === 'rejected');
  const semDados = !it.janelas.length && !it.hoje?.execucoes;
  const estadoTxt = !it.instalado ? 'não instalado' : it.conectado ? (it.como || 'conectado') : 'não conectado';
  const e = it.ultimoErro;
  const reset = it.janelas.find((j) => j.reseta)?.reseta;
  return el('section', { class: `lim-card nivel-${bloq ? 'critico' : pior}${bloq ? ' bloqueado' : ''}${it.conectado ? '' : ' off'}`, 'aria-label': it.nome },
    el('header', {},
      el('b', { textContent: it.nome }),
      it.plano ? el('span', { class: 'chip-padrao', textContent: it.plano }) : null,
      el('span', { class: 'lim-estado', textContent: estadoTxt })),
    bloq ? el('div', { class: 'lim-alerta', textContent: `■ Limite atingido${reset ? ` · ${textoVolta(reset)}` : ''}` }) : null,
    it.id === 'claude' && limiteAtivo()?.status === 'allowed_warning' ? el('div', { class: 'lim-alerta aviso', textContent: textoLimite(limiteAtivo()) }) : null,
    it.modelo ? el('div', { class: 'lim-meta', textContent: `Modelo: ${it.modelo}` }) : null,
    ...it.janelas.map(linhaLimite),
    semDados ? el('div', { class: 'lim-vazio', textContent: it.conectado ? 'sem dados ainda — use uma vez' : 'conecte em 🔑 Contas para ver os limites' }) : null,
    it.id === 'claude' && (it.divisao || []).length ? el('details', { class: 'lim-det' }, el('summary', { textContent: 'Divisão por produto (semana)' }),
      ...it.divisao.map((d) => el('div', { class: 'lim-linha' }, el('span', { textContent: d.nome }),
        el('span', { class: 'mono', textContent: `${Math.round(d.pct ?? 0)}%${d.pctDoLimite != null ? ` · ${Math.round(d.pctDoLimite)}% lim.` : ''}` })))) : null,
    it.extra ? el('div', { class: 'lim-meta', textContent: `Uso extra: ${it.extra.ativo ? `ligado${it.extra.usado != null ? ` · usado ${it.extra.usado}` : ''}${it.extra.limite != null ? ` de ${it.extra.limite}` : ''}` : 'desligado'}` }) : null,
    it.creditos && (it.creditos.tem || it.creditos.ilimitado) ? el('div', { class: 'lim-meta', textContent: `Créditos: ${it.creditos.ilimitado ? 'ilimitados' : it.creditos.saldo ?? 'sim'}` }) : null,
    it.hoje && it.hoje.execucoes ? el('div', { class: 'lim-meta', textContent: `Hoje pela tela: ${it.hoje.execucoes} ${it.hoje.execucoes === 1 ? 'execução' : 'execuções'}${it.hoje.erros ? ` (${it.hoje.erros} com erro)` : ''} · ${milhar(it.hoje.tokens.entrada)} tokens de entrada · ${milhar(it.hoje.tokens.saida)} de saída` }) : null,
    e ? el('div', { class: `lim-erro${e.tipo === 'limite' ? ' limite' : ''}`, title: e.texto },
      `Último ${e.codigo === 429 ? 'limite (429)' : 'erro (503)'} ${horaLocal(e.quando)}${e.modelo ? ` · ${e.modelo}` : ''}${e.limite ? ` · cota ${e.limite}` : ''}${e.tentarEm ? ` · pediu ${e.tentarEm} s` : ''}`) : null,
    el('div', { class: 'lim-fonte' }, `Fonte: ${it.fonte}${it.atualizado ? ` · ${ha(it.atualizado)}` : ''}`,
      it.link ? el('a', { href: it.link, target: '_blank', rel: 'noopener', textContent: 'cota real no AI Studio ↗' }) : null));
}
async function carregarLimites(forcar = false) {
  const btn = $('#lim-atualizar');
  if (forcar) { btn.disabled = true; btn.textContent = 'atualizando…'; }
  try { estado.limites = await api('GET', `/api/limites${forcar ? '?forcar' : ''}`); }
  catch (e) { if (forcar) toast(e.message); }
  finally { btn.disabled = false; btn.textContent = '↻ Atualizar'; }
  desenharMiniLimites();
  if (!$('#modal-limites').hidden) desenharLimites();
}
function desenharLimites() {
  const l = estado.limites;
  if (!l) { trocar($('#lim-lista'), el('div', { class: 'lim-vazio', textContent: 'carregando…' })); return; }
  // o Claude usa o uso mais novo que chegou pelo SSE (o servidor só relê a cada minuto)
  const u = estado.uso;
  const ias = l.ias.map((it) => (it.id === 'claude' && u && u.atualizado > (it.atualizado || 0)
    ? { ...it, plano: u.plano || it.plano, janelas: u.janelas || [], divisao: u.divisao || [], extra: u.extra, atualizado: u.atualizado } : it));
  trocar($('#lim-lista'), ...ias.map(cartaoLimite));
}
function abrirLimites() {
  if (window.matchMedia('(max-width: 900px)').matches) fecharLateral(); // no celular a gaveta sai da frente da folha
  $('#modal-limites').hidden = false;
  $('#uso-resumo').setAttribute('aria-expanded', 'true');
  desenharLimites();
  if (!estado.limites || Date.now() - estado.limites.atualizado > 60_000) carregarLimites();
  $('#lim-fechar').focus();
}
function fecharLimites() { $('#modal-limites').hidden = true; $('#uso-resumo').setAttribute('aria-expanded', 'false'); }
// indicadores pequenos do Codex e do Gemini embaixo da barra do Claude
function desenharMiniLimites() {
  const box = $('#uso-outras');
  if (!box) return;
  if (!estado.uso) desenharUso(); // a caixa da lateral depende das outras IAs quando o Claude não respondeu
  const ias = (estado.limites?.ias || []).filter((it) => it.id !== 'claude' && it.conectado);
  box.hidden = !ias.length;
  trocar(box, ...ias.map((it) => {
    const j = it.janelas.find((x) => x.pct != null);
    const nv = it.bloqueado ? 'critico' : j ? nivelLimite(j) : 'normal';
    const txt = it.bloqueado ? 'limite' : j ? `${Math.round(j.pct)}%` : `${it.hoje?.execucoes || 0} hoje`;
    return el('span', { class: `mini-lim nivel-${nv}`, title: `${it.nome}: ${j ? `${j.rotulo} ${Math.round(j.pct)}%` : txt}` }, el('span', { textContent: it.nome }), el('b', { textContent: txt }));
  }));
}
function aoMudarLimites(ev) {
  if (ev.erro?.tipo === 'limite') toast(`${ev.ia === 'codex' ? 'Codex' : 'Gemini'} bateu o limite da conta. Veja em Limites das IAs.`, 6000);
  clearTimeout(aoMudarLimites.t);
  aoMudarLimites.t = setTimeout(() => carregarLimites(), 1500);
}

function fecharPopovers() { fecharPopCtx(); $('#menu').hidden = true; $('#btn-menu').setAttribute('aria-expanded', 'false'); }

// ---------------------------------------------------------------- agentes
const rodandoAg = (a) => a.status === 'rodando' || a.status === 'pausado';
function duracaoAg(a) {
  if (rodandoAg(a)) return Date.now() - (a.inicio || Date.now());
  if (a.duracao) return a.duracao;
  if (a.fim && a.inicio) return paraMs(a.fim) - a.inicio;
  return 0;
}
function cartaoAgente(a, { sessao, naConversa } = {}) {
  const vivo = rodandoAg(a);
  const temCartao = naConversa && a.ferramenta && estado.eventos.some((e) => e.k === 'ferramenta' && e.id === a.ferramenta);
  const tipo = a.tipo === 'local_bash' ? 'comando' : a.tipo;
  return el('div', { class: `ag ${a.status}`, id: naConversa ? `painel-ag-${a.id}` : null, tabindex: naConversa ? '-1' : null },
    el('span', { class: `ponto ${a.status}`, 'aria-hidden': 'true' }),
    el('span', { class: 'ag-tit' }, el('span', { class: 'tipo', textContent: tipo }), el('span', { class: 'desc', textContent: a.descricao || '(sem descrição)', title: a.descricao || '' }),
      a.segundoPlano ? el('span', { class: 'bg-tag', textContent: '2º plano', title: 'Rodando em segundo plano: segue mesmo depois que o Claude responde' }) : null),
    el('span', { class: 'relogio', 'data-inicio': vivo ? String(a.inicio || Date.now()) : null, title: vivo ? 'tempo rodando' : 'duração', textContent: relogio(duracaoAg(a)) }),
    el('span', { class: 'linha2' },
      el('span', { class: 'estado-txt', textContent: STATUS_AG[a.status] || a.status }),
      a.acoes != null ? el('span', { textContent: `${a.acoes} ${a.acoes === 1 ? 'ação' : 'ações'}` }) : null,
      a.ultima && vivo ? el('span', {}, 'última: ', el('span', { class: 'mono', textContent: a.ultima })) : null,
      a.tokens ? el('span', { class: 'mono', textContent: `${tokens(a.tokens)} tokens` }) : null,
      sessao ? el('span', { class: 'conv', textContent: `em ${sessao.titulo || nomePasta(sessao.pasta)}` }) : null,
      !vivo && a.fim ? el('span', { textContent: `terminou ${ha(paraMs(a.fim))}` }) : null),
    a.resumo ? el('span', { class: 'resumo', html: a.resumo.split(/\n/).filter((x) => x.trim()).map(inline).join('<br>') }) : null,
    a.erro ? el('span', { class: 'erro-txt', textContent: `▲ ${a.erro}` }) : null,
    temCartao ? el('button', { class: 'ir pequeno fantasma', textContent: '↧ ver na conversa', onclick: () => irParaCartaoAgente(a.ferramenta) }) : null,
    sessao ? el('button', { class: 'ir pequeno fantasma', textContent: '→ abrir conversa', onclick: () => abrirSessao(sessao.id, { depois: () => a.ferramenta && irParaCartaoAgente(a.ferramenta, false) }) }) : null);
}
function desenharAgentes() {
  const s = estado.sessoes.get(estado.atual);
  const box = $('#painel-agentes');
  const lista = s?.agentes || [];
  if (!lista.length) { box.hidden = true; trocar(box, ); return; }
  const vivos = lista.filter(rodandoAg);
  const ruins = lista.filter((a) => ['falhou', 'interrompido'].includes(a.status));
  const feitos = lista.filter((a) => !rodandoAg(a) && !ruins.includes(a));
  const salvo = estado.agAberto.get(s.id);
  const aberto = salvo ?? vivos.length > 0;
  const feitosAberto = box.querySelector('.feitos')?.open ?? false;
  box.hidden = false;
  box.className = `painel-agentes${vivos.length ? ' vivo' : ''}`;
  const det = el('details', { open: aberto, ontoggle: (e) => estado.agAberto.set(s.id, e.target.open) },
    el('summary', {},
      el('b', { textContent: 'Agentes' }),
      vivos.length ? el('span', { class: 'ativos' }, el('span', { class: 'ponto rodando', 'aria-hidden': 'true' }), `${vivos.length} rodando`) : null,
      ruins.length ? el('span', { style: 'color:var(--erro);font-weight:600', textContent: `▲ ${ruins.length} com problema` }) : null,
      feitos.length ? el('span', { textContent: `${feitos.length} terminado${feitos.length > 1 ? 's' : ''}` }) : null,
      vivos.length ? el('span', { class: 'nota', textContent: 'seguem rodando mesmo se você fechar a janela' }) : null),
    el('div', { class: 'ag-lista' },
      vivos.map((a) => cartaoAgente(a, { naConversa: true })),
      ruins.map((a) => cartaoAgente(a, { naConversa: true })),
      feitos.length ? el('details', { class: 'feitos', open: feitosAberto || (!vivos.length && !ruins.length) },
        el('summary', { textContent: `Terminados (${feitos.length})` }), feitos.map((a) => cartaoAgente(a, { naConversa: true }))) : null));
  trocar(box, det);
}
function desenharTodosAgentes() {
  const box = $('#agentes-todos');
  const sess = [...estado.sessoes.values()].filter((s) => (s.agentes || []).length)
    .sort((a, b) => ativosDe(b) - ativosDe(a) || b.atualizada - a.atualizada);
  if (!sess.length) { trocar(box, el('p', { class: 'sub', textContent: 'Nenhum agente registrado ainda.' })); return; }
  trocar(box, ...sess.map((s) => {
    const lista = [...(s.agentes || [])].sort((a, b) => (rodandoAg(b) ? 1 : 0) - (rodandoAg(a) ? 1 : 0));
    return el('section', { class: 'ag-grupo' },
      el('h3', {}, el('span', { class: `ponto ${ativosDe(s) ? 'rodando' : s.status}`, 'aria-hidden': 'true' }), s.titulo || nomePasta(s.pasta),
        el('span', { class: 'mono', style: 'color:var(--fraco);font-weight:400', textContent: nomePasta(s.pasta) }),
        el('button', { class: 'pequeno', textContent: 'Abrir conversa →', onclick: () => abrirSessao(s.id) })),
      el('div', { class: 'ag-lista', style: 'padding:0' }, lista.map((a) => cartaoAgente(a))));
  }));
}
function irParaCartaoAgente(ferramenta, suave = true) {
  const alvo = document.querySelector(`#linha [data-ferramenta="${CSS.escape(ferramenta)}"]`);
  if (!alvo) return;
  const det = alvo.closest('details.atividade');
  let p = alvo.parentElement; while (p) { if (p.tagName === 'DETAILS') p.open = true; p = p.parentElement; }
  alvo.scrollIntoView({ behavior: suave && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto', block: 'center' });
  alvo.classList.remove('destaque'); void alvo.offsetWidth; alvo.classList.add('destaque');
}
function irParaPainelAgente(id) {
  const s = estado.sessoes.get(estado.atual);
  if (s) estado.agAberto.set(s.id, true);
  desenharAgentes();
  const c = document.getElementById(`painel-ag-${id}`);
  if (!c) return;
  const feitos = c.closest('.feitos'); if (feitos) feitos.open = true;
  c.scrollIntoView({ block: 'nearest' });
  c.focus({ preventScroll: true });
  c.classList.remove('destaque'); void c.offsetWidth; c.classList.add('destaque');
}
// selo vivo no cartão do agente na linha do tempo (liga evento 'ferramenta' com sessao.agentes[].ferramenta)
function seloAgente(ferramentaId) {
  const a = (estado.sessoes.get(estado.atual)?.agentes || []).find((x) => x.ferramenta === ferramentaId);
  if (!a) return null;
  const vivo = rodandoAg(a);
  return el('button', { class: `ag-vivo${vivo ? '' : ' fim'}`, title: 'Ver no painel de agentes', onclick: () => irParaPainelAgente(a.id) },
    vivo ? el('span', { 'data-inicio': String(a.inicio || Date.now()), textContent: relogio(duracaoAg(a)) }) : null,
    vivo ? ` · ${a.segundoPlano ? '2º plano' : 'rodando'}` : `${STATUS_AG[a.status] || a.status} · ${relogio(duracaoAg(a))}`);
}
function atualizarCartoesAgente() {
  document.querySelectorAll('#linha [data-ferramenta]').forEach((d) => {
    const velho = d.querySelector(':scope > .ag-vivo, :scope > .ag-cab > .ag-vivo');
    const novo = seloAgente(d.dataset.ferramenta);
    if (velho && novo) velho.replaceWith(novo);
    else if (!velho && novo) (d.querySelector(':scope > .ag-cab') || d).insertBefore(novo, d.querySelector(':scope > .det'));
  });
}
function tiquetaque() {
  const agora = Date.now();
  document.querySelectorAll('[data-inicio]').forEach((x) => { x.textContent = relogio(agora - Number(x.dataset.inicio)); });
}

// ---------------------------------------------------------------- linha do tempo
function desenharLinha({ rolar = true } = {}) {
  const linha = $('#linha');
  const perto = linha.scrollHeight - linha.scrollTop - linha.clientHeight < 160;
  const respostas = new Map(estado.eventos.filter((e) => e.k === 'resposta').map((e) => [e.id, e]));
  const resultados = new Map(estado.eventos.filter((e) => e.k === 'resultado').map((e) => [e.id, e]));
  const ativa = ['trabalhando', 'esperando'].includes(estado.sessoes.get(estado.atual)?.status);
  const abertos = new Set([...linha.querySelectorAll('details.atividade')].map((d, i) => (d.open ? i : -1)).filter((i) => i >= 0));
  const frag = document.createDocumentFragment();
  let grupo = null;
  const agentes = new Map();
  let plano = null;

  const fecharGrupo = () => { grupo = null; };
  const novoGrupo = () => {
    const det = el('details', { class: 'atividade' }, el('summary'), el('div', { class: 'acoes' }));
    det.dataset.n = '0';
    frag.append(el('div', { class: 'bloco' }, det));
    grupo = det;
    return det;
  };

  estado.eventos.forEach((ev) => {
    switch (ev.k) {
      case 'ia':
        fecharGrupo();
        frag.append(el('div', { class: 'bloco' }, el('div', { class: 'evento-ia' }, '↔ Trocou de ', el('b', { textContent: NOME_IA[ev.de] || ev.de }), ' para ', el('b', { textContent: NOME_IA[ev.para] || ev.para }))));
        break;
      case 'compactou':
        fecharGrupo();
        frag.append(el('div', { class: 'bloco' }, el('div', { class: 'evento-compactou' },
          el('span', { 'aria-hidden': 'true', textContent: '🗜 ' }), el('b', { textContent: 'Conversa compactada' }),
          ev.antes ? ` · ${tokens(ev.antes)} → ${tokens(ev.depois || 0)} tokens` : '',
          ev.trigger === 'auto' ? ' · automática do Claude Code' : '',
          el('span', { class: 'sub', textContent: ' · o ponto de retomada foi reinjetado; o Claude continua de onde parou' }))));
        break;
      case 'vigia':
        fecharGrupo();
        frag.append(el('div', { class: 'bloco' }, el('div', { class: 'evento-vigia' },
          ev.acao === 'criado' ? '◎ Vigiando: ' : ev.acao === 'cancelado' ? '✕ Vigia cancelado: ' : '🔔 ',
          el('b', { textContent: ev.titulo }), ev.acao === 'criado' && ev.entao ? ` → então: ${ev.entao}` : '')));
        break;
      case 'user': {
        fecharGrupo();
        if (ev.origem === 'limite') {
          frag.append(el('div', { class: 'bloco' }, el('div', { class: 'msg-vigia' }, el('span', { class: 'selo', textContent: '⏳ Retomada automática' }), 'O limite da assinatura voltou: continuando de onde parou.')));
          break;
        }
        if (ev.origem === 'agente') {
          frag.append(el('div', { class: 'bloco' }, el('div', { class: 'msg-vigia' }, el('span', { class: 'selo', textContent: '🤖 Subagente de outra IA' }), ev.texto)));
          break;
        }
        if (ev.origem === 'atualizacao') {
          frag.append(el('div', { class: 'bloco' }, el('div', { class: 'msg-vigia' }, el('span', { class: 'selo', textContent: '⟳ dev-area atualizado' }), ev.texto)));
          break;
        }
        if (ev.origem === 'vigia') {
          frag.append(el('div', { class: 'bloco' }, el('div', { class: 'msg-vigia' }, el('span', { class: 'selo', textContent: '◎ Mensagem do vigia' }), ev.texto)));
          break;
        }
        const mini = (ev.anexos || []).map((a) => (a.tipo.startsWith('image/')
          ? el('a', { href: a.url, target: '_blank' }, el('img', { src: a.url, alt: a.nome }))
          : el('a', { class: 'arquivo-chip', href: a.url, target: '_blank', textContent: `${iconeTipo(a.tipo)} ${a.nome}` })));
        frag.append(el('div', { class: 'bloco' },
          ev.texto ? el('div', { class: 'msg-user' }, ev.uuid ? botaoVoltar(ev) : null, el('div', { class: 'balao', textContent: ev.texto })) : null,
          mini.length ? el('div', { class: 'miniaturas' }, mini) : null));
        break;
      }
      case 'texto':
        fecharGrupo();
        frag.append(el('div', { class: 'bloco' }, el('div', { class: 'md', html: md(ev.texto) })));
        break;
      case 'ferramenta': {
        if (ev.tipo === 'plano') { plano = ev; break; }
        if (ev.tipo === 'oculta') break;
        if (ev.pai && agentes.has(ev.pai)) { agentes.get(ev.pai).append(linhaAcao(ev, resultados.get(ev.id), ativa)); break; }
        if (ev.tipo === 'padrao') {
          fecharGrupo();
          frag.append(el('div', { class: 'bloco' }, el('span', { class: 'chip-padrao', textContent: `Padrão: ${ev.resumo}` })));
          break;
        }
        const g = grupo || novoGrupo();
        g.dataset.n = String(Number(g.dataset.n) + 1);
        if (ev.tipo === 'agente') {
          const filhos = el('div', { class: 'filhos' });
          const res = resultados.get(ev.id);
          agentes.set(ev.id, filhos);
          const ag = (estado.sessoes.get(estado.atual)?.agentes || []).find((x) => x.ferramenta === ev.id);
          g.querySelector('.acoes').append(el('div', { class: 'agente', 'data-ferramenta': ev.id },
            el('div', { class: 'ag-cab' }, iconeStatus(res, ativa || (ag && rodandoAg(ag))), el('span', { class: 'rot', textContent: 'Agente' }), el('span', { textContent: ev.resumo }), seloAgente(ev.id)),
            filhos));
          g.dataset.agentes = String(Number(g.dataset.agentes || 0) + 1);
        } else {
          g.querySelector('.acoes').append(linhaAcao(ev, resultados.get(ev.id), ativa));
        }
        break;
      }
      case 'subtexto':
        if (agentes.has(ev.pai)) agentes.get(ev.pai).append(el('div', { class: 'subtexto', textContent: ev.texto }));
        break;
      case 'permissao':
        fecharGrupo();
        frag.append(el('div', { class: 'bloco' }, cartaoPermissao(ev, respostas.get(ev.id))));
        break;
      case 'pergunta':
        fecharGrupo();
        frag.append(el('div', { class: 'bloco' }, cartaoPergunta(ev, respostas.get(ev.id))));
        break;
      case 'fim':
        fecharGrupo();
        frag.append(el('div', { class: 'bloco' }, el('div', { class: `fim-turno${ev.ok ? '' : ' erro'}` },
          ev.ok ? `✓ pronto em ${segundos(ev.duracao)}` : `✗ ${ev.erro || 'erro'}`,
          !ev.ok && ev.erro === 'limite da assinatura' ? el('button', { class: 'mini', textContent: 'Ver limites', onclick: abrirLimites }) : null)));
        break;
      case 'aviso':
        frag.append(el('div', { class: 'bloco' }, el('div', { class: `aviso${ev.nivel === 'erro' ? ' erro' : ''}` }, ev.texto,
          ev.acao === 'limites' ? el('button', { class: 'mini', textContent: 'Abrir Limites', onclick: abrirLimites }) : null)));
        break;
      default: break;
    }
  });

  // resumo de cada atividade; a última fica aberta enquanto o Claude trabalha
  const grupos = frag.querySelectorAll('.atividade');
  grupos.forEach((g, idx) => {
    const n = Number(g.dataset.n); const ag = Number(g.dataset.agentes || 0);
    const ultima = idx === grupos.length - 1;
    const trabalhandoAqui = ultima && ativa && !estado.eventos.slice(-1).some((e) => e.k === 'fim');
    const agVivo = g.querySelector('.ag-vivo:not(.fim)');
    trocar(g.querySelector('summary'), 
      trabalhandoAqui ? el('span', { class: 'girando', textContent: '◐' }) : el('span', { class: 'ok-ic', textContent: '✓' }),
      `${n} ${n === 1 ? 'ação' : 'ações'}${ag ? ` · ${ag} agente${ag > 1 ? 's' : ''}` : ''}`,
      agVivo ? el('span', { style: 'color:var(--ciano);font-weight:600', textContent: '· agente rodando' }) : null);
    if (trabalhandoAqui) g.classList.add('viva');
    if (trabalhandoAqui || (ag && ultima && ativa) || agVivo || abertos.has(idx)) g.open = true;
  });

  const vivo = el('div', { class: 'bloco', id: 'vivo', 'aria-live': 'polite' });
  frag.append(vivo);
  trocar(linha, frag);
  desenharDelta();
  desenharPlano(plano);
  if (rolar || perto) linha.scrollTop = linha.scrollHeight;
  verPendente();
}

function desenharDelta() {
  const vivo = $('#vivo');
  if (!vivo) return;
  trocar(vivo, );
  if (estado.delta) vivo.append(el('div', { class: 'md digitando', html: md(estado.delta) }));
  else if (estado.sessoes.get(estado.atual)?.status === 'trabalhando' && estado.eventos.slice(-1)[0]?.k !== 'ferramenta') {
    vivo.append(el('div', { class: 'aviso' }, el('span', { class: 'girando', textContent: '◐' }), ' pensando…'));
  }
  const linha = $('#linha');
  if (linha.scrollHeight - linha.scrollTop - linha.clientHeight < 200) linha.scrollTop = linha.scrollHeight;
}

function desenharPlano(ev) {
  const box = $('#plano');
  if (!ev || !ev.detalhe) { box.hidden = true; return; }
  let itens = [];
  try { itens = JSON.parse(ev.detalhe); } catch { /* */ }
  if (!itens.length) { box.hidden = true; return; }
  const feitos = itens.filter((t) => t.status === 'completed').length;
  const aberto = box.querySelector('details')?.open ?? feitos < itens.length;
  const atual = itens.find((t) => t.status === 'in_progress');
  trocar(box, el('details', { open: aberto },
    el('summary', {}, el('b', { textContent: 'Plano' }), el('span', { class: 'mono', textContent: `${feitos}/${itens.length}` }),
      el('span', { class: 'prog', 'aria-hidden': 'true' }, el('i', { style: `width:${(feitos / itens.length) * 100}%` })),
      atual ? el('span', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap', textContent: `▸ ${atual.texto}` }) : null),
    el('ul', {}, itens.map((t) => el('li', { class: t.status === 'completed' ? 'feito' : t.status === 'in_progress' ? 'fazendo' : '' },
      el('span', { class: 'm', 'aria-hidden': 'true', textContent: t.status === 'completed' ? '✓' : t.status === 'in_progress' ? '▸' : '○' }),
      el('span', { textContent: t.texto }))))));
  box.hidden = false;
}

function iconeStatus(res, ativa) {
  if (!res) return el('span', { class: 'ic' }, ativa ? el('span', { class: 'girando', textContent: '◐' }) : '·');
  return el('span', { class: 'ic', textContent: res.erro ? '✗' : '✓', title: res.erro ? 'falhou' : 'ok' });
}
function linhaAcao(ev, res, ativa) {
  const d = el('div', { class: `acao${res ? (res.erro ? ' falhou' : ' ok') : ''}`, 'data-ferramenta': ev.id },
    iconeStatus(res, ativa), el('span', { class: 'rot', textContent: ev.rotulo }),
    el('button', { type: 'button', class: 'res mono', textContent: ev.resumo || '', title: 'Ver detalhes', 'aria-expanded': 'false' }), seloAgente(ev.id));
  const b = d.querySelector('.res');
  b.onclick = () => {
    const ja = d.querySelector('.det');
    b.setAttribute('aria-expanded', String(!ja));
    if (ja) return ja.remove();
    const txt = [ev.detalhe, res?.resumo && `→ ${res.resumo}`].filter(Boolean).join('\n\n') || '(sem detalhes)';
    d.append(el('div', { class: 'det mono', textContent: txt }));
  };
  return d;
}

// botão flutuante "precisa de você" quando o cartão pendente está fora da vista
function verPendente() {
  const b = $('#ir-pendente');
  const cartoes = [...document.querySelectorAll('#linha .cartao.pendente')];
  if (!cartoes.length || estado.visao !== 'conversa') { b.hidden = true; return; }
  const r = $('#linha').getBoundingClientRect();
  const fora = cartoes.filter((c) => { const x = c.getBoundingClientRect(); return x.bottom < r.top + 20 || x.top > r.bottom - 20; });
  b.hidden = !fora.length;
  if (!fora.length) return;
  const perg = cartoes.filter((c) => c.dataset.tipo === 'pergunta').length;
  const perm = cartoes.length - perg;
  b.textContent = `◆ Precisa de você: ${[perm && `${perm} permiss${perm > 1 ? 'ões' : 'ão'}`, perg && `${perg} pergunta${perg > 1 ? 's' : ''}`].filter(Boolean).join(' e ')} ↧`;
  b.onclick = () => {
    const c = fora[0];
    c.scrollIntoView({ block: 'center' });
    c.querySelector('button')?.focus({ preventScroll: true });
  };
}

// ---------------------------------------------------------------- permissões e perguntas
function cartaoPermissao(ev, resp) {
  const pendente = !resp && estado.pendentes.has(ev.id);
  const c = el('div', { class: `cartao${pendente ? ' pendente' : ' resolvido'}`, 'data-tipo': 'permissao', role: pendente ? 'group' : null, 'aria-label': pendente ? 'Permissão pendente' : null },
    el('div', { class: 'selo', textContent: pendente ? '◆ Precisa de você · permissão' : 'Permissão' }),
    el('h4', { textContent: `O Claude quer: ${ev.rotulo} ${ev.resumo || ''}` }),
    ev.motivo ? el('div', { class: 'aviso', textContent: ev.motivo }) : null,
    ev.detalhe ? el('div', { class: 'det mono', textContent: ev.detalhe }) : null);
  if (pendente) {
    const motivo = el('input', { placeholder: 'Motivo (opcional, se negar)…', 'aria-label': 'Motivo para negar (opcional)' });
    const responder = (decisao) => api('POST', `/api/sessoes/${estado.atual}/responder/${encodeURIComponent(ev.id)}`, { decisao, mensagem: motivo.value })
      .catch((e) => toast(e.message));
    motivo.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); responder('negar'); } });
    c.append(el('div', { class: 'botoes' },
      el('button', { class: 'primario', textContent: '✓ Permitir', onclick: () => responder('permitir') }),
      ev.temSugestao ? el('button', { textContent: 'Sempre permitir isso', title: 'Não pergunta de novo para ações iguais', onclick: () => responder('sempre') }) : null,
      el('button', { class: 'perigo', textContent: '✕ Negar', onclick: () => responder('negar') }), motivo));
  } else {
    c.append(el('div', { class: 'estado', textContent: resp
      ? (resp.decisao === 'negar' ? `✗ negado${resp.mensagem ? `: ${resp.mensagem}` : ''}` : resp.decisao === 'sempre' ? '✓ permitido (sempre)' : '✓ permitido')
      : 'expirou (a sessão foi reiniciada)' }));
  }
  return c;
}

function cartaoPergunta(ev, resp) {
  const pendente = !resp && estado.pendentes.has(ev.id);
  const c = el('div', { class: `cartao${pendente ? ' pendente' : ' resolvido'}`, 'data-tipo': 'pergunta' },
    el('div', { class: 'selo', textContent: pendente ? '◆ Precisa de você · pergunta' : 'Pergunta' }));
  const escolhas = new Map();
  for (const q of ev.perguntas) {
    const bloco = el('div', { class: 'pergunta', role: 'group', 'aria-label': q.question }, el('div', { class: 'q', textContent: q.question }));
    if (pendente) {
      const sel = new Set();
      escolhas.set(q.question, sel);
      const outro = el('input', { placeholder: 'Outra resposta…', 'aria-label': 'Outra resposta', oninput: () => { if (outro.value) { sel.clear(); bloco.querySelectorAll('.opcao').forEach((b) => { b.classList.remove('sel'); b.setAttribute('aria-pressed', 'false'); }); } } });
      outro.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); enviar(); } });
      outro.dataset.outro = '1';
      bloco.append(el('div', { class: `opcoes${q.multiSelect ? ' multi' : ''}` }, q.options.map((o) => {
        const b = el('button', { class: 'opcao', 'aria-pressed': 'false', onclick: () => {
          if (!q.multiSelect) { sel.clear(); bloco.querySelectorAll('.opcao').forEach((x) => { x.classList.remove('sel'); x.setAttribute('aria-pressed', 'false'); }); }
          if (sel.has(o.label)) { sel.delete(o.label); b.classList.remove('sel'); b.setAttribute('aria-pressed', 'false'); } else { sel.add(o.label); b.classList.add('sel'); b.setAttribute('aria-pressed', 'true'); }
          outro.value = '';
          if (!q.multiSelect && ev.perguntas.length === 1) enviar();
        } }, el('b', { textContent: o.label }), o.description ? el('small', { textContent: o.description }) : null,
        o.preview ? el('pre', { textContent: o.preview }) : null);
        return b;
      }), outro));
      bloco._outro = outro;
    } else if (resp?.respostas) {
      bloco.append(el('div', { class: 'estado', textContent: `→ ${resp.respostas[q.question] ?? '(sem resposta)'}` }));
    }
    c.append(bloco);
  }
  function enviar() {
    const respostas = {};
    c.querySelectorAll('.pergunta').forEach((b, i) => {
      const q = ev.perguntas[i];
      const outro = b._outro?.value?.trim();
      respostas[q.question] = outro || [...escolhas.get(q.question)].join(', ');
    });
    if (Object.values(respostas).some((v) => !v)) return toast('Responda todas as perguntas.');
    api('POST', `/api/sessoes/${estado.atual}/responder/${encodeURIComponent(ev.id)}`, { respostas }).catch((e) => toast(e.message));
  }
  if (pendente) c.append(el('div', { class: 'botoes' }, el('button', { class: 'primario', textContent: 'Responder', onclick: enviar })));
  else if (!resp) c.append(el('div', { class: 'estado', textContent: 'expirou (a sessão foi reiniciada)' }));
  return c;
}

// ---------------------------------------------------------------- compositor
function ajustarAltura() { const t = $('#entrada'); t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight, window.innerHeight * 0.4)}px`; }
function adicionarArquivos(lista) {
  for (const f of lista) {
    if (f.size > 300 * 1024 * 1024) { toast(`${f.name}: grande demais (máx. 300 MB)`); continue; }
    estado.anexos.push({ arquivo: f, url: f.type.startsWith('image/') ? URL.createObjectURL(f) : null });
  }
  desenharAnexos();
}
function desenharAnexos() {
  trocar($('#anexos-pendentes'), ...estado.anexos.map((a, i) => el('div', { class: 'pend', title: a.arquivo.name },
    a.url ? el('img', { src: a.url, alt: '' }) : el('span', { class: 'ic', textContent: iconeTipo(a.arquivo.type || '') }),
    el('span', { textContent: a.arquivo.name }),
    el('button', { textContent: '×', title: 'remover', 'aria-label': `Remover ${a.arquivo.name}`, onclick: () => { estado.anexos.splice(i, 1); desenharAnexos(); $('#entrada').focus(); } }))));
}

async function enviar() {
  pedirNotificacao();
  const texto = $('#entrada').value.trim();
  if (!texto && !estado.anexos.length) return;
  const botao = $('#btn-enviar');
  if (botao.disabled) return;
  botao.disabled = true;
  try {
    let id = estado.atual;
    if (!id) {
      const pasta = $('#nova-pasta').value.trim();
      if (!pasta) { toast('Escolha o projeto.'); $('#nova-projeto .proj-botao')?.click(); return; }
      const worktree = !$('#nova-wt-l').hidden && $('#nova-wt').checked;
      if (worktree) toast('Criando a worktree…');
      const { sessao } = await api('POST', '/api/sessoes', { pasta, ia: $('#nova-ia').value, modelo: $('#nova-ia').value === 'claude' ? $('#nova-modelo').value : '', modo: $('#nova-modo').value, worktree, effort: $('#nova-ia').value === 'claude' ? $('#nova-effort').value : '' });
      localStorage.setItem('ultimaIa', $('#nova-ia').value);
      localStorage.setItem('ultimoEffort', $('#nova-effort').value);
      if (!$('#nova-wt-l').hidden) localStorage.setItem('ultimoWorktree', worktree ? '1' : '0');
      localStorage.setItem('ultimaPasta', pasta);
      localStorage.setItem('ultimoModelo', $('#nova-modelo').value);
      localStorage.setItem('ultimoModo', $('#nova-modo').value);
      estado.sessoes.set(sessao.id, sessao);
      id = sessao.id;
      await abrirSessao(id);
    }
    const ids = [];
    for (const a of estado.anexos) {
      const { anexo } = await api('POST', `/api/sessoes/${id}/anexos`, a.arquivo,
        { 'content-type': a.arquivo.type || 'application/octet-stream', 'x-nome': encodeURIComponent(a.arquivo.name) });
      ids.push(anexo.id);
    }
    await api('POST', `/api/sessoes/${id}/mensagens`, { texto, anexos: ids, voz: voz?.emConversa() || undefined });
    $('#entrada').value = ''; estado.anexos = []; desenharAnexos(); ajustarAltura();
  } catch (e) {
    toast(e.message, 4000);
  } finally {
    botao.disabled = false;
  }
}

// ---------------------------------------------------------------- markdown (seguro: escapa tudo antes)
function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function inline(s) {
  const codigos = [];
  s = s.replace(/`([^`\n]+)`/g, (_, c) => { codigos.push(c); return `\u0000${codigos.length - 1}\u0000`; });
  s = esc(s)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)"]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)"]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<i>$2</i>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codigos[i])}</code>`);
}
function md(texto) {
  const linhas = String(texto || '').replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  while (i < linhas.length) {
    const l = linhas[i];
    const cerca = l.match(/^\s*(```|~~~)(.*)$/);
    if (cerca) {
      const corpo = [];
      i++;
      while (i < linhas.length && !linhas[i].trim().startsWith(cerca[1])) corpo.push(linhas[i++]);
      i++;
      out.push(`<pre><button class="copiar" type="button">copiar</button><code>${esc(corpo.join('\n'))}</code></pre>`);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?\s*:?-{2,}/.test(linhas[i + 1] || '')) {
      const cel = (x) => x.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
      const cab = cel(l); i += 2;
      const corpo = [];
      while (i < linhas.length && /^\s*\|.*\|\s*$/.test(linhas[i])) corpo.push(cel(linhas[i++]));
      out.push(`<table><thead><tr>${cab.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${corpo.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    const h = l.match(/^(#{1,4})\s+(.*)$/);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      const ordenada = /^\s*\d/.test(l);
      const itens = [];
      while (i < linhas.length && /^\s*([-*+]|\d+[.)])\s+/.test(linhas[i])) {
        let item = linhas[i].replace(/^\s*([-*+]|\d+[.)])\s+/, '');
        i++;
        while (i < linhas.length && /^\s{2,}\S/.test(linhas[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(linhas[i])) item += ` ${linhas[i++].trim()}`;
        const caixa = item.match(/^\[( |x)\]\s+(.*)$/i);
        itens.push(caixa ? `${caixa[1] === ' ' ? '☐' : '☑'} ${inline(caixa[2])}` : inline(item));
      }
      const tag = ordenada ? 'ol' : 'ul';
      out.push(`<${tag}>${itens.map((x) => `<li>${x}</li>`).join('')}</${tag}>`);
      continue;
    }
    if (/^>\s?/.test(l)) {
      const q = [];
      while (i < linhas.length && /^>\s?/.test(linhas[i])) q.push(linhas[i++].replace(/^>\s?/, ''));
      out.push(`<blockquote>${inline(q.join(' '))}</blockquote>`);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (!l.trim()) { i++; continue; }
    const p = [];
    while (i < linhas.length && linhas[i].trim() && !/^(#{1,4}\s|\s*```|\s*~~~|\s*([-*+]|\d+[.)])\s+|>)/.test(linhas[i]) && !/^\s*\|.*\|\s*$/.test(linhas[i])) p.push(linhas[i++]);
    if (!p.length) { out.push(`<p>${inline(l)}</p>`); i++; continue; }
    out.push(`<p>${p.map(inline).join('<br>')}</p>`);
  }
  return out.join('');
}

// ---------------------------------------------------------------- eventos da página
function iniciar() {
  opcoes($('#nova-modelo'), MODELOS, localStorage.getItem('ultimoModelo') || '');
  opcoes($('#nova-effort'), EFFORTS, localStorage.getItem('ultimoEffort') || '');
  opcoes($('#nova-ia'), IAS_OPCOES, localStorage.getItem('ultimaIa') || 'claude');
  ajustarNovaIa();
  opcoes($('#nova-modo'), MODOS, localStorage.getItem('ultimoModo') || 'default');
  trocar($('#chips'), ...CHIPS.map(([rot, txt]) => el('button', { textContent: rot, onclick: () => {
    const e = $('#entrada'); e.value = txt; e.focus(); e.setSelectionRange(txt.length, txt.length); ajustarAltura();
  } })));

  $('#btn-nova').onclick = irInicio;
  $('#agentes-global').onclick = irAgentes;
  $('#filtro').oninput = (e) => { estado.filtro = e.target.value; desenharLista(); };
  $('#btn-enviar').onclick = enviar;
  atualizador = criarAtualizador({ api, toast, el, $, trocar, local: () => estado.local !== false });
  voz = criarVoz({ entrada: $('#entrada'), enviar, toast, api, botaoMic: $('#btn-mic'), botaoConversa: $('#btn-conversa-voz'), botaoLer: $('#btn-ler') });
  $('#entrada').addEventListener('input', ajustarAltura);
  $('#entrada').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); enviar(); }
  });
  $('#btn-anexar').onclick = () => $('#arquivo').click();
  $('#arquivo').onchange = (e) => { adicionarArquivos(e.target.files); e.target.value = ''; };
  document.addEventListener('paste', (e) => {
    const arquivos = [...(e.clipboardData?.files || [])];
    if (arquivos.length) { e.preventDefault(); adicionarArquivos(arquivos); }
  });
  let contador = 0;
  document.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { contador++; $('#soltar').hidden = false; } });
  document.addEventListener('dragleave', () => { if (--contador <= 0) { contador = 0; $('#soltar').hidden = true; } });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault(); contador = 0; $('#soltar').hidden = true;
    if (e.dataTransfer?.files?.length) adicionarArquivos(e.dataTransfer.files);
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if ($('#paleta').hidden) abrirPaleta(); else fecharPaleta(); return; }
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); navegarConversa(e.key === 'ArrowUp' ? -1 : 1); return; }
    if (e.key !== 'Escape') return;
    // Esc: fecha o que estiver aberto; se nada estiver, para o Claude (com o foco no compositor)
    if (!$('#modal-vigia').hidden) { fecharModalVigia(); return; }
    if (!$('#pop-ctx').hidden) { fecharPopCtx(); $('#ctx-btn').focus(); return; }
    if (!$('#modal-limites').hidden) { fecharLimites(); return; }
    if (!$('#menu').hidden) { $('#menu').hidden = true; $('#btn-menu').focus(); return; }
    if (document.body.classList.contains('lateral-aberta')) { fecharLateral(); return; }
    if (estado.atual && ['trabalhando', 'esperando'].includes(estado.sessoes.get(estado.atual)?.status)
      && [$('#entrada'), document.body].includes(document.activeElement)) {
      api('POST', `/api/sessoes/${estado.atual}/parar`).catch((x) => toast(x.message));
    }
  });
  $('#linha').addEventListener('click', (e) => {
    if (e.target.classList.contains('copiar')) {
      navigator.clipboard.writeText(e.target.nextElementSibling.textContent).then(() => toast('Copiado'));
    }
  });
  let tRolar;
  $('#linha').addEventListener('scroll', () => { clearTimeout(tRolar); tRolar = setTimeout(verPendente, 80); }, { passive: true });

  // lateral em janela estreita
  document.querySelectorAll('.btn-lateral').forEach((b) => { b.onclick = abrirLateral; });
  $('#veu').onclick = fecharLateral;

  // cabeçalho
  $('#titulo').addEventListener('change', (e) => api('PATCH', `/api/sessoes/${estado.atual}`, { titulo: e.target.value }));
  $('#titulo').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  $('#cab-effort').onchange = (e) => api('PATCH', `/api/sessoes/${estado.atual}`, { effort: e.target.value }).then(() => toast(e.target.value ? `Effort ${e.target.value} a partir da próxima resposta` : 'Effort padrão do modelo')).catch((x) => toast(x.message));
  $('#cab-conta').onchange = (e) => {
    const conta = e.target.value;
    api('PATCH', `/api/sessoes/${estado.atual}`, { conta })
      .then(() => toast(`Conta trocada: a próxima mensagem já usa ${e.target.selectedOptions[0]?.textContent.replace('👤 ', '')}`))
      .catch((x) => { toast(x.message, 5000); desenharCabecalho(); });
  };
  $('#cab-ia').onchange = (e) => {
    const ia = e.target.value;
    api('PATCH', `/api/sessoes/${estado.atual}`, { ia })
      .then(() => toast(`Agora com ${NOME_IA[ia]}: a próxima mensagem leva o resumo da conversa`))
      .catch((x) => { toast(x.message, 5000); desenharCabecalho(); });
  };
  $('#cab-modelo').onchange = (e) => api('PATCH', `/api/sessoes/${estado.atual}`, { modelo: e.target.value }).then(() => toast('Modelo trocado')).catch((x) => toast(x.message));
  $('#cab-modo').onchange = (e) => api('PATCH', `/api/sessoes/${estado.atual}`, { modo: e.target.value }).then(() => toast('Permissões trocadas')).catch((x) => toast(x.message));
  $('#btn-parar').onclick = () => api('POST', `/api/sessoes/${estado.atual}/parar`).catch((x) => toast(x.message));
  $('#btn-vigiar').onclick = abrirModalVigia;
  $('#btn-celular').onclick = abrirCelular;
  $('#btn-contas').onclick = abrirContas;
  $('#btn-projeto-novo').onclick = abrirProjetoNovo;
  $('#pn-cancelar').onclick = () => { $('#modal-projeto').hidden = true; };
  $('#modal-projeto').addEventListener('mousedown', (e) => { if (e.target === $('#modal-projeto')) $('#modal-projeto').hidden = true; });
  $('#form-projeto').onsubmit = (e) => { e.preventDefault(); criarProjetoNovo(); };
  let tNome;
  $('#pn-nome').oninput = (e) => {
    e.target.value = e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    clearTimeout(tNome);
    tNome = setTimeout(async () => {
      const nome = $('#pn-nome').value.trim();
      const r = nome ? await api('GET', `/api/projetos/novo?nome=${encodeURIComponent(nome)}`).catch(() => null) : null;
      $('#pn-problema').hidden = !r?.problema; $('#pn-problema').textContent = r?.problema || '';
    }, 250);
  };
  $('#ct-fechar').onclick = () => { $('#modal-contas').hidden = true; };
  $('#ct-atualizar').onclick = () => desenharContas();
  $('#modal-contas').addEventListener('mousedown', (e) => { if (e.target === $('#modal-contas')) $('#modal-contas').hidden = true; });
  $('#nova-ia').onchange = ajustarNovaIa;
  $('#btn-quadro').onclick = irQuadro;
  $('#btn-paleta').onclick = abrirPaleta;
  $('#btn-preview').onclick = alternarPopPreview;
  $('#pop-preview').addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', () => { $('#pop-preview').hidden = true; });
  $('#paleta-busca').addEventListener('input', aoDigitarPaleta);
  $('#paleta-busca').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); paleta.sel = Math.min(paleta.sel + 1, paleta.itens.length - 1); montarPaleta(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); paleta.sel = Math.max(paleta.sel - 1, 0); montarPaleta(); }
    if (e.key === 'Enter') { e.preventDefault(); executarPaleta(paleta.sel); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fecharPaleta(); }
  });
  $('#paleta').addEventListener('mousedown', (e) => { if (e.target.id === 'paleta') fecharPaleta(); });
  $('#qd-nova').onclick = abrirNovaTarefa;
  $('#qd-importar').onclick = abrirIssues;
  $('#form-tarefa').onsubmit = (e) => { e.preventDefault(); criarTarefa(false); };
  $('#tf-criar-iniciar').onclick = () => criarTarefa(true);
  $('#tf-cancelar').onclick = () => { $('#modal-tarefa').hidden = true; };
  $('#is-buscar').onclick = buscarIssues;
  $('#is-importar').onclick = importarIssues;
  $('#is-cancelar').onclick = () => { $('#modal-issues').hidden = true; };
  for (const m of ['#modal-tarefa', '#modal-issues']) $(m).addEventListener('mousedown', (e) => { if (e.target === $(m)) $(m).hidden = true; });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') for (const m of ['#modal-tarefa', '#modal-issues']) if (!$(m).hidden) $(m).hidden = true;
    if (e.altKey && e.key.toLowerCase() === 'q') { e.preventDefault(); irQuadro(); }
  });
  $('#btn-mudancas').onclick = abrirGaveta;
  $('#btn-automerge').onclick = autoMerge;
  $('#gd-fechar').onclick = fecharGaveta;
  $('#gd-atualizar').onclick = () => atualizarDiff();
  $('#gd-enviar').onclick = enviarComentarios;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#gaveta-diff').hidden && !e.defaultPrevented) fecharGaveta(); });
  $('#cel-ativo').onchange = alternarRede;
  $('#cel-novo').onclick = gerarQr;
  $('#cel-ip').onchange = gerarQr;
  $('#cel-fechar').onclick = fecharCelular;
  $('#modal-celular').addEventListener('mousedown', (e) => { if (e.target.id === 'modal-celular') fecharCelular(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal-celular').hidden) fecharCelular(); });
  $('#vg-tipo').onclick = (e) => { const b = e.target.closest('[data-tipo]'); if (b) escolherTipoVigia(b.dataset.tipo); };
  $('#vg-quando').onchange = atualizarCampoTexto;
  $('#vg-cancelar').onclick = fecharModalVigia;
  $('#form-vigia').onsubmit = criarVigiaDoModal;
  $('#modal-vigia').addEventListener('mousedown', (e) => { if (e.target.id === 'modal-vigia') fecharModalVigia(); });
  $('#btn-menu').onclick = (e) => {
    e.stopPropagation();
    const abrir = $('#menu').hidden;
    fecharPopovers();
    $('#menu').hidden = !abrir;
    $('#btn-menu').setAttribute('aria-expanded', String(abrir));
    if (abrir) $('#menu button').focus();
  };
  $('#menu').addEventListener('keydown', (e) => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const bs = [...$('#menu').querySelectorAll('button')]; const i = bs.indexOf(document.activeElement);
    bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length].focus();
  });

  // medidor de contexto: passar o mouse abre; clicar fixa
  let tCtx;
  $('#ctx').addEventListener('mouseenter', () => { clearTimeout(tCtx); if (!estado.popCtx) tCtx = setTimeout(() => abrirPopCtx(false), 180); });
  $('#ctx').addEventListener('mouseleave', () => { clearTimeout(tCtx); if (estado.popCtx === 'hover') tCtx = setTimeout(fecharPopCtx, 220); });
  $('#ctx-btn').onclick = (e) => {
    e.stopPropagation();
    clearTimeout(tCtx);
    if (estado.popCtx === 'fixo') { fecharPopCtx(); return; }
    abrirPopCtx(true);
    const c = estado.sessoes.get(estado.atual)?.contexto;
    if (!c?.t || Date.now() - c.t > 60000) atualizarCtx();
  };
  $('#pop-ctx').addEventListener('click', (e) => { e.stopPropagation(); if (estado.popCtx) estado.popCtx = 'fixo'; });
  // uso da assinatura
  $('#uso-resumo').onclick = (e) => { e.stopPropagation(); abrirLimites(); };
  $('#uso-outras').onclick = (e) => { e.stopPropagation(); abrirLimites(); };
  $('#lim-fechar').onclick = fecharLimites;
  $('#lim-atualizar').onclick = () => carregarLimites(true);
  $('#modal-limites').addEventListener('mousedown', (e) => { if (e.target === $('#modal-limites')) fecharLimites(); });

  document.addEventListener('click', () => {
    $('#menu').hidden = true; $('#btn-menu').setAttribute('aria-expanded', 'false');
    if (estado.popCtx === 'fixo') fecharPopCtx();
  });
  $('#menu').onclick = async (e) => {
    e.stopPropagation();
    const acao = e.target.dataset.acao;
    const s = estado.sessoes.get(estado.atual);
    if (!acao || !s) return;
    if (acao !== 'apagar') $('#menu').hidden = true;
    try {
      if (acao === 'arquivar') await api('PATCH', `/api/sessoes/${s.id}`, { arquivada: !s.arquivada });
      if (acao === 'remover-worktree') { await abrirGaveta(); toast('Confira as mudanças e use "Remover worktree" no rodapé.'); }
      if (acao === 'vscode') abrirVscode({ sessao: s.id });
      if (acao === 'copiar-pasta') navigator.clipboard.writeText(s.pasta).then(() => toast('Caminho copiado'));
      if (acao === 'apagar' && confirmarApagar(s)) { await api('DELETE', `/api/sessoes/${s.id}`); estado.sessoes.delete(s.id); irInicio(); }
    } catch (x) { toast(x.message); }
  };

  // fechar a janela não para nada, mas avisa se há agentes rodando (único diálogo do navegador permitido)
  window.addEventListener('beforeunload', (e) => {
    if (!totalAtivos() || atualizador?.recarregando) return;
    e.preventDefault();
    e.returnValue = '';
  });

  setInterval(() => { desenharLista(); desenharUso(); if (estado.visao === 'agentes') desenharTodosAgentes(); }, 30000);
  setInterval(tiquetaque, 1000);
  conectar();
  const hash = location.hash.slice(1);
  carregarEstado().then(() => {
    if (hash === 'agentes') irAgentes();
    else if (hash === 'quadro') irQuadro();
    else if (hash && estado.sessoes.has(hash)) abrirSessao(hash);
    else irInicio();
  });
}
function confirmarApagar(s) {
  // confirmação em duas etapas sem diálogo do navegador
  const b = $('#menu [data-acao=apagar]');
  if (b.dataset.armado === s.id) { delete b.dataset.armado; b.textContent = 'Apagar conversa'; return true; }
  b.dataset.armado = s.id; b.textContent = 'Clique de novo para apagar';
  setTimeout(() => { delete b.dataset.armado; b.textContent = 'Apagar conversa'; }, 4000);
  $('#menu').hidden = false;
  return false;
}

iniciar();

// ---- tema (neon / clássico) ------------------------------------------------
$('#btn-tema')?.addEventListener('click', () => {
  const novo = document.documentElement.dataset.tema === 'neon' ? 'classico' : 'neon';
  document.documentElement.dataset.tema = novo;
  localStorage.setItem('devarea-tema', novo);
  toast(novo === 'neon' ? 'Tema neon ligado' : 'Tema clássico');
});

// ---- seletor de projeto: repos do GitHub (gh) + o que já está no computador -------------------
const proj = { lista: null, carregando: null, gh: null };
const mesmaPasta = (a, b) => String(a || '').replace(/[\\/]+$/, '').toLowerCase() === String(b || '').replace(/[\\/]+$/, '').toLowerCase();
async function carregarProjetos(forcar) {
  if (proj.lista && !forcar) return proj.lista;
  if (!proj.carregando || forcar) {
    proj.carregando = api('GET', `/api/projetos${forcar ? '?forcar=1' : ''}`).then((r) => { proj.lista = r.projetos; proj.gh = r.gh; return r.projetos; })
      .finally(() => { proj.carregando = null; });
  }
  return proj.carregando;
}
function nomeDoProjeto(pasta) {
  const p = (proj.lista || []).find((x) => x.pasta && mesmaPasta(x.pasta, pasta));
  return p ? (p.repo || p.nome) : nomePasta(pasta);
}
function montarSeletorQuadro() {
  const box = $('#qd-projeto');
  if (!box || box.dataset.montado) return;
  box.dataset.montado = '1';
  trocar(box, seletorProjeto({ valor: localStorage.getItem('projetoQuadro') || '', todos: true, aoEscolher: (p) => {
    if (p.pasta) localStorage.setItem('projetoQuadro', p.pasta); else localStorage.removeItem('projetoQuadro');
    desenharQuadro();
  } }));
}
function seletorProjeto({ valor = '', todos = false, aoEscolher }) {
  const raiz = el('div', { class: 'proj-sel' });
  const botao = el('button', { type: 'button', class: 'proj-botao', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' });
  const rotulo = () => trocar(botao, el('span', { class: 'proj-ic', 'aria-hidden': 'true', textContent: valor ? '◆' : '▦' }),
    el('span', { class: 'proj-nome', textContent: valor ? nomeDoProjeto(valor) : todos ? 'Todos os projetos' : 'Escolher projeto…' }),
    el('span', { class: 'proj-seta', 'aria-hidden': 'true', textContent: '▾' }));
  rotulo();
  if (valor && !proj.lista) carregarProjetos().then(rotulo).catch(() => {});
  let pop = null;
  const fora = (e) => { if (!raiz.contains(e.target)) fechar(); };
  const fechar = () => { pop?.remove(); pop = null; botao.setAttribute('aria-expanded', 'false'); document.removeEventListener('mousedown', fora); };
  const escolher = async (p) => {
    if (p.todos) { valor = ''; fechar(); rotulo(); return aoEscolher({ pasta: '' }); }
    if (!p.pasta) {
      trocar(pop.querySelector('.proj-lista'), el('p', { class: 'sub proj-msg', textContent: `Clonando ${p.repo} com o gh…` }));
      try {
        const r = await api('POST', '/api/projetos/clonar', { repo: p.repo });
        p = { ...p, pasta: r.pasta, local: true };
        toast(r.clonado ? `Clonado em ${r.pasta}` : `Já estava em ${r.pasta}`);
        carregarProjetos(true).then(rotulo).catch(() => {});
      } catch (x) { toast(x.message, 6000); fechar(); return; }
    }
    valor = p.pasta; fechar(); rotulo(); aoEscolher(p);
  };
  botao.onclick = async () => {
    if (pop) return fechar();
    botao.setAttribute('aria-expanded', 'true');
    const busca = el('input', { type: 'search', class: 'proj-busca', placeholder: 'Buscar repo ou colar caminho…', 'aria-label': 'Buscar projeto', autocomplete: 'off' });
    const lista = el('div', { class: 'proj-lista', role: 'listbox' }, el('p', { class: 'sub proj-msg', textContent: 'Carregando repos do GitHub…' }));
    let itens = []; let sel = 0;
    const marcar = () => lista.querySelectorAll('.proj-item').forEach((b, i) => { b.classList.toggle('sel', i === sel); b.setAttribute('aria-selected', String(i === sel)); });
    const desenhar = () => {
      const bruto = busca.value.trim();
      const q = bruto.toLowerCase();
      itens = (proj.lista || []).filter((p) => !q || `${p.repo || ''} ${p.nome} ${p.pasta || ''} ${p.descricao || ''}`.toLowerCase().includes(q)).slice(0, 60);
      if (/^([a-z]:[\\/]|[\\/]|~)/i.test(bruto)) itens.unshift({ nome: bruto, pasta: bruto, local: true, caminho: true });
      if (todos && !q) itens.unshift({ todos: true, local: true });
      sel = Math.min(sel, Math.max(0, itens.length - 1));
      const aviso = proj.gh && !proj.gh.ok ? el('p', { class: 'sub proj-msg', textContent: `${proj.gh.erro} · mostrando só o que está no computador` }) : null;
      if (!itens.length) return trocar(lista, aviso || el('p', { class: 'sub proj-msg', textContent: 'Nada encontrado.' }));
      trocar(lista, aviso, ...itens.map((p, i) => el('button', { type: 'button', role: 'option', class: `proj-item${i === sel ? ' sel' : ''}${p.local ? ' local' : ' nuvem'}`,
        'aria-selected': String(i === sel), onmouseenter: () => { sel = i; marcar(); }, onclick: () => escolher(p) },
      el('span', { class: 'proj-ic', 'aria-hidden': 'true', textContent: p.todos ? '▦' : p.caminho ? '📁' : p.local ? '●' : '☁' }),
      el('span', { class: 'proj-txt' },
        el('b', { textContent: p.todos ? 'Todos os projetos' : p.caminho ? `Usar a pasta ${p.pasta}` : (p.repo || p.nome) }),
        el('small', { textContent: p.todos ? 'sem filtro' : p.caminho ? '' : [p.pasta || 'no GitHub · clona ao escolher', p.descricao].filter(Boolean).join(' · ') })),
      p.privado ? el('span', { class: 'proj-tag', textContent: 'privado' }) : null)));
    };
    const rodape = el('div', { class: 'proj-rodape' }, el('span', { class: 'sub', textContent: '● no computador · ☁ só no GitHub' }),
      el('button', { type: 'button', class: 'fantasma pequeno', textContent: '↻ Atualizar', onclick: async () => { await carregarProjetos(true).catch(() => {}); if (pop) desenhar(); } }));
    pop = el('div', { class: 'proj-pop popover' }, busca, lista, rodape);
    raiz.append(pop);
    document.addEventListener('mousedown', fora);
    busca.focus();
    busca.oninput = () => { sel = 0; desenhar(); };
    busca.onkeydown = (e) => {
      const mover = (d) => { e.preventDefault(); sel = Math.max(0, Math.min(sel + d, itens.length - 1)); marcar(); lista.querySelectorAll('.proj-item')[sel]?.scrollIntoView({ block: 'nearest' }); };
      if (e.key === 'ArrowDown') mover(1);
      else if (e.key === 'ArrowUp') mover(-1);
      else if (e.key === 'Enter') { e.preventDefault(); if (itens[sel]) escolher(itens[sel]); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(); botao.focus(); }
    };
    if (proj.lista) desenhar();
    try { await carregarProjetos(); if (pop) desenhar(); } catch (x) { trocar(lista, el('p', { class: 'sub proj-msg', textContent: x.message })); }
  };
  raiz.append(botao);
  return raiz;
}

// ---- outras IAs: contas e criação de conversa -------------------------------------------------
function ajustarNovaIa() {
  const claude = ($('#nova-ia').value || 'claude') === 'claude';
  $('#nova-modelo-l').hidden = !claude; $('#nova-effort-l').hidden = !claude;
}
async function abrirContas() { $('#modal-contas').hidden = false; await desenharContas(); }
async function desenharContas() {
  trocar($('#ct-lista'), el('p', { class: 'sub', textContent: 'Verificando os CLIs…' }));
  try {
    const { contas, extras } = await api('GET', '/api/contas?forcar=1');
    trocar($('#ct-lista'), ...['claude', 'codex', 'gemini'].filter((id) => contas[id]).map((id) => {
      const c = contas[id];
      const st = !c.instalado ? ['parada', 'não instalado'] : c.logado ? ['pronta', `conectado${c.como ? ` · ${c.como}` : ''}`] : ['esperando', 'instalado, falta login'];
      const acoes = [];
      if (id !== 'claude' && !c.instalado) acoes.push(el('button', { class: 'pequeno', textContent: 'Instalar', onclick: async (e) => {
        e.target.disabled = true; e.target.textContent = 'Instalando (npm)…';
        try { await api('POST', `/api/contas/${id}/instalar`); toast(`${c.nome} instalado`); } catch (x) { toast(x.message, 6000); }
        desenharContas();
      } }));
      if (c.ajustarAuth) acoes.push(el('button', { class: 'primario pequeno', textContent: 'Usar a chave', onclick: async () => {
        try { await api('POST', '/api/contas/gemini/usar-chave'); toast('Gemini configurado para usar a chave de API'); } catch (x) { toast(x.message, 6000); }
        desenharContas();
      } }));
      if (id !== 'claude' && c.instalado && !c.ajustarAuth) acoes.push(el('button', { class: c.logado ? 'pequeno' : 'primario pequeno', textContent: c.logado ? 'Trocar conta' : 'Fazer login', onclick: async () => {
        try { await api('POST', `/api/contas/${id}/login`); toast('Abri um terminal com o login. Depois clique em Atualizar.', 6000); } catch (x) { toast(x.message, 5000); }
      } }));
      return el('div', { class: 'ct-item' },
        el('span', { class: `ponto ${st[0]}`, 'aria-hidden': 'true' }),
        el('div', { class: 'ct-txt' }, el('b', { textContent: c.nome }), el('small', { textContent: `${st[1]}${c.versao ? ` · v${c.versao}` : ''}` }), c.aviso ? el('small', { class: 'ct-aviso', textContent: c.aviso }) : null),
        el('div', { class: 'ct-acoes' }, ...acoes));
    }));
    $('#ct-lista').append(...['claude', 'codex'].map((ia) => blocoContasExtras(ia, (extras || {})[ia] || [])));
  } catch (x) { trocar($('#ct-lista'), el('p', { class: 'sub', textContent: x.message })); }
}
// Várias contas (assinaturas) por IA: cada uma com login próprio; plugins, skills e histórico compartilhados
function blocoContasExtras(ia, lista) {
  const nome = { claude: 'Claude', codex: 'Codex' }[ia];
  const entrada = el('input', { placeholder: 'Nome (ex.: Trabalho)', 'aria-label': `Nome da nova conta do ${nome}`, maxLength: 40 });
  const adicionar = async () => {
    try { await api('POST', `/api/contas/${ia}/extra`, { nome: entrada.value }); toast('Conta criada. Abri um terminal com o login dela; depois clique em Atualizar.', 7000); desenharContas(); }
    catch (x) { toast(x.message, 6000); }
  };
  entrada.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); adicionar(); } };
  return el('div', { class: 'ct-extras' },
    el('h4', { textContent: `Contas do ${nome}` }),
    ...lista.map((c) => el('div', { class: 'ct-conta' },
      el('span', { class: `ponto ${c.logado ? 'pronta' : 'esperando'}`, 'aria-hidden': 'true' }),
      el('div', { class: 'ct-txt' }, el('b', { textContent: `${c.nome}${c.padrao ? ' · padrão' : ''}` }),
        el('small', { textContent: c.logado ? [c.email, c.plano || c.como].filter(Boolean).join(' · ') || 'logada' : 'falta login' })),
      el('div', { class: 'ct-acoes' },
        el('button', { class: c.logado ? 'pequeno' : 'primario pequeno', textContent: c.logado ? 'Relogar' : 'Fazer login', onclick: async () => {
          try { await api('POST', `/api/contas/${ia}/extra/${c.id || '0'}/login`); toast('Abri um terminal com o login. Depois clique em Atualizar.', 6000); } catch (x) { toast(x.message, 5000); }
        } }),
        c.padrao ? null : el('button', { class: 'pequeno', textContent: 'Usar como padrão', title: 'Conversas novas (e as que não escolheram conta) usam esta', onclick: async () => {
          try { await api('POST', `/api/contas/${ia}/extra/${c.id || '0'}/padrao`); desenharContas(); } catch (x) { toast(x.message, 5000); }
        } }),
        c.principal ? null : botaoConfirmar('Remover', `Remover a conta ${c.nome}? (só tira o login dela daqui; não mexe na assinatura)`, async () => {
          await api('DELETE', `/api/contas/${ia}/extra/${c.id}`); desenharContas();
        })))),
    el('div', { class: 'ct-nova' }, entrada, el('button', { class: 'pequeno', textContent: '+ Adicionar conta', onclick: adicionar })));
}

// ---- abrir a pasta no VS Code
async function abrirVscode(corpo) {
  try { await api('POST', '/api/vscode', corpo); toast('Abrindo no VS Code…'); } catch (x) { toast(x.message, 6000); }
}

// ---- projeto novo (como o antigo project create): pasta + git + memória + repo no GitHub, depois kickoff
async function abrirProjetoNovo() {
  $('#modal-projeto').hidden = false;
  $('#pn-nome').value = ''; $('#pn-desc').value = ''; $('#pn-problema').hidden = true; $('#pn-progresso').hidden = true;
  $('#pn-criar').disabled = false;
  const r = await api('GET', '/api/projetos/novo').catch(() => null);
  $('#pn-wf').textContent = r?.workfolder || '~/workfolder';
  $('#pn-nome').focus();
}
async function criarProjetoNovo() {
  const nome = $('#pn-nome').value.trim();
  const descricao = $('#pn-desc').value.trim();
  const kickoff = $('#pn-kickoff').checked;
  $('#pn-criar').disabled = true;
  $('#pn-progresso').hidden = false; $('#pn-progresso').textContent = 'Criando…';
  try {
    const r = await api('POST', '/api/projetos/novo', { nome, descricao, visibilidade: $('#pn-vis').value });
    $('#modal-projeto').hidden = true;
    for (const av of r.avisos || []) toast(av, 7000);
    toast(r.repo ? `Projeto ${r.nome} criado: ${r.repo}` : `Projeto ${r.nome} criado em ${r.pasta}`, 6000);
    definirPastaNova(r.pasta);
    localStorage.setItem('ultimaPasta', r.pasta);
    if (typeof carregarProjetos === 'function') carregarProjetos(true).catch(() => {});
    if (kickoff) {
      $('#entrada').value = `Projeto novo "${r.nome}"${descricao ? ` (${descricao})` : ''}${r.repo ? `, repo ${r.repo}` : ''}. Use a skill dev-area:kickoff para preencher a memória do projeto ${r.nome} comigo.`;
      enviar();
    } else $('#entrada').focus();
  } catch (x) {
    $('#pn-progresso').textContent = x.message;
    $('#pn-criar').disabled = false;
  }
}
