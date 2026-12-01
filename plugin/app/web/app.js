// Tela do dev-area: lista de conversas + chat com o Claude Code.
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

const MODELOS = [['', 'Modelo padrão'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
const MODOS = [['default', 'Pede permissão'], ['acceptEdits', 'Aceita edições'], ['plan', 'Só planeja'], ['bypassPermissions', 'Liberado (sem perguntar)']];
const STATUS = { nova: 'nova', trabalhando: 'trabalhando', esperando: 'precisa de você', pronta: 'pronta', parada: 'parada', erro: 'erro' };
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
const QUANDO = {
  aprovado: 'for aprovado', 'ci-verde': 'o CI passar', 'ci-falhou': 'o CI falhar', 'ci-terminou': 'o CI terminar (qualquer resultado)',
  comentario: 'tiver comentário/review novo', mergeado: 'for mergeado', fechado: 'for fechado ou mergeado', mudou: 'qualquer coisa mudar',
  terminou: 'terminar (qualquer resultado)', sucesso: 'der certo', falhou: 'falhar', falha: 'falhar', contem: 'a saída mostrar o texto',
  condicao: 'a condição acontecer',
};

const estado = {
  sessoes: new Map(), terminal: [], atual: null, termAtual: null,
  eventos: [], pendentes: new Set(), delta: '', anexos: [], filtro: '',
  versao: '', notifPedida: false, vigias: new Map(), tiposVigia: {},
};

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

// ---------------------------------------------------------------- tempo real
function conectar() {
  const es = new EventSource('/api/eventos');
  es.onopen = () => { $('#conexao').className = 'ponto on'; $('#conexao').title = 'conectado'; carregarEstado(); };
  es.onerror = () => { $('#conexao').className = 'ponto off'; $('#conexao').title = 'sem conexão com o servidor da tela'; };
  es.onmessage = (m) => {
    const { sid, ev } = JSON.parse(m.data);
    if (ev.k === 'meta') { atualizarMeta(ev.meta); return; }
    if (ev.k === 'apagada') { estado.sessoes.delete(sid); if (estado.atual === sid) irInicio(); desenharLista(); return; }
    if (ev.k === 'vigia') { aoMudarVigia(ev); return; }
    if (sid !== estado.atual) return;
    if (ev.k === 'delta') { estado.delta = ev.texto; desenharDelta(); return; }
    if (ev.k === 'texto' || ev.k === 'fim') estado.delta = '';
    if (ev.k === 'permissao' || ev.k === 'pergunta') estado.pendentes.add(ev.id);
    if (ev.k === 'resposta') estado.pendentes.delete(ev.id);
    estado.eventos.push(ev);
    desenharLinha();
  };
  setInterval(carregarTerminal, 5000);
}
async function carregarEstado() {
  const j = await api('GET', '/api/estado');
  estado.versao = j.versao; $('#versao').textContent = `tela ${j.versao}`;
  estado.sessoes = new Map(j.sessoes.map((s) => [s.id, s]));
  estado.terminal = j.terminal;
  estado.vigias = new Map((j.vigias || []).map((v) => [v.id, v]));
  estado.tiposVigia = j.tiposVigia || {};
  desenharLista(); desenharRecentes();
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

function atualizarMeta(meta) {
  const antes = estado.sessoes.get(meta.id);
  estado.sessoes.set(meta.id, meta);
  if (antes && antes.status !== meta.status) avisarMudanca(meta);
  desenharLista();
  if (meta.id === estado.atual) {
    desenharCabecalho();
    if (antes && antes.status !== meta.status) desenharLinha({ rolar: false });
  }
  atualizarTitulo();
}
function atualizarTitulo() {
  const n = [...estado.sessoes.values()].filter((s) => s.status === 'esperando').length;
  document.title = n ? `(${n}) dev-area` : 'dev-area';
}
function avisarMudanca(meta) {
  if (!['esperando', 'pronta', 'erro'].includes(meta.status)) return;
  if (!document.hidden && meta.id === estado.atual) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const n = new Notification(meta.titulo || 'dev-area', {
    body: meta.status === 'esperando' ? 'Precisa de você (permissão ou pergunta)' : meta.status === 'erro' ? 'Parou com erro' : 'Terminou',
    tag: meta.id,
  });
  n.onclick = () => { window.focus(); abrirSessao(meta.id); n.close(); };
}
function pedirNotificacao() {
  if (estado.notifPedida || !('Notification' in window) || Notification.permission !== 'default') return;
  estado.notifPedida = true;
  Notification.requestPermission();
}

// ---------------------------------------------------------------- lista lateral
function quando(t) {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'agora';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  const d = new Date(t); return `${d.getDate()}/${d.getMonth() + 1}`;
}
const nomePasta = (p) => (p || '').split(/[\\/]/).filter(Boolean).pop() || p;

function desenharLista() {
  const f = estado.filtro.toLowerCase();
  const todas = [...estado.sessoes.values()].filter((s) => !f || `${s.titulo} ${s.pasta}`.toLowerCase().includes(f));
  const precisa = todas.filter((s) => !s.arquivada && s.status === 'esperando');
  const ativas = todas.filter((s) => !s.arquivada && s.status !== 'esperando');
  const arquivadas = todas.filter((s) => s.arquivada);
  const term = estado.terminal.filter((s) => !f || `${s.pedido} ${s.pasta}`.toLowerCase().includes(f));
  const item = (s) => el('div', { class: `item${s.id === estado.atual ? ' ativo' : ''}`, onclick: () => abrirSessao(s.id), title: s.pasta },
    el('span', { class: `ponto ${s.status}` }), el('span', { class: 't', textContent: s.titulo || 'Nova conversa' }),
    el('span', { class: 'q', textContent: quando(s.atualizada) }),
    el('span', { class: 's', textContent: `${nomePasta(s.pasta)} · ${STATUS[s.status] || s.status}` }));
  const lista = $('#lista');
  lista.replaceChildren();
  if (precisa.length) lista.append(el('div', { class: 'grupo-titulo', textContent: 'Precisa de você' }), ...precisa.map(item));
  const vigias = [...estado.vigias.values()]
    .filter((v) => ['ativo', 'pausado', 'erro'].includes(v.estado) || Date.now() - (v.disparos?.slice(-1)[0]?.t || 0) < 6 * 3600 * 1000)
    .filter((v) => !f || `${v.titulo} ${v.entao}`.toLowerCase().includes(f))
    .sort((a, b) => (a.estado === 'ativo' ? 0 : 1) - (b.estado === 'ativo' ? 0 : 1) || b.criado - a.criado);
  if (vigias.length) {
    lista.append(el('div', { class: 'grupo-titulo', textContent: `Vigiando (${vigias.filter((v) => v.estado === 'ativo').length})` }));
    for (const v of vigias) lista.append(itemVigia(v));
  }
  lista.append(el('div', { class: 'grupo-titulo', textContent: 'Conversas' }));
  lista.append(...(ativas.length ? ativas.map(item) : [el('div', { class: 'vazio-lista', textContent: 'Nenhuma ainda. Comece uma nova.' })]));
  if (term.length) {
    lista.append(el('div', { class: 'grupo-titulo', textContent: 'No terminal' }));
    for (const s of term) {
      lista.append(el('div', { class: `item${s.sid === estado.termAtual ? ' ativo' : ''}`, onclick: () => abrirTerminal(s), title: s.pasta },
        el('span', { class: `ponto ${s.status}` }), el('span', { class: 't', textContent: s.pedido || nomePasta(s.pasta) }),
        el('span', { class: 'q', textContent: quando(s.t) }),
        el('span', { class: 's', textContent: `${nomePasta(s.pasta)} · ${STATUS[s.status]}${s.agentes ? ` · ${s.agentes} agente(s)` : ''}` })));
    }
  }
  if (arquivadas.length) {
    const det = el('details', {}, el('summary', { class: 'grupo-titulo', textContent: `Arquivadas (${arquivadas.length})` }), ...arquivadas.map(item));
    lista.append(det);
  }
}

// ---------------------------------------------------------------- vigias
const ICONE_VIGIA = { ativo: '👁', pausado: '⏸', erro: '⚠', disparou: '🔔', expirou: '⌛' };
function itemVigia(v) {
  const acao = (rota, metodo = 'POST') => (e) => {
    e.stopPropagation();
    api(metodo, `/api/vigias/${v.id}${rota}`).then(() => carregarTerminal()).catch((x) => toast(x.message));
  };
  const proxima = v.estado === 'ativo' ? `checa ${quandoFuturo(v.proxima)}` : v.estado;
  return el('div', { class: `item vigia ${v.estado}`, title: `${v.situacao}${v.entao ? `\n\nEntão: ${v.entao}` : ''}`,
    onclick: () => { if (v.conversa && estado.sessoes.has(v.conversa)) abrirSessao(v.conversa); } },
  el('span', { class: 'olho', textContent: ICONE_VIGIA[v.estado] || '👁' }),
  el('span', { class: 't', textContent: v.titulo }),
  el('span', { class: 'q', textContent: v.estado === 'disparou' ? quando(v.disparos.slice(-1)[0].t) : '' }),
  el('span', { class: 'ops' },
    v.estado === 'ativo' || v.estado === 'erro' ? el('button', { textContent: '↻', title: 'Checar agora', onclick: acao('/checar') }) : null,
    v.estado === 'ativo' ? el('button', { textContent: '⏸', title: 'Pausar', onclick: acao('/pausar') }) : null,
    v.estado === 'pausado' ? el('button', { textContent: '▶', title: 'Retomar', onclick: acao('/retomar') }) : null,
    el('button', { textContent: '✕', title: v.estado === 'ativo' ? 'Cancelar' : 'Remover', onclick: acao('', 'DELETE') })),
  el('span', { class: 's', textContent: `${v.situacao}${v.estado === 'ativo' ? ` · ${proxima}` : ''}` }));
}
function quandoFuturo(t) {
  const s = Math.round((t - Date.now()) / 1000);
  if (s <= 5) return 'agora';
  if (s < 90) return `em ${s}s`;
  return `em ${Math.round(s / 60)} min`;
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
  for (const id of ['vg-pr', 'vg-branch', 'vg-run', 'vg-comando', 'vg-texto', 'vg-verificar', 'vg-condicao', 'vg-entao']) $(`#${id}`).value = '';
  $('#vg-repetir').checked = false;
  escolherTipoVigia('pr');
  $('#modal-vigia').hidden = false;
  try {
    const ctx = await api('GET', `/api/contexto?pasta=${encodeURIComponent(s.pasta)}`);
    if (ctx.pr) $('#vg-pr').value = String(ctx.pr.number);
    if (ctx.branch && ctx.branch !== 'HEAD') $('#vg-branch').value = ctx.branch;
    if (!ctx.pr && ctx.branch) escolherTipoVigia('ci');
  } catch { /* sem git/gh */ }
}
function escolherTipoVigia(tipo) {
  tipoVigia = tipo;
  document.querySelectorAll('#vg-tipo button').forEach((b) => b.classList.toggle('sel', b.dataset.tipo === tipo));
  document.querySelectorAll('.vg-campos').forEach((d) => { d.hidden = d.dataset.para !== tipo; });
  const quandos = (estado.tiposVigia[tipo]?.quando) || [];
  opcoes($('#vg-quando'), quandos.map((q) => [q, QUANDO[q] || q]), quandos[0]);
  $('#vg-quando').closest('label').hidden = tipo === 'claude';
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
        verificar: $('#vg-verificar').value.trim() || undefined, condicao: $('#vg-condicao').value.trim() || undefined },
    });
    $('#modal-vigia').hidden = true;
    toast('Vigia criado');
  } catch (x) {
    toast(x.message, 5000);
  } finally {
    botao.disabled = false;
  }
}

function desenharRecentes() {
  const pastas = [...new Set([...estado.sessoes.values()].sort((a, b) => b.atualizada - a.atualizada).map((s) => s.pasta))].slice(0, 8);
  const r = $('#recentes');
  r.replaceChildren();
  if (!pastas.length) return;
  r.append(el('h3', { textContent: 'Projetos recentes' }),
    el('div', { class: 'pastas-rec' }, pastas.map((p) => el('button', { textContent: nomePasta(p), title: p, onclick: () => { $('#nova-pasta').value = p; $('#entrada').focus(); } }))));
}

// ---------------------------------------------------------------- navegação
function mostrar(id) {
  for (const v of document.querySelectorAll('.visao')) v.hidden = v.id !== id;
  const lugar = id === 'conversa' ? '#compositor-conversa-lugar' : '#compositor-inicio-lugar';
  if (id !== 'terminal') $(lugar).append($('#compositor'));
}
function irInicio() {
  estado.atual = null; estado.termAtual = null;
  mostrar('inicio'); desenharLista(); desenharRecentes();
  if (!$('#nova-pasta').value) $('#nova-pasta').value = localStorage.getItem('ultimaPasta') || '';
  $('#entrada').focus();
  history.replaceState(null, '', '/');
}
async function abrirSessao(id, { manterRolagem = false } = {}) {
  estado.atual = id; estado.termAtual = null; estado.delta = '';
  mostrar('conversa'); desenharLista();
  const j = await api('GET', `/api/sessoes/${id}`);
  estado.sessoes.set(id, j.sessao);
  estado.eventos = j.eventos;
  estado.pendentes = new Set(j.pendentes);
  desenharCabecalho();
  desenharLinha({ rolar: !manterRolagem });
  history.replaceState(null, '', `#${id}`);
  $('#entrada').focus();
}
function abrirTerminal(s) {
  estado.atual = null; estado.termAtual = s.sid;
  mostrar('terminal'); desenharLista();
  $('#term-titulo').textContent = nomePasta(s.pasta);
  $('#term-sub').textContent = `${s.pasta} · ${STATUS[s.status]}${s.padrao ? ` · padrão ${s.padrao}` : ''} · ${quando(s.t)}`;
  $('#term-pedido').textContent = s.pedido || '(sem pedido registrado)';
  $('#btn-continuar').onclick = async () => {
    const { sessao } = await api('POST', '/api/sessoes', { pasta: s.pasta, retomar: s.sid, titulo: s.pedido?.slice(0, 70) });
    estado.sessoes.set(sessao.id, sessao);
    abrirSessao(sessao.id);
    toast('Sessão trazida para a tela. Mande uma mensagem para continuar.');
  };
}

// ---------------------------------------------------------------- cabeçalho
function opcoes(sel, lista, valor) {
  sel.replaceChildren(...lista.map(([v, t]) => el('option', { value: v, textContent: t })));
  sel.value = valor ?? lista[0][0];
}
function desenharCabecalho() {
  const s = estado.sessoes.get(estado.atual);
  if (!s) return;
  if (document.activeElement !== $('#titulo')) $('#titulo').value = s.titulo || 'Nova conversa';
  $('#cab-pasta').textContent = s.pasta;
  $('#cab-status').innerHTML = '';
  $('#cab-status').append(el('span', { class: `ponto ${s.status}` }), ` ${STATUS[s.status] || s.status}`);
  $('#cab-custo').textContent = s.custo ? `US$ ${s.custo.toFixed(2)}` : '';
  opcoes($('#cab-modelo'), MODELOS, s.modelo || '');
  opcoes($('#cab-modo'), MODOS, s.modo || 'default');
  $('#btn-parar').hidden = !['trabalhando', 'esperando'].includes(s.status);
  const nv = [...estado.vigias.values()].filter((v) => v.conversa === s.id && v.estado === 'ativo').length;
  $('#n-vigias').textContent = nv ? String(nv) : '';
  $('#menu [data-acao=arquivar]').textContent = s.arquivada ? 'Desarquivar' : 'Arquivar';
}

// ---------------------------------------------------------------- linha do tempo
function desenharLinha({ rolar = true } = {}) {
  const linha = $('#linha');
  const perto = linha.scrollHeight - linha.scrollTop - linha.clientHeight < 160;
  const respostas = new Map(estado.eventos.filter((e) => e.k === 'resposta').map((e) => [e.id, e]));
  const resultados = new Map(estado.eventos.filter((e) => e.k === 'resultado').map((e) => [e.id, e]));
  const ativa = ['trabalhando', 'esperando'].includes(estado.sessoes.get(estado.atual)?.status);
  const frag = document.createDocumentFragment();
  let grupo = null; // atividade atual (sequência de ferramentas)
  let agentes = new Map(); // id da ferramenta Agent -> elemento .filhos
  let plano = null;

  const fecharGrupo = () => { grupo = null; };
  const novoGrupo = () => {
    const det = el('details', { class: 'atividade' }, el('summary'), el('div', { class: 'acoes' }));
    det.dataset.n = '0';
    frag.append(el('div', { class: 'bloco' }, det));
    grupo = det;
    return det;
  };

  estado.eventos.forEach((ev, i) => {
    switch (ev.k) {
      case 'vigia':
        fecharGrupo();
        frag.append(el('div', { class: 'bloco' }, el('div', { class: 'evento-vigia' },
          ev.acao === 'criado' ? '👁 Vigiando: ' : ev.acao === 'cancelado' ? '✕ Vigia cancelado: ' : '🔔 ',
          el('b', { textContent: ev.titulo }), ev.acao === 'criado' && ev.entao ? ` → então: ${ev.entao}` : '')));
        break;
      case 'user': {
        fecharGrupo();
        if (ev.origem === 'vigia') {
          frag.append(el('div', { class: 'bloco' }, el('div', { class: 'msg-vigia', textContent: ev.texto })));
          break;
        }
        const mini = (ev.anexos || []).map((a) => (a.tipo.startsWith('image/')
          ? el('a', { href: a.url, target: '_blank' }, el('img', { src: a.url, alt: a.nome }))
          : el('a', { class: 'arquivo-chip', href: a.url, target: '_blank', textContent: `${iconeTipo(a.tipo)} ${a.nome}` })));
        frag.append(el('div', { class: 'bloco' },
          ev.texto ? el('div', { class: 'msg-user' }, el('div', { class: 'balao', textContent: ev.texto })) : null,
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
          g.querySelector('.acoes').append(el('div', { class: 'agente' },
            el('div', { class: 'ag-cab' }, iconeStatus(res, ativa), el('span', { class: 'rot', textContent: 'Agente' }), el('span', { textContent: ev.resumo })),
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
          ev.ok ? `✓ pronto em ${segundos(ev.duracao)}${ev.custo ? ` · US$ ${ev.custo.toFixed(3)}` : ''}` : `✗ ${ev.erro || 'erro'}`)));
        break;
      case 'aviso':
        frag.append(el('div', { class: 'bloco' }, el('div', { class: `aviso${ev.nivel === 'erro' ? ' erro' : ''}`, textContent: ev.texto })));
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
    g.querySelector('summary').append(
      trabalhandoAqui ? el('span', { class: 'girando', textContent: '◐' }) : el('span', { textContent: '✓' }),
      `${n} ${n === 1 ? 'ação' : 'ações'}${ag ? ` · ${ag} agente${ag > 1 ? 's' : ''}` : ''}`);
    if (trabalhandoAqui || (ag && ultima && ativa)) g.open = true;
  });

  const vivo = el('div', { class: 'bloco', id: 'vivo' });
  frag.append(vivo);
  linha.replaceChildren(frag);
  desenharDelta();
  desenharPlano(plano);
  if (rolar || perto) linha.scrollTop = linha.scrollHeight;
}

function desenharDelta() {
  const vivo = $('#vivo');
  if (!vivo) return;
  vivo.replaceChildren();
  if (estado.delta) vivo.append(el('div', { class: 'md digitando', html: md(estado.delta) }));
  else if (estado.sessoes.get(estado.atual)?.status === 'trabalhando' && !estado.eventos.some((e, i) => i === estado.eventos.length - 1 && ['ferramenta'].includes(e.k))) {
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
  box.replaceChildren(el('details', { open: aberto },
    el('summary', { textContent: `Plano · ${feitos}/${itens.length}` }),
    el('ul', {}, itens.map((t) => el('li', { class: t.status === 'completed' ? 'feito' : t.status === 'in_progress' ? 'fazendo' : '',
      textContent: `${t.status === 'completed' ? '☑' : t.status === 'in_progress' ? '▸' : '☐'} ${t.texto}` })))));
  box.hidden = false;
}

function iconeStatus(res, ativa) {
  if (!res) return el('span', { class: 'ic' }, ativa ? el('span', { class: 'girando', textContent: '◐' }) : '·');
  return el('span', { class: 'ic', textContent: res.erro ? '✗' : '✓' });
}
function linhaAcao(ev, res, ativa) {
  const d = el('div', { class: `acao${res ? (res.erro ? ' falhou' : ' ok') : ''}` },
    iconeStatus(res, ativa), el('span', { class: 'rot', textContent: ev.rotulo }), el('span', { class: 'res mono', textContent: ev.resumo || '' }));
  d.querySelector('.res').onclick = () => {
    const ja = d.querySelector('.det');
    if (ja) return ja.remove();
    const txt = [ev.detalhe, res?.resumo && `→ ${res.resumo}`].filter(Boolean).join('\n\n') || '(sem detalhes)';
    d.append(el('div', { class: 'det mono', textContent: txt }));
  };
  return d;
}
const segundos = (ms) => (!ms ? '' : ms < 60000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60000)}min ${Math.round((ms % 60000) / 1000)}s`);
const iconeTipo = (t) => (t.startsWith('video/') ? '🎬' : t === 'application/pdf' ? '📄' : t.startsWith('image/') ? '🖼' : '📎');

// ---------------------------------------------------------------- permissões e perguntas
function cartaoPermissao(ev, resp) {
  const pendente = !resp && estado.pendentes.has(ev.id);
  const c = el('div', { class: `cartao${pendente ? '' : ' resolvido'}` },
    el('h4', { textContent: `O Claude quer: ${ev.rotulo} ${ev.resumo || ''}` }),
    ev.motivo ? el('div', { class: 'aviso', textContent: ev.motivo }) : null,
    ev.detalhe ? el('div', { class: 'det mono', textContent: ev.detalhe }) : null);
  if (pendente) {
    const motivo = el('input', { placeholder: 'Motivo (opcional, se negar)…' });
    const responder = (decisao) => api('POST', `/api/sessoes/${estado.atual}/responder/${encodeURIComponent(ev.id)}`, { decisao, mensagem: motivo.value })
      .catch((e) => toast(e.message));
    c.append(el('div', { class: 'botoes' },
      el('button', { class: 'primario', textContent: 'Permitir', onclick: () => responder('permitir') }),
      ev.temSugestao ? el('button', { textContent: 'Sempre permitir isso', title: 'Não pergunta de novo para ações iguais', onclick: () => responder('sempre') }) : null,
      el('button', { class: 'perigo', textContent: 'Negar', onclick: () => responder('negar') }), motivo));
  } else {
    c.append(el('div', { class: 'estado', textContent: resp
      ? (resp.decisao === 'negar' ? `✗ negado${resp.mensagem ? `: ${resp.mensagem}` : ''}` : resp.decisao === 'sempre' ? '✓ permitido (sempre)' : '✓ permitido')
      : 'expirou (a sessão foi reiniciada)' }));
  }
  return c;
}

function cartaoPergunta(ev, resp) {
  const pendente = !resp && estado.pendentes.has(ev.id);
  const c = el('div', { class: `cartao${pendente ? '' : ' resolvido'}` });
  const escolhas = new Map(); // pergunta -> Set(labels) | texto
  for (const q of ev.perguntas) {
    const bloco = el('div', { class: 'pergunta' }, el('div', { class: 'q', textContent: q.question }));
    if (pendente) {
      const sel = new Set();
      escolhas.set(q.question, sel);
      const outro = el('input', { placeholder: 'Outra resposta…', oninput: () => { if (outro.value) { sel.clear(); bloco.querySelectorAll('.opcao').forEach((b) => b.classList.remove('sel')); } } });
      outro.dataset.outro = '1';
      bloco.append(el('div', { class: 'opcoes' }, q.options.map((o) => {
        const b = el('button', { class: 'opcao', onclick: () => {
          if (!q.multiSelect) { sel.clear(); bloco.querySelectorAll('.opcao').forEach((x) => x.classList.remove('sel')); }
          if (sel.has(o.label)) { sel.delete(o.label); b.classList.remove('sel'); } else { sel.add(o.label); b.classList.add('sel'); }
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
  $('#anexos-pendentes').replaceChildren(...estado.anexos.map((a, i) => el('div', { class: 'pend', title: a.arquivo.name },
    a.url ? el('img', { src: a.url }) : el('span', { class: 'ic', textContent: iconeTipo(a.arquivo.type || '') }),
    el('span', { textContent: a.arquivo.name }),
    el('button', { textContent: '×', title: 'remover', onclick: () => { estado.anexos.splice(i, 1); desenharAnexos(); } }))));
}

async function enviar() {
  pedirNotificacao();
  const texto = $('#entrada').value.trim();
  if (!texto && !estado.anexos.length) return;
  const botao = $('#btn-enviar');
  botao.disabled = true;
  try {
    let id = estado.atual;
    if (!id) {
      const pasta = $('#nova-pasta').value.trim();
      if (!pasta) { toast('Escolha a pasta do projeto.'); $('#nova-pasta').focus(); return; }
      const { sessao } = await api('POST', '/api/sessoes', { pasta, modelo: $('#nova-modelo').value, modo: $('#nova-modo').value });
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
    await api('POST', `/api/sessoes/${id}/mensagens`, { texto, anexos: ids });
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
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')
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
      out.push(`<pre><button class="copiar">copiar</button><code>${esc(corpo.join('\n'))}</code></pre>`);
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
  opcoes($('#nova-modo'), MODOS, localStorage.getItem('ultimoModo') || 'default');
  $('#chips').replaceChildren(...CHIPS.map(([rot, txt]) => el('button', { textContent: rot, onclick: () => {
    const e = $('#entrada'); e.value = txt; e.focus(); e.setSelectionRange(txt.length, txt.length); ajustarAltura();
  } })));

  $('#btn-nova').onclick = irInicio;
  $('#filtro').oninput = (e) => { estado.filtro = e.target.value; desenharLista(); };
  $('#btn-enviar').onclick = enviar;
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
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); irInicio(); }
    if (e.key === 'Escape' && estado.atual && ['trabalhando', 'esperando'].includes(estado.sessoes.get(estado.atual)?.status) && document.activeElement === $('#entrada')) {
      api('POST', `/api/sessoes/${estado.atual}/parar`);
    }
  });
  $('#linha').addEventListener('click', (e) => {
    if (e.target.classList.contains('copiar')) {
      navigator.clipboard.writeText(e.target.nextElementSibling.textContent).then(() => toast('Copiado'));
    }
  });

  // pastas: sugestões conforme digita
  let tPasta;
  $('#nova-pasta').addEventListener('input', (e) => {
    clearTimeout(tPasta);
    tPasta = setTimeout(async () => {
      const { pastas } = await api('GET', `/api/pastas?q=${encodeURIComponent(e.target.value)}`);
      $('#pastas').replaceChildren(...pastas.map((p) => el('option', { value: p })));
    }, 180);
  });
  $('#nova-pasta').addEventListener('focus', () => $('#nova-pasta').dispatchEvent(new Event('input')));

  // cabeçalho
  $('#titulo').addEventListener('change', (e) => api('PATCH', `/api/sessoes/${estado.atual}`, { titulo: e.target.value }));
  $('#titulo').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  $('#cab-modelo').onchange = (e) => api('PATCH', `/api/sessoes/${estado.atual}`, { modelo: e.target.value }).then(() => toast('Modelo trocado'));
  $('#cab-modo').onchange = (e) => api('PATCH', `/api/sessoes/${estado.atual}`, { modo: e.target.value }).then(() => toast('Permissões trocadas'));
  $('#btn-parar').onclick = () => api('POST', `/api/sessoes/${estado.atual}/parar`);
  $('#btn-vigiar').onclick = abrirModalVigia;
  $('#vg-tipo').onclick = (e) => { if (e.target.dataset.tipo) escolherTipoVigia(e.target.dataset.tipo); };
  $('#vg-quando').onchange = atualizarCampoTexto;
  $('#vg-cancelar').onclick = () => { $('#modal-vigia').hidden = true; };
  $('#form-vigia').onsubmit = criarVigiaDoModal;
  $('#modal-vigia').addEventListener('mousedown', (e) => { if (e.target.id === 'modal-vigia') $('#modal-vigia').hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal-vigia').hidden) $('#modal-vigia').hidden = true; });
  $('#btn-menu').onclick = (e) => { e.stopPropagation(); $('#menu').hidden = !$('#menu').hidden; };
  document.addEventListener('click', () => { $('#menu').hidden = true; });
  $('#menu').onclick = async (e) => {
    e.stopPropagation();
    const acao = e.target.dataset.acao;
    const s = estado.sessoes.get(estado.atual);
    if (!acao || !s) return;
    if (acao !== 'apagar') $('#menu').hidden = true;
    if (acao === 'arquivar') await api('PATCH', `/api/sessoes/${s.id}`, { arquivada: !s.arquivada });
    if (acao === 'copiar-pasta') navigator.clipboard.writeText(s.pasta).then(() => toast('Caminho copiado'));
    if (acao === 'apagar' && confirmarApagar(s)) { await api('DELETE', `/api/sessoes/${s.id}`); irInicio(); }
  };

  setInterval(() => desenharLista(), 30000);
  conectar();
  const hash = location.hash.slice(1);
  carregarEstado().then(() => { if (hash && estado.sessoes.has(hash)) abrirSessao(hash); else irInicio(); });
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
