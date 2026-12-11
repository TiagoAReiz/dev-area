// Reconhecimento de fala para a overlay do Jorel dentro do Electron. O SpeechRecognition do Chromium não funciona no Electron
// (sem a chave do Google ele só devolve "network"), então aqui vai um substituto com a mesma cara: detecta quando você fala
// (nível do microfone, VAD simples), grava a frase e transcreve pelo servidor da tela (/api/voz/transcrever, Gemini).
// lib/voz.ts usa ele sem saber: a página instala em window.SpeechRecognition antes de a voz nascer.
// O passo do VAD é puro (tests/overlay-jorel.test.cjs).
export type ConfigVad = { minimo: number; fator: number; inicioMs: number; fimMs: number; minFalaMs: number; maxFalaMs: number };
export const VAD_PADRAO: ConfigVad = { minimo: 0.018, fator: 3, inicioMs: 120, fimMs: 850, minFalaMs: 350, maxFalaMs: 30000 };
export type Vad = { falando: boolean; acimaDesde: number; abaixoDesde: number; inicio: number; ruido: number };
// talvez: passou do limiar (começa a gravar já, para não perder o começo); cancelar: foi só um estalo;
// inicio: é fala; fim: a frase acabou (transcrever); descartar: curta demais
export type EventoVad = 'talvez' | 'cancelar' | 'inicio' | 'fim' | 'descartar' | null;
export const vadInicial = (): Vad => ({ falando: false, acimaDesde: 0, abaixoDesde: 0, inicio: 0, ruido: 0 });

export function passoVad(v: Vad, nivel: number, agora: number, c: ConfigVad = VAD_PADRAO): { v: Vad; evento: EventoVad } {
  const limiar = Math.max(c.minimo, v.ruido * c.fator);
  if (!v.falando) {
    if (nivel >= limiar) {
      if (!v.acimaDesde) return { v: { ...v, acimaDesde: agora }, evento: 'talvez' };
      if (agora - v.acimaDesde >= c.inicioMs) return { v: { ...v, falando: true, inicio: v.acimaDesde, abaixoDesde: 0 }, evento: 'inicio' };
      return { v, evento: null };
    }
    const ruido = v.ruido ? v.ruido * 0.95 + nivel * 0.05 : nivel; // ruído de fundo só aprende no silêncio
    return { v: { ...v, ruido, acimaDesde: 0 }, evento: v.acimaDesde ? 'cancelar' : null };
  }
  // "fala" sem fim é barulho constante (ventilador, música): fecha e passa a tratar esse nível como ruído de fundo
  if (agora - v.inicio >= c.maxFalaMs) return { v: { ...vadInicial(), ruido: Math.max(v.ruido, (nivel / c.fator) * 1.2) }, evento: 'fim' };
  if (nivel >= limiar * 0.7) return { v: { ...v, abaixoDesde: 0 }, evento: null }; // histerese: a voz caindo no fim da palavra não corta
  const abaixoDesde = v.abaixoDesde || agora;
  if (agora - abaixoDesde < c.fimMs) return { v: { ...v, abaixoDesde }, evento: null };
  const dur = abaixoDesde - v.inicio;
  return { v: { ...vadInicial(), ruido: v.ruido }, evento: dur >= c.minFalaMs ? 'fim' : 'descartar' };
}

// ---- o substituto do SpeechRecognition ------------------------------------------------------------------------------
type Opcoes = { pausado?: () => boolean; aoNivel?: (n: number) => void; aoErro?: (msg: string) => void };
let opcoes: Opcoes = {};
let microfone: MediaStream | null = null;
let soltarMic: any = null;
const ativos = new Set<any>();

async function pegarMicrofone(): Promise<MediaStream> {
  clearTimeout(soltarMic);
  if (microfone && microfone.getAudioTracks().some((t) => t.readyState === 'live')) return microfone;
  microfone = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  return microfone;
}
// sem ninguém ouvindo por alguns segundos, solta o microfone (o Windows apaga o indicador de microfone em uso)
function talvezSoltar() {
  clearTimeout(soltarMic);
  soltarMic = setTimeout(() => { if (!ativos.size && microfone) { microfone.getTracks().forEach((t) => t.stop()); microfone = null; } }, 4000);
}
export function soltarMicrofone() {
  for (const r of [...ativos]) r.abort();
  clearTimeout(soltarMic);
  microfone?.getTracks().forEach((t) => t.stop()); microfone = null;
}

class ReconhecedorOverlay {
  lang = 'pt-BR'; continuous = true; interimResults = true; maxAlternatives = 1;
  onresult: ((e: any) => void) | null = null; onerror: ((e: any) => void) | null = null;
  onend: (() => void) | null = null; onstart: (() => void) | null = null;
  private vivo = false; private terminou = false;
  private ctx: AudioContext | null = null; private timer: any = null;
  private gravador: MediaRecorder | null = null; private pedacos: Blob[] = [];
  private vad: Vad = vadInicial(); private resultados: any[] = []; private pendentes = 0; private parando = false;

  start() {
    if (this.vivo) throw new Error('já começou');
    this.vivo = true; ativos.add(this);
    pegarMicrofone().then((mic) => {
      if (!this.vivo) return;
      const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
      const ctx: AudioContext = new Ctx();
      this.ctx = ctx;
      const fonte = ctx.createMediaStreamSource(mic);
      const an = ctx.createAnalyser(); an.fftSize = 1024;
      fonte.connect(an);
      const buf = new Uint8Array(new ArrayBuffer(an.fftSize));
      this.onstart?.();
      this.timer = setInterval(() => {
        an.getByteTimeDomainData(buf);
        let soma = 0;
        for (let i = 0; i < buf.length; i++) { const x = (buf[i] - 128) / 128; soma += x * x; }
        const nivel = Math.sqrt(soma / buf.length);
        opcoes.aoNivel?.(nivel);
        if (this.parando) return;
        if (opcoes.pausado?.() && !this.vad.falando && !this.vad.acimaDesde) return; // ele está falando: o microfone pega a caixa de som
        const { v, evento } = passoVad(this.vad, nivel, Date.now());
        this.vad = v;
        if (evento === 'talvez') this.gravar(mic);
        else if (evento === 'cancelar' || evento === 'descartar') this.descartar();
        else if (evento === 'fim') this.transcrever();
      }, 50);
    }).catch((e) => {
      const nome = e?.name === 'NotAllowedError' ? 'not-allowed' : 'audio-capture';
      opcoes.aoErro?.(nome === 'not-allowed' ? 'Sem permissão para o microfone.' : 'Microfone não encontrado.');
      this.onerror?.({ error: nome }); this.encerrar();
    });
  }
  stop() { // fecha: a frase que estava sendo dita ainda vai
    if (!this.vivo) return;
    this.parando = true;
    if (this.gravador && this.vad.falando) this.transcrever(); else this.descartar();
    this.talvezEncerrar();
  }
  abort() { this.descartar(); this.encerrar(); }

  private gravar(mic: MediaStream) {
    this.descartar();
    try {
      const tipo = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
      const g = new MediaRecorder(mic, tipo ? { mimeType: tipo } : undefined);
      this.pedacos = [];
      g.ondataavailable = (e) => { if (e.data.size && this.gravador === g) this.pedacos.push(e.data); };
      g.start(200);
      this.gravador = g;
    } catch { this.gravador = null; }
  }
  private descartar() {
    const g = this.gravador; this.gravador = null; this.pedacos = [];
    if (g && g.state !== 'inactive') { try { g.stop(); } catch { /* já parou */ } }
  }
  private transcrever() {
    const g = this.gravador;
    if (!g) return;
    this.gravador = null;
    const pedacos = this.pedacos; this.pedacos = [];
    this.pendentes++;
    new Promise<Blob | null>((ok) => {
      g.ondataavailable = (e) => { if (e.data.size) pedacos.push(e.data); };
      g.onstop = () => ok(pedacos.length ? new Blob(pedacos, { type: g.mimeType || 'audio/webm' }) : null);
      try { g.stop(); } catch { ok(null); }
    }).then(async (audio) => {
      if (!audio || audio.size < 1500) return;
      const r = await fetch('/api/voz/transcrever', { method: 'POST', headers: { 'content-type': audio.type || 'audio/webm' }, body: audio, signal: AbortSignal.timeout(12000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { opcoes.aoErro?.(j?.erro || `Transcrição falhou (${r.status}).`); return; }
      const texto = typeof j.texto === 'string' ? j.texto.trim() : '';
      if (!texto || !this.vivo) return;
      const r0: any = [{ transcript: texto, confidence: 0.9 }];
      r0.isFinal = true;
      this.resultados.push(r0);
      this.onresult?.({ resultIndex: this.resultados.length - 1, results: this.resultados });
    }).catch(() => opcoes.aoErro?.('Transcrição demorou demais.'))
      .finally(() => { this.pendentes--; this.talvezEncerrar(); });
  }
  private talvezEncerrar() { if (this.parando && !this.pendentes && !this.gravador) this.encerrar(); }
  private encerrar() {
    if (this.terminou) return;
    this.terminou = true; this.vivo = false; ativos.delete(this);
    clearInterval(this.timer); this.timer = null;
    this.ctx?.close().catch(() => {}); this.ctx = null;
    talvezSoltar();
    setTimeout(() => this.onend?.(), 0);
  }
}

// Põe o substituto no lugar do reconhecimento do navegador (antes de lib/voz.ts criar a voz).
export function instalarReconhecedorOverlay(o: Opcoes = {}) {
  opcoes = o;
  (window as any).SpeechRecognition = ReconhecedorOverlay;
  (window as any).webkitSpeechRecognition = ReconhecedorOverlay;
}
