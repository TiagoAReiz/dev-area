// Atualizar o dev-area pela tela: selo no rodapé quando há versão nova, popover com as ações, ação na paleta (Ctrl+K)
// e a volta automática: quando o servidor reinicia na versão nova, a página recarrega na mesma conversa (o #hash fica).
const FASES_RODANDO = ['baixando', 'preparando'];

export function criarAtualizador({ api, toast, el, $, trocar, local }) {
  let st = null;            // estado vindo do servidor (/api/estado, /api/atualizar e eventos "atualizacao")
  let ocupadas = null;      // conversas que impediram o "atualizar agora" (409)
  let pidInicial = null;
  let vigiando = null;
  const api_ = { recarregando: false };

  fetch('/api/saude').then((r) => r.json()).then((s) => { pidInicial = s.pid; }).catch(() => {});

  function recarregar() {
    api_.recarregando = true;
    location.reload(); // o hash (#<conversa>) é mantido: volta na mesma conversa
  }

  // Servidor reiniciando: mostra o aviso e espera o novo responder (outro pid) para recarregar.
  function esperarVolta(para) {
    if (vigiando) return;
    let ov = $('#atualizando');
    if (!ov) {
      ov = el('div', { id: 'atualizando', role: 'status', 'aria-live': 'polite' },
        el('div', { class: 'atz-caixa' }, el('div', { class: 'atz-giro', 'aria-hidden': 'true' }),
          el('b', { textContent: `Atualizando o dev-area${para ? ` para ${para}` : ''}…` }),
          el('span', { class: 'sub', textContent: 'Volto nesta mesma conversa em segundos.' })));
      document.body.append(ov);
    }
    const inicio = Date.now();
    vigiando = setInterval(async () => {
      try {
        const s = await (await fetch('/api/saude', { cache: 'no-store' })).json();
        if (pidInicial && s.pid !== pidInicial) { clearInterval(vigiando); recarregar(); }
      } catch { /* trocando de servidor */ }
      if (Date.now() - inicio > 90_000) {
        clearInterval(vigiando); vigiando = null;
        trocar(ov.querySelector('.atz-caixa'), el('b', { textContent: 'A tela não voltou sozinha.' }),
          el('span', { class: 'sub', textContent: 'Abra pelo atalho dev-area (ou veja ~/.dev-area/app/servidor.log).' }));
      }
    }, 500);
  }

  function desenhar() {
    const b = $('#btn-atualizar');
    if (!b || !st) return;
    const f = st.fase;
    const rotulo = FASES_RODANDO.includes(f) ? '⟳ atualizando…'
      : f === 'esperando-livre' ? '⏳ atualiza quando livre'
        : f === 'erro' ? '⚠ atualização'
          : st.temNova ? `⬆ Versão nova ${st.disponivel} · atualizar` : '';
    b.hidden = !rotulo || !local();
    b.textContent = rotulo;
    b.className = `fantasma pequeno btn-atualizar${f === 'erro' ? ' erro' : ''}`;
    b.title = st.temNova ? `Versão nova do dev-area: ${st.disponivel} (rodando ${st.atual}). Clique para atualizar.` : (st.mensagem || st.erro || '');
    if (!$('#pop-atualizar').hidden) desenharPop();
  }

  function desenharPop() {
    const pop = $('#pop-atualizar');
    const f = st?.fase || 'ocioso';
    const botao = (txt, fn, cls = 'pequeno') => el('button', { class: cls, textContent: txt, onclick: async (e) => {
      const alvo = e.currentTarget;
      alvo.disabled = true;
      try { await fn(); } catch (x) { toast(x.message, 6000); } finally { alvo.disabled = false; }
    } });
    const lista = (oc) => el('ul', { class: 'atz-ocupadas' }, ...oc.map((o) => el('li', {}, el('b', { textContent: o.titulo }), ` · ${o.motivo}`)));
    const acoes = [];
    if (f === 'ocioso' || f === 'erro') {
      if (ocupadas?.length) acoes.push(botao('Atualizar quando ficar livre', () => pedir({ quandoLivre: true }), 'primario pequeno'));
      else acoes.push(botao(st?.temNova ? `Atualizar para ${st.disponivel}` : 'Atualizar agora', () => pedir({}), 'primario pequeno'));
      acoes.push(botao('Verificar de novo', verificar, 'fantasma pequeno'));
    }
    if (f === 'esperando-livre') acoes.push(botao('Cancelar', async () => { st = (await api('DELETE', '/api/atualizar')).atualizacao; ocupadas = null; desenhar(); }, 'fantasma pequeno'));
    trocar(pop,
      el('h4', {}, 'Atualizar o dev-area', el('button', { class: 'fantasma pequeno', textContent: '✕', 'aria-label': 'Fechar', onclick: fecharPop })),
      el('div', { class: 'meta', textContent: `Rodando ${st?.atual || '?'}${st?.disponivel && st.temNova ? ` · disponível ${st.disponivel}` : st?.disponivel ? ' · é a mais nova' : ''}` }),
      st?.erro && f === 'erro' ? el('p', { class: 'atz-erro', textContent: st.erro }) : null,
      st?.mensagem && f !== 'erro' ? el('p', { textContent: st.mensagem }) : null,
      ocupadas?.length && f !== 'esperando-livre' ? el('p', { class: 'sub' }, 'Tem conversa em andamento (reiniciar agora cortaria):', lista(ocupadas)) : null,
      f === 'esperando-livre' && st.ocupadas?.length ? lista(st.ocupadas) : null,
      el('p', { class: 'sub', textContent: 'Baixa a versão nova, reinicia a tela e volta nesta conversa. Conversas, vigias e tarefas ficam como estão.' }),
      el('div', { class: 'atz-acoes' }, ...acoes));
  }
  function abrirPop() {
    if (!local()) return toast('Só dá para atualizar pelo próprio computador.');
    $('#pop-atualizar').hidden = false;
    desenharPop();
    if (!st?.verificadoEm) verificar().catch(() => {});
  }
  function fecharPop() { $('#pop-atualizar').hidden = true; ocupadas = null; }

  async function verificar() {
    st = (await api('GET', '/api/atualizar?verificar')).atualizacao;
    desenhar(); desenharPop();
  }
  async function pedir(corpo) {
    const r = await fetch('/api/atualizar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 409) { ocupadas = j.ocupadas || []; desenharPop(); return; }
    if (!r.ok) throw new Error(j.erro || `erro ${r.status}`);
    ocupadas = null;
    aoEvento(j.atualizacao);
  }

  // Evento "atualizacao" do servidor (SSE) ou resposta da API.
  function aoEvento(novo) {
    const antes = st?.fase;
    st = novo;
    if (st.fase === 'reiniciando') { fecharPop(); esperarVolta(st.para); }
    if (antes && antes !== st.fase && st.fase === 'ocioso' && st.mensagem) toast(st.mensagem, 6000);
    if (antes && antes !== st.fase && st.fase === 'erro') toast(st.erro, 8000);
    desenhar();
  }
  // /api/estado (também a cada reconexão): versão mudou desde que a página abriu? recarrega.
  function aoEstado(j, versaoAnterior) {
    if (versaoAnterior && j.versao && j.versao !== versaoAnterior) { recarregar(); return true; }
    if (j.atualizacao) { st = j.atualizacao; desenhar(); if (st.fase === 'reiniciando') esperarVolta(st.para); }
    return false;
  }

  $('#btn-atualizar')?.addEventListener('click', () => ($('#pop-atualizar').hidden ? abrirPop() : fecharPop()));
  const acaoDaPaleta = () => (local() ? ['⬆', st?.temNova ? `Atualizar o dev-area para ${st.disponivel}` : 'Atualizar o dev-area', abrirPop] : null);

  return Object.assign(api_, { aoEvento, aoEstado, acaoDaPaleta, abrirPop });
}
