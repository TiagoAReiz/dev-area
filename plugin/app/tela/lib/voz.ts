// Voz na tela: ditado (reconhecimento de fala do navegador) e respostas faladas. Porta de web/voz.js.
// Modo conversa = escuta → manda sozinho depois de uma pausa → fala a resposta enquanto ela chega → volta a escutar.
// Fala por cima interrompe (barge-in). Voz: Piper local (neural, se instalado) ou as vozes do sistema.
const PAUSA_ENVIO_MS = 1700;
const PAUSA_FINAL_MS = 800; // com resultado final do reconhecimento a frase já fechou: manda mais cedo
const CORTE_TELA = /^\s*---\s*$/m; // o que vem depois de uma linha "---" fica só na tela

const normalizar = (s: unknown): string => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9\s]/g, ' ');
const palavras = (s: unknown): string[] => normalizar(s).split(/\s+/).filter((w) => w.length > 1);

export function limparParaFala(md: unknown): string {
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

// Do texto parcial, a parte nova que já fecha frase (até o último . ! ? … ou quebra de linha), sem entrar em código.
export function proximoTrecho(texto: string, desde: number): { trecho: string; ate: number } | null {
  let fim = texto.length;
  const corte = texto.search(CORTE_TELA);
  if (corte >= 0) fim = Math.min(fim, corte);
  const cerca = texto.indexOf('```', desde);
  if (cerca >= 0) fim = Math.min(fim, cerca);
  const resto = texto.slice(desde, fim);
  const m = resto.match(/^[\s\S]*[.!?…:](?=\s)|^[\s\S]*\n/);
  return m ? { trecho: m[0], ate: desde + m[0].length } : null;
}

type ItemFila = { texto: string; audio?: Promise<Blob | null> };
type EstadoVoz = {
  ouvindo: boolean; querOuvir: boolean; falando: boolean; fila: ItemFila[]; geracao: number; tocando: boolean;
  conversa: boolean; ler: boolean; interromper: boolean;
  recentes: string[]; fimFala: number; forcarEnvio: boolean; vezAte: number; travada: boolean;
  rec: any; base: string; final: string; timer: any; voz: SpeechSynthesisVoice | null; turnoAcabou: boolean;
  falado: number; piper: boolean; audio: HTMLAudioElement | null; taylorPc: boolean;
  transcricao: boolean; gravador: MediaRecorder | null; pedacos: Blob[]; microfone: MediaStream | null;
};
export type ControleVoz = {
  aoEvento(ev: any): void; aoDelta(texto: string): void; calar(): void; pararDeOuvir(descartar?: boolean): void;
  ouvir(op?: { manterFala?: boolean }): void; estado: EstadoVoz; emConversa(): boolean;
  taylor(acao: 'despertar' | 'nome' | 'parar', conf?: number): void; // eventos da Taylor (ouvinte do PC) e ?taylor=1
  destruir(): void; // tira o que a voz ligou no documento (a versão sem React vivia a página inteira)
};
export type OpcoesVoz = {
  entrada: HTMLTextAreaElement;
  enviar: () => void;
  toast: (texto: string, ms?: number) => void;
  api: (metodo: string, url: string) => Promise<any>;
  sessaoId?: () => string | undefined;
  botaoMic: HTMLButtonElement; botaoConversa: HTMLButtonElement; botaoLer: HTMLButtonElement;
};

const lerLS = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const gravarLS = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sem storage */ } };

export function criarVoz({ entrada, enviar, toast, api, sessaoId, botaoMic, botaoConversa, botaoLer }: OpcoesVoz): ControleVoz {
  const SR: any = (globalThis as any).SpeechRecognition || (globalThis as any).webkitSpeechRecognition;
  const st: EstadoVoz = {
    ouvindo: false, querOuvir: false, falando: false, fila: [], geracao: 0, tocando: false,
    conversa: lerLS('vozConversa') === '1',
    ler: lerLS('vozLer') === '1',
    interromper: lerLS('vozInterromper') === '1', // só com fone: na caixa de som o microfone pega a própria voz
    recentes: [], fimFala: 0, forcarEnvio: false, vezAte: 0, travada: false,
    rec: null, base: '', final: '', timer: null, voz: null, turnoAcabou: true,
    falado: 0, piper: false, audio: null, taylorPc: false,
    transcricao: false, gravador: null, pedacos: [], microfone: null,
  };
  let vivo = true;
  const lendo = () => st.ler || st.conversa;
  // "Taylor no PC" (microfone fechado entre as falas, só o nome reabre) só vale se o ouvinte do PC está de pé e a tela
  // está aberta no próprio PC: no celular o ouvinte não te escuta, e com ele caído ninguém reabriria o microfone.
  const nestePc = () => typeof location !== 'undefined' && /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);
  const atualizarVoz = () => api('GET', '/api/voz').then((r) => {
    st.piper = !!(r.gemini || r.piper || r.taylor);
    st.transcricao = !!r.transcricao && typeof MediaRecorder !== 'undefined' && lerLS('vozTranscricaoNavegador') !== '1';
    st.taylorPc = !!(r.taylor && r.ouvinte?.ouvindo && nestePc());
  }).catch(() => {});
  atualizarVoz();

  // ---------------------------------------------------------------- ouvir
  if (!SR) for (const b of [botaoMic, botaoConversa]) { b.disabled = true; b.title = 'Este navegador não tem reconhecimento de voz (use Chrome ou Edge)'; }

  function ouvir({ manterFala = false }: { manterFala?: boolean } = {}) {
    if (!vivo || !SR || st.ouvindo || st.travada) return;
    if (!manterFala) calar();
    const rec = new SR();
    rec.lang = 'pt-BR'; rec.continuous = true; rec.interimResults = true;
    st.base = !st.conversa && entrada.value ? `${entrada.value.replace(/\s+$/, '')} ` : ''; // na conversa cada fala é uma mensagem nova
    st.final = '';
    rec.onresult = (e: any) => {
      if (rec !== st.rec) return; // reconhecimento antigo (já enviado): ignora o que ele ainda entregar
      let parcial = ''; let novoFinal = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) novoFinal += `${r[0].transcript.trim()} `; else parcial += r[0].transcript;
      }
      // enquanto ela fala: ignora o eco da própria voz; fala de verdade por cima interrompe
      const ouvido = (novoFinal + parcial).trim();
      const soNome = st.conversa && palavras(ouvido).join(' ') === 'taylor';
      // "trava": não manda nem reabre o microfone; a fala em andamento segue (só o nome ou o botão destravam)
      if (st.conversa && ehTrava(ouvido) && !(st.falando && ehEco(ouvido))) { travar(); return; }
      if (st.falando) {
        if (soNome && !ehEco(ouvido)) { calar(); passarAVez(); gravar(true); return; } // "Taylor": cala e passa a ouvir
        if (!st.interromper || ehEco(ouvido) || palavras(ouvido).length < 2) return;
        calar();
      } else if (soNome) return; // só o nome: não vira mensagem
      else if (Date.now() - st.fimFala < 2500 && ehEco(ouvido)) return; // rabo da própria fala no microfone
      st.final += novoFinal;
      entrada.value = st.base + st.final + parcial;
      entrada.dispatchEvent(new Event('input'));
      // só manda sozinho com o turno encerrado: no meio do trabalho a fala fica no compositor e vai quando ele terminar
      if (st.conversa) agendarEnvio(novoFinal ? PAUSA_FINAL_MS : PAUSA_ENVIO_MS);
    };
    rec.onerror = (e: any) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      st.querOuvir = false;
      toast(e.error === 'not-allowed' || e.error === 'service-not-allowed'
        ? 'Sem permissão pro microfone (no celular pela rede local o navegador bloqueia: precisa de HTTPS).'
        : `Voz: ${e.error}`, 6000);
    };
    // o Chrome encerra sozinho depois de um tempo em silêncio: se ainda queremos ouvir, reabre
    rec.onend = () => { if (st.rec !== rec) return; st.ouvindo = false; st.rec = null; desenhar(); if (st.querOuvir) setTimeout(() => ouvir({ manterFala: true }), 150); };
    try { rec.start(); } catch { return; }
    st.rec = rec; st.ouvindo = true; st.querOuvir = true;
    if (st.conversa) gravar();
    desenhar();
  }
  function ehTrava(ouvido: string): boolean {
    return palavras(ouvido).join(' ') === 'trava';
  }
  function travar() {
    st.travada = true;
    clearTimeout(st.timer);
    pararDeOuvir(true);
    st.base = ''; st.final = '';
    entrada.value = ''; entrada.dispatchEvent(new Event('input'));
    desenhar();
  }
  function ehEco(ouvido: string): boolean {
    const falando = new Set(palavras(`${st.fila.map((f) => f.texto).join(' ')} ${st.recentes.join(' ')}`));
    const p = palavras(ouvido);
    if (!p.length) return true;
    return p.filter((w) => falando.has(w)).length / p.length >= 0.6;
  }
  // descartar: ao enviar na conversa, o stop() ainda entregaria a última frase e ela seria mandada de novo
  function pararDeOuvir(descartar = false) {
    st.querOuvir = false; clearTimeout(st.timer);
    const r = st.rec;
    if (!r) return;
    if (descartar) { st.rec = null; st.ouvindo = false; desenhar(); r.abort(); } else r.stop();
  }

  // ---------------------------------------------------------------- transcrição pelo Gemini
  // O reconhecimento do navegador continua marcando quando a fala acaba (e o texto ao vivo); em paralelo a fala é
  // gravada e, no envio, o servidor transcreve pelo Gemini (mais preciso). Falhou ou demorou: vai o texto do navegador.
  async function gravar(recomecar = false) {
    if (!st.transcricao || !st.conversa) return;
    if (st.gravador && !recomecar) return;
    descartarGravacao();
    try {
      st.microfone ||= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!vivo || st.gravador) return;
      const g = new MediaRecorder(st.microfone, MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? { mimeType: 'audio/webm;codecs=opus' } : undefined);
      st.pedacos = [];
      g.ondataavailable = (e) => { if (e.data.size && st.gravador === g) st.pedacos.push(e.data); };
      g.start(250);
      st.gravador = g;
    } catch { st.transcricao = false; } // sem permissão/sem suporte: segue só com o navegador
  }
  function descartarGravacao() {
    const g = st.gravador; st.gravador = null; st.pedacos = [];
    if (g && g.state !== 'inactive') { try { g.stop(); } catch { /* já parou */ } }
  }
  function terminarGravacao(): Promise<Blob | null> {
    const g = st.gravador;
    if (!g) return Promise.resolve(null);
    st.gravador = null;
    return new Promise((ok) => {
      const pedacos = st.pedacos; st.pedacos = [];
      g.onstop = () => ok(pedacos.length ? new Blob(pedacos, { type: g.mimeType || 'audio/webm' }) : null);
      g.ondataavailable = (e) => { if (e.data.size) pedacos.push(e.data); };
      try { g.stop(); } catch { ok(null); }
    });
  }
  async function transcreverGemini(): Promise<string | null> {
    const audio = await terminarGravacao();
    if (!audio || audio.size < 2000) return null;
    try {
      const r = await fetch('/api/voz/transcrever', { method: 'POST', headers: { 'content-type': audio.type || 'audio/webm' }, body: audio, signal: AbortSignal.timeout(9000) });
      const j = await r.json().catch(() => ({}));
      return r.ok && typeof j.texto === 'string' ? j.texto.trim() : null;
    } catch { return null; }
  }
  async function mandar() {
    clearTimeout(st.timer);
    pararDeOuvir(true);
    st.turnoAcabou = false; st.forcarEnvio = false; st.vezAte = 0;
    if (!entrada.value.trim()) { descartarGravacao(); return; }
    if (st.gravador) {
      const texto = await transcreverGemini();
      if (texto) { entrada.value = texto; entrada.dispatchEvent(new Event('input')); }
      else if (texto === '') { entrada.value = ''; entrada.dispatchEvent(new Event('input')); return; } // Gemini: era só barulho
    }
    if (entrada.value.trim()) enviar();
  }

  // ---------------------------------------------------------------- falar (fila: Piper local ou voz do sistema)
  const temSintese = () => typeof window !== 'undefined' && 'speechSynthesis' in window;
  function escolherVoz() {
    const vozes = speechSynthesis.getVoices().filter((v) => /^pt[-_]BR/i.test(v.lang));
    const nota = (v: SpeechSynthesisVoice) => (/natural|neural/i.test(v.name) ? 4 : 0) + (/francisca|thalita|antonio|maria/i.test(v.name) ? 2 : 0) + (v.localService ? 1 : 0);
    st.voz = vozes.sort((a, b) => nota(b) - nota(a))[0] || null;
  }
  if (temSintese()) { escolherVoz(); speechSynthesis.onvoiceschanged = escolherVoz; }

  const velocidade = () => Number(lerLS('vozVelocidade') || 1.08);
  function audioPiper(item: ItemFila): Promise<Blob | null> {
    item.audio ||= fetch('/api/voz/falar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto: item.texto }) })
      .then((r) => (r.ok ? r.blob() : null)).catch(() => null);
    return item.audio;
  }
  function tocarSistema(texto: string, g: number): Promise<void> {
    return new Promise((ok) => {
      if (!temSintese() || g !== st.geracao) return ok();
      const u = new SpeechSynthesisUtterance(texto);
      u.lang = 'pt-BR'; if (st.voz) u.voice = st.voz; u.rate = velocidade();
      u.onend = u.onerror = () => ok();
      speechSynthesis.speak(u);
    });
  }
  async function tocar(item: ItemFila, g: number) {
    if (st.piper) {
      if (st.fila[1]) audioPiper(st.fila[1]); // já gera a próxima frase enquanto esta toca
      const blob = await audioPiper(item);
      if (g !== st.geracao) return;
      if (blob) {
        await new Promise<void>((ok) => {
          const a = new Audio(URL.createObjectURL(blob));
          a.playbackRate = velocidade();
          st.audio = a;
          a.onended = a.onerror = () => { URL.revokeObjectURL(a.src); ok(); };
          a.play().catch(() => ok());
        });
        st.audio = null;
        return;
      }
    }
    await tocarSistema(item.texto, g);
  }
  async function processarFila() {
    if (st.tocando) return;
    st.tocando = true;
    const g = st.geracao;
    while (st.fila.length && g === st.geracao) {
      const item = st.fila[0];
      st.recentes = [...st.recentes, item.texto].slice(-4);
      await tocar(item, g);
      if (g === st.geracao) st.fila.shift();
    }
    st.tocando = false;
    if (g === st.geracao) aoTerminarFala();
  }
  // "Taylor" no meio do trabalho: a vez é sua. Os trechos que ela iria falar ficam só na tela e o microfone não fecha,
  // até a sua fala ser enviada (ou VEZ_MS sem você dizer nada).
  const VEZ_MS = 10000;
  function passarAVez() { st.forcarEnvio = true; st.vezAte = Date.now() + VEZ_MS; }
  const vezDoUsuario = () => st.forcarEnvio && (!!entrada.value.trim() || Date.now() < st.vezAte);
  function falar(md: string) {
    const t = limparParaFala(md);
    if (!t) return;
    if (st.conversa && vezDoUsuario()) return;
    st.fila.push({ texto: t });
    if (!st.falando) {
      st.falando = true; desenhar();
      atualizarVoz(); // o ouvinte pode ter caído ou voltado: quando a fala acabar, a decisão de reabrir já usa o estado novo
      // com a Taylor no PC o microfone fica fechado: só "Taylor" (ouvinte do PC) reabre
      if (st.conversa && st.taylorPc) { if (st.ouvindo && !entrada.value.trim()) pararDeOuvir(true); }
      // sem ela, o microfone fica aberto enquanto fala (o eco é filtrado) e "Taylor" interrompe
      else if (st.conversa) ouvir({ manterFala: true });
      else if (st.ouvindo && !entrada.value.trim()) pararDeOuvir(true);
    }
    processarFila();
  }
  function calar() {
    st.geracao++;
    st.fila = []; st.tocando = false;
    if (temSintese()) speechSynthesis.cancel();
    if (st.audio) { st.audio.pause(); st.audio = null; }
    st.falando = false; desenhar();
  }
  function agendarEnvio(ms = PAUSA_ENVIO_MS) {
    clearTimeout(st.timer);
    if (!st.turnoAcabou && !st.forcarEnvio) return;
    st.timer = setTimeout(() => { if (entrada.value.trim()) mandar(); }, ms);
  }
  function aoTerminarFala() {
    st.falando = false; st.fimFala = Date.now(); desenhar();
    if (!st.conversa || st.taylorPc) return; // com a Taylor no PC, só "Taylor" reabre o microfone
    // espera o som acabar de sair da caixa antes de reabrir o microfone
    if (st.turnoAcabou) setTimeout(() => { if (st.conversa && !st.falando && st.turnoAcabou) ouvir({ manterFala: true }); }, 700);
    // falou um trecho mas ainda está trabalhando: fecha o microfone (barulho em volta não vira mensagem)
    else if (!entrada.value.trim()) pararDeOuvir(true);
  }

  // ---------------------------------------------------------------- eventos da conversa atual
  function aoDelta(texto: string) {
    if (!lendo()) return;
    if (texto.length < st.falado) st.falado = 0; // começou outro bloco
    let p;
    while ((p = proximoTrecho(texto, st.falado))) { falar(p.trecho); st.falado = p.ate; }
  }
  function aoEvento(ev: any) {
    if (ev.k === 'texto') {
      if (lendo()) {
        const corte = String(ev.texto).search(CORTE_TELA);
        falar(String(ev.texto).slice(st.falado, corte >= 0 ? corte : undefined));
      }
      st.falado = 0;
    }
    if (ev.k === 'pergunta' && st.conversa) falar('Tenho uma pergunta na tela pra você.');
    if (ev.k === 'permissao' && st.conversa) falar('Preciso da sua permissão na tela.');
    if (ev.k === 'fim') {
      st.turnoAcabou = true; st.falado = 0;
      if (st.conversa && entrada.value.trim()) agendarEnvio(); // o que você falou durante o trabalho vai agora
      if (st.conversa && !st.falando && !st.fila.length) ouvir({ manterFala: true });
    }
  }

  // ---------------------------------------------------------------- Taylor
  function bip() {
    try {
      const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
      const ctx = new Ctx();
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = 880; g.gain.value = 0.15;
      o.connect(g); g.connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + 0.12);
      o.onended = () => { ctx.close().catch(() => {}); };
    } catch { /* sem áudio */ }
  }
  // certeza mínima do ouvinte em "Taylor" enquanto ela fala: a própria voz na caixa de som vira "taylor" fraco.
  // No trabalho ela fala quase o tempo todo: corte alto demais fazia o nome não pegar (no microfone real: 0,5 a 0,98).
  const CONF_NOME_FALANDO = 0.6;
  function taylor(acao: 'despertar' | 'nome' | 'parar', conf = 1) {
    if (!vivo) return;
    if (acao === 'despertar') {
      st.conversa = true; gravarLS('vozConversa', '1'); st.turnoAcabou = true; st.forcarEnvio = false; st.travada = false;
      calar(); desenhar(); bip();
      ouvir({ manterFala: true });
      return;
    }
    // "Taylor" a qualquer momento: liga a conversa por voz na conversa aberta e passa a ouvir
    if (!st.conversa) {
      if (acao !== 'nome') return;
      st.conversa = true; gravarLS('vozConversa', '1'); st.travada = false; desenhar(); bip();
    }
    // o ouvinte do PC também ouve a caixa de som: "Taylor" dito pela própria Taylor não pode calá-la
    const falouONome = /\btaylor\b/.test(normalizar(`${st.fila.map((f) => f.texto).join(' ')} ${st.recentes.slice(-1).join(' ')}`));
    if (acao === 'nome' && falouONome && (st.falando || Date.now() - st.fimFala < 2500)) return;
    if (acao === 'nome' && st.falando && conf < CONF_NOME_FALANDO) return;
    calar();
    if (acao === 'nome') { st.travada = false; passarAVez(); descartarGravacao(); } // a próxima fala vai mesmo com o turno em andamento
    else {
      const id = sessaoId?.();
      if (id) api('POST', `/api/sessoes/${id}/parar`).catch(() => {});
    }
    ouvir({ manterFala: true });
  }

  // ---------------------------------------------------------------- botões
  function desenhar() {
    botaoMic.classList.toggle('ativo', st.ouvindo);
    botaoMic.setAttribute('aria-pressed', String(st.ouvindo));
    botaoMic.title = st.ouvindo ? 'Parar de ouvir (Alt+V)' : 'Falar em vez de digitar (Alt+V)';
    botaoConversa.classList.toggle('ativo', st.conversa);
    botaoConversa.setAttribute('aria-pressed', String(st.conversa));
    botaoConversa.title = st.conversa ? 'Sair da conversa por voz' : 'Conversa por voz: fala, pausa, ela responde falando e volta a ouvir (Alt+I: interromper falando, com fone)';
    botaoLer.classList.toggle('ativo', lendo());
    botaoLer.setAttribute('aria-pressed', String(lendo()));
    botaoLer.textContent = st.falando ? '⏹' : '🔊';
    botaoLer.title = st.falando ? 'Parar de falar (Esc)' : st.ler ? 'Não ler as respostas em voz alta' : 'Ler as respostas em voz alta';
  }
  botaoMic.onclick = () => (st.ouvindo ? (st.conversa ? mandar() : pararDeOuvir()) : ouvir());
  botaoConversa.onclick = () => {
    st.travada = false;
    st.conversa = !st.conversa;
    gravarLS('vozConversa', st.conversa ? '1' : '0');
    if (st.conversa) {
      st.turnoAcabou = true;
      toast(`Conversa por voz: fale e faça uma pausa. Ela responde falando. ${st.interromper ? 'Fale por cima para interromper.' : 'Para interromper: Esc ou ⏹ (com fone, Alt+I liga interromper falando).'}`, 7000);
      falar('Pode falar.'); // este clique libera o áudio no Chrome; quando terminar, começa a ouvir
    } else { pararDeOuvir(); calar(); }
    desenhar();
  };
  botaoLer.onclick = () => {
    if (st.falando) return calar();
    st.ler = !st.ler; gravarLS('vozLer', st.ler ? '1' : '0'); desenhar();
    if (st.ler) falar('Ok, vou ler as respostas.');
  };
  const aoTeclar = (e: KeyboardEvent) => {
    if (e.altKey && (e.key === 'v' || e.key === 'V')) { e.preventDefault(); botaoMic.click(); }
    else if (e.altKey && (e.key === 'i' || e.key === 'I')) {
      e.preventDefault();
      st.interromper = !st.interromper; gravarLS('vozInterromper', st.interromper ? '1' : '0');
      toast(st.interromper ? 'Interromper falando: ligado (use fone, senão o microfone pega a minha voz)' : 'Interromper falando: desligado (microfone fecha enquanto eu falo)', 5000);
    }
    else if (e.key === 'Escape' && st.falando) calar();
  };
  document.addEventListener('keydown', aoTeclar);
  desenhar();

  function destruir() {
    vivo = false;
    document.removeEventListener('keydown', aoTeclar);
    pararDeOuvir(true); calar(); descartarGravacao();
    st.microfone?.getTracks().forEach((t) => t.stop()); st.microfone = null;
    if (temSintese() && speechSynthesis.onvoiceschanged === escolherVoz) speechSynthesis.onvoiceschanged = null;
  }
  return { aoEvento, aoDelta, calar, pararDeOuvir, ouvir, taylor, estado: st, emConversa: () => st.conversa, destruir };
}
