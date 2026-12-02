// Voz na tela: ditado (reconhecimento de fala do navegador) e respostas faladas (vozes do sistema, offline).
// Modo conversa = escuta → manda sozinho depois de uma pausa → lê a resposta → volta a escutar.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const PAUSA_ENVIO_MS = 1700;

export function criarVoz({ entrada, enviar, toast, botaoMic, botaoConversa, botaoLer }) {
  const st = {
    ouvindo: false, querOuvir: false, falando: false, fila: [],
    conversa: localStorage.getItem('vozConversa') === '1',
    ler: localStorage.getItem('vozLer') === '1',
    rec: null, base: '', final: '', timer: null, voz: null, turnoAcabou: true,
  };

  // ---------------------------------------------------------------- ouvir
  if (!SR) {
    for (const b of [botaoMic, botaoConversa]) { b.disabled = true; b.title = 'Este navegador não tem reconhecimento de voz (use Chrome ou Edge)'; }
  }
  function ouvir() {
    if (!SR || st.ouvindo) return;
    calar();
    const rec = new SR();
    rec.lang = 'pt-BR'; rec.continuous = true; rec.interimResults = true;
    st.base = entrada.value ? `${entrada.value.replace(/\s+$/, '')} ` : '';
    st.final = '';
    rec.onresult = (e) => {
      let parcial = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) st.final += `${r[0].transcript.trim()} `;
        else parcial += r[0].transcript;
      }
      entrada.value = st.base + st.final + parcial;
      entrada.dispatchEvent(new Event('input')); // ajusta a altura do compositor
      if (st.conversa) {
        clearTimeout(st.timer);
        st.timer = setTimeout(() => { if ((st.final + parcial).trim()) mandar(); }, PAUSA_ENVIO_MS);
      }
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      st.querOuvir = false;
      toast(e.error === 'not-allowed' || e.error === 'service-not-allowed'
        ? 'Sem permissão pro microfone (no celular pela rede local o navegador bloqueia: precisa de HTTPS).'
        : `Voz: ${e.error}`, 6000);
    };
    // o Chrome encerra sozinho depois de um tempo em silêncio: se ainda queremos ouvir, reabre
    rec.onend = () => { st.ouvindo = false; st.rec = null; desenhar(); if (st.querOuvir) setTimeout(ouvir, 150); };
    try { rec.start(); } catch { return; }
    st.rec = rec; st.ouvindo = true; st.querOuvir = true;
    desenhar();
  }
  function pararDeOuvir() {
    st.querOuvir = false; clearTimeout(st.timer);
    st.rec?.stop();
  }
  function mandar() {
    clearTimeout(st.timer);
    pararDeOuvir();
    st.turnoAcabou = false;
    if (entrada.value.trim()) enviar();
  }

  // ---------------------------------------------------------------- falar
  function escolherVoz() {
    const vozes = speechSynthesis.getVoices().filter((v) => /^pt[-_]BR/i.test(v.lang));
    const nota = (v) => (/natural|online|neural/i.test(v.name) ? 4 : 0) + (/francisca|thalita|antonio|maria/i.test(v.name) ? 2 : 0) + (v.localService ? 1 : 0);
    st.voz = vozes.sort((a, b) => nota(b) - nota(a))[0] || null;
  }
  if ('speechSynthesis' in window) { escolherVoz(); speechSynthesis.onvoiceschanged = escolherVoz; }
  else botaoLer.hidden = true;

  function limpar(md) {
    return String(md || '')
      .replace(/```[\s\S]*?```/g, ' (trecho de código na tela) ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/https?:\/\/\S+/g, 'link')
      .replace(/^\s{0,3}(#{1,6}|[-*+]|\d+\.)\s+/gm, '')
      .replace(/[*_~|>#]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function frases(t) {
    const partes = t.match(/[^.!?…]+[.!?…]*\s*/g) || [t];
    const out = [];
    for (const p of partes) {
      const ult = out[out.length - 1];
      if (ult && (ult + p).length < 220) out[out.length - 1] = ult + p; else out.push(p);
    }
    return out.map((s) => s.trim()).filter(Boolean);
  }
  function falar(md) {
    if (!('speechSynthesis' in window)) return;
    for (const f of frases(limpar(md))) {
      const u = new SpeechSynthesisUtterance(f);
      u.lang = 'pt-BR'; if (st.voz) u.voice = st.voz; u.rate = Number(localStorage.getItem('vozVelocidade') || 1.08);
      u.onend = u.onerror = () => { st.fila.shift(); if (!st.fila.length) aoTerminarFala(); };
      st.fila.push(u);
      speechSynthesis.speak(u);
    }
    st.falando = st.fila.length > 0; desenhar();
  }
  function calar() {
    if (!('speechSynthesis' in window)) return;
    st.fila = []; speechSynthesis.cancel(); st.falando = false; desenhar();
  }
  function aoTerminarFala() {
    st.falando = false; desenhar();
    if (st.conversa && st.turnoAcabou) ouvir();
  }

  // ---------------------------------------------------------------- eventos da conversa atual
  function aoEvento(ev) {
    if (ev.k === 'texto' && (st.ler || st.conversa)) falar(ev.texto);
    if (ev.k === 'pergunta' && st.conversa) falar('Tenho uma pergunta na tela pra você.');
    if (ev.k === 'permissao' && st.conversa) falar('Preciso da sua permissão na tela.');
    if (ev.k === 'fim') {
      st.turnoAcabou = true;
      if (st.conversa && !st.falando && !st.fila.length) ouvir();
    }
  }

  // ---------------------------------------------------------------- botões
  function desenhar() {
    botaoMic.classList.toggle('ativo', st.ouvindo);
    botaoMic.setAttribute('aria-pressed', String(st.ouvindo));
    botaoMic.title = st.ouvindo ? 'Parar de ouvir (Alt+V)' : 'Falar em vez de digitar (Alt+V)';
    botaoConversa.classList.toggle('ativo', st.conversa);
    botaoConversa.setAttribute('aria-pressed', String(st.conversa));
    botaoLer.classList.toggle('ativo', st.ler || st.conversa);
    botaoLer.setAttribute('aria-pressed', String(st.ler || st.conversa));
    botaoLer.textContent = st.falando ? '⏹' : '🔊';
    botaoLer.title = st.falando ? 'Parar de falar (Esc)' : st.ler ? 'Não ler as respostas em voz alta' : 'Ler as respostas em voz alta';
  }
  botaoMic.onclick = () => (st.ouvindo ? (st.conversa ? mandar() : pararDeOuvir()) : ouvir());
  botaoConversa.onclick = () => {
    st.conversa = !st.conversa;
    localStorage.setItem('vozConversa', st.conversa ? '1' : '0');
    if (st.conversa) { falar('Pode falar.'); toast('Conversa por voz: fale, faça uma pausa e eu mando. Respondo falando e volto a ouvir.', 5000); st.turnoAcabou = true; if (!('speechSynthesis' in window)) ouvir(); } // ouve quando o 'Pode falar' terminar
    else { pararDeOuvir(); calar(); }
    desenhar();
  };
  botaoLer.onclick = () => {
    if (st.falando) return calar();
    st.ler = !st.ler; localStorage.setItem('vozLer', st.ler ? '1' : '0'); desenhar();
    // o Chrome só deixa falar depois de um clique na página: este clique já libera as próximas falas
    if (st.ler) falar('Ok, vou ler as respostas.');
  };
  document.addEventListener('keydown', (e) => {
    if (e.altKey && (e.key === 'v' || e.key === 'V')) { e.preventDefault(); botaoMic.click(); }
    else if (e.key === 'Escape' && st.falando) calar();
  });
  desenhar();
  return { aoEvento, calar, pararDeOuvir, ouvir, estado: st };
}
