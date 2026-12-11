(function () {
  const vscode = acquireVsCodeApi();
  const raiz = document.getElementById('raiz');
  let lado = (vscode.getState() || {}).lado || false;
  let ultimo = null;

  const el = (tag, cls, texto) => { const e = document.createElement(tag); if (cls) e.className = cls; if (texto != null) e.textContent = texto; return e; };
  const botao = (rot, acao, cls, dica) => { const b = el('button', cls, rot); if (dica) b.title = dica; b.addEventListener('click', acao); return b; };
  const linhaHtml = (l, diff) => {
    const s = el('span', `l ${l.t === '+' ? 'mais' : l.t === '-' ? 'menos' : ''}`);
    s.append(el('i', 'n', String(l.n)), el('i', 'm', diff && l.t !== ' ' ? l.t : ''));
    const c = el('code'); c.innerHTML = l.html; // html já escapado pela extensão (realce)
    s.append(c);
    return s;
  };
  const bloco = (linhas, diff, rotulo) => {
    const pre = el('pre', `codigo${diff ? ' diff' : ''}`);
    if (rotulo) pre.setAttribute('aria-label', rotulo);
    pre.tabIndex = 0;
    linhas.forEach((l) => pre.append(linhaHtml(l, diff)));
    return pre;
  };

  function cartao(t) {
    const c = el('article', 'trecho');
    const cab = el('header');
    const nome = t.arquivo.split(/[\\/]/).pop();
    const arq = el('span', 'arq'); arq.title = t.arquivo;
    arq.append(el('b', null, nome), el('small', null, `:${t.linha}`));
    cab.append(arq);
    if (t.sugestao) cab.append(el('span', 'selo', 'sugestão'));
    c.append(cab);
    if (t.titulo) c.append(el('p', 'titulo', t.titulo));
    if (t.comentario) c.append(el('p', 'coment', t.comentario));
    if (t.sugestao && lado) {
      const par = el('div', 'lado');
      par.append(bloco(t.linhas.filter((l) => l.t !== '+'), true, 'Antes'), bloco(t.linhas.filter((l) => l.t !== '-'), true, 'Depois'));
      c.append(par);
    } else c.append(bloco(t.linhas, t.sugestao, t.sugestao ? 'Diff antes e depois' : 'Trecho de código'));
    const rod = el('footer');
    rod.append(botao(t.sugestao ? 'Copiar sugestão' : 'Copiar', () => vscode.postMessage({ tipo: 'copiar', id: t.id })));
    rod.append(botao('Abrir arquivo', () => vscode.postMessage({ tipo: 'abrir', id: t.id }), '', `Abre ${t.arquivo} na linha ${t.linha}`));
    if (t.sugestao) rod.append(botao('Aplicar sugestão', () => vscode.postMessage({ tipo: 'aplicar', id: t.id }), 'primario', 'Troca o trecho no arquivo (pede confirmação)'));
    rod.append(botao('Descartar', () => vscode.postMessage({ tipo: 'descartar', id: t.id }), 'discreto'));
    c.append(rod);
    return c;
  }

  const ROTULO = { conectado: 'conectado', 'sem-jorel': 'Jorel ausente', desconectado: 'sem conexão' };
  function desenhar(d) {
    ultimo = d;
    document.body.style.setProperty('--fonte-codigo', `${d.fonte}px`);
    raiz.replaceChildren();
    const topo = el('header', 'topo');
    const sel = el('span', `status ${d.estado.status}`, `● ${ROTULO[d.estado.status] || d.estado.status}`);
    if (d.estado.motivo) sel.title = d.estado.motivo;
    topo.append(el('b', null, '🤠 Jorel'), sel);
    const acoes = el('span', 'acoes');
    if (d.estado.status !== 'conectado') acoes.append(botao('Reconectar', () => vscode.postMessage({ tipo: 'reconectar' }), 'discreto'));
    acoes.append(botao(lado ? 'Diff em bloco' : 'Diff lado a lado', () => { lado = !lado; vscode.setState({ lado }); desenhar(ultimo); }, 'discreto'));
    topo.append(acoes);
    raiz.append(topo);
    if (d.jorel?.pasta) raiz.append(el('p', 'pasta', `${d.jorel.pasta.split(/[\\/]/).filter(Boolean).pop()} · ${d.jorel.status}`));
    if (d.estado.status === 'desconectado') raiz.append(el('p', 'dica', d.estado.motivo || 'Não achei o dev-area. Abra a tela dele neste computador.'));
    else if (d.estado.status === 'sem-jorel') raiz.append(el('p', 'dica', 'O Jorel ainda não está na conversa. Chame-o pela tela do dev-area (“Chamar Jorel”) ou diga “passa pro Jorel”.'));
    else if (!d.trechos.length) raiz.append(el('p', 'dica', 'Quando o Jorel mostrar um trecho de código, ele aparece aqui, com arquivo e linha.'));
    d.trechos.forEach((t) => raiz.append(cartao(t)));
  }

  window.addEventListener('message', (e) => { if (e.data?.tipo === 'dados') desenhar(e.data); });
  vscode.postMessage({ tipo: 'pronto' });
})();
