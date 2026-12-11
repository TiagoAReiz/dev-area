// Voz na tela: ditado (reconhecimento de fala do navegador) e respostas faladas. Porta de web/voz.js.
// Modo conversa = escuta → manda sozinho depois de uma pausa → fala a resposta enquanto ela chega → volta a escutar.
// Fala por cima interrompe (barge-in). Voz: Piper local (neural, se instalado) ou as vozes do sistema.
const PAUSA_ENVIO_MS = 1700;
const PAUSA_FINAL_MS = 800; // com resultado final do reconhecimento a frase já fechou: manda mais cedo
const CORTE_TELA = /^\s*---\s*$/m; // o que vem depois de uma linha "---" fica só na tela
// Reação na hora (conversa por voz): logo que o pedido sai, a Taylor fala uma frase curta escrita pelo Gemini
// (/api/voz/reagir) enquanto o agente já trabalha; e, se o trabalho demora calada, dá avisos curtos do que está fazendo.
// Só preenche silêncio: falando, ouvindo você ou com o turno já encerrado, não fala. localStorage vozAvisos=0 desliga.
const AVISO_PRIMEIRO_MS = 20000; // silêncio (desde a última fala) até o primeiro aviso de progresso
const AVISO_INTERVALO_MS = 40000; // e entre um aviso e outro
const AVISOS_MAX = 4; // por pedido: cada aviso gasta duas requisições do Gemini (texto + voz)
const VERIFICAR_AVISO_MS = 3000;
const MAX_ATIVIDADES = 10;
const REACOES_RESERVA = ['Beleza, já vou ver isso.', 'Certo, deixa comigo.', 'Ok, começando aqui.'];

import { planoGarantirConversa, type PlanoGarantir } from './garantir-conversa.ts';
import { soChamaJorel } from './passagem.ts';
import { ehOverlay } from './modo-overlay.ts';

const normalizar = (s: unknown): string => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9\s]/g, ' ');
const palavras = (s: unknown): string[] => normalizar(s).split(/\s+/).filter((w) => w.length > 1);
// palavras que chamam a Taylor ("escuta" pega bem melhor no ouvinte do PC) e jeitos que o navegador escreve "Taylor"
const CHAMADAS = new Set(['taylor', 'taylo', 'teilor', 'tailor', 'escuta']);
const soChamada = (s: unknown): boolean => { const p = palavras(s); return p.length > 0 && p.length <= 3 && p.every((w) => CHAMADAS.has(w)); };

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

// Parte falada de um bloco de texto: o que vem antes da linha "---" (o resto fica só na tela).
export function parteFalada(texto: unknown): string {
  const t = String(texto || '');
  const corte = t.search(CORTE_TELA);
  return corte >= 0 ? t.slice(0, corte) : t;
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

type ItemFila = { texto: string; audio?: Promise<Response | null> };
// pedido em andamento (para a reação e os avisos): pendentes = pedidos sem 'fim' ainda (mandar durante o trabalho enfileira)
type Turno = {
  id: number; sessao?: string; pedido: string; pendentes: number; inicio: number; atividades: string[];
  avisos: number; ultimoAviso: number; pausado: boolean; pedindo: boolean; timer: any;
};
type EstadoVoz = {
  ouvindo: boolean; querOuvir: boolean; falando: boolean; fila: ItemFila[]; geracao: number; tocando: boolean;
  conversa: boolean; ler: boolean; interromper: boolean;
  recentes: string[]; fimFala: number; forcarEnvio: boolean; vezAte: number; travada: boolean;
  rec: any; base: string; final: string; timer: any; voz: SpeechSynthesisVoice | null; turnoAcabou: boolean;
  falado: number; piper: boolean; audio: HTMLAudioElement | null; fluxo: { parar(): void } | null; taylorPc: boolean;
  porResposta: boolean; resposta: string; geminiSemCotaAte: string | null; gemini: boolean; turno: Turno | null;
  transcricao: boolean; gravador: MediaRecorder | null; pedacos: Blob[]; microfone: MediaStream | null;
};
// Resumo do estado da voz mandado em window 'devarea:voz' a cada mudança (vivo=false: o controle foi destruído).
export type EstadoVozPublico = { ouvindo: boolean; falando: boolean; conversa: boolean; ler: boolean; vivo: boolean };
let ultimoEstadoVoz: EstadoVozPublico | null = null;
export const estadoVozAtual = (): EstadoVozPublico | null => ultimoEstadoVoz;

// Nível da fala que está tocando (0..1), para a presença da Taylor ondular com a voz. Só mede o áudio que passa
// pelo AudioContext (Gemini/servidor); a voz do sistema (speechSynthesis) não dá para medir e devolve null.
let analisador: AnalyserNode | null = null;
let amostras: Uint8Array<ArrayBuffer> | null = null;
function saidaComNivel(ctx: AudioContext): AudioNode {
  if (analisador?.context === ctx) return analisador;
  try {
    analisador = ctx.createAnalyser();
    analisador.fftSize = 512;
    analisador.connect(ctx.destination);
    amostras = new Uint8Array(new ArrayBuffer(analisador.fftSize));
    return analisador;
  } catch { analisador = null; return ctx.destination; }
}
export function nivelVoz(): number | null {
  if (!analisador || !amostras || analisador.context.state !== 'running') return null;
  analisador.getByteTimeDomainData(amostras);
  let soma = 0;
  for (let i = 0; i < amostras.length; i++) { const v = (amostras[i] - 128) / 128; soma += v * v; }
  return Math.min(1, Math.sqrt(soma / amostras.length) * 4);
}
export type ControleVoz = {
  dizer(texto: string): void; aoEvento(ev: any): void; aoDelta(texto: string): void; calar(): void; pararDeOuvir(descartar?: boolean): void;
  ouvir(op?: { manterFala?: boolean }): void; estado: EstadoVoz; emConversa(): boolean;
  taylor(acao: 'despertar' | 'nome' | 'parar', conf?: number): void; // eventos da Taylor (ouvinte do PC) e ?taylor=1
  destruir(): void; // tira o que a voz ligou no documento (a versão sem React vivia a página inteira)
  garantirConversa(): PlanoGarantir; // "escuta"/"Taylor": liga, destrava e libera o áudio (quem chama reabre o microfone e cala a fala); nunca vira mensagem
  liberarAudio(): void; // chamar dentro de um toque: o iOS só deixa tocar som (AudioContext e voz do sistema) depois de um gesto
  temReconhecimento: boolean;
  aoPedido(texto: string): void; // o compositor chama ao enviar: liga a reação na hora e os avisos de progresso
  cancelarPedido(): void; // o envio falhou: não fala a reação
};
export type OpcoesVoz = {
  entrada: HTMLTextAreaElement;
  enviar: () => void;
  toast: (texto: string, ms?: number) => void;
  api: (metodo: string, url: string) => Promise<any>;
  sessaoId?: () => string | undefined;
  botaoMic: HTMLButtonElement; botaoConversa: HTMLButtonElement; botaoLer: HTMLButtonElement;
  // pendência aberta (permissão/pergunta): tem() mantém o microfone aberto e deixa a fala ir antes do fim do turno;
  // decidir(texto) resolve a frase curta como decisão e devolve o aviso falado ("Aprovado."), ou null se não era decisão
  decisao?: { tem(): boolean; decidir(texto: string): Promise<string | null> };
  // com quem se fala: a voz da fala muda (o Jorel tem a dele) e o nome dele também acorda o microfone
  personagem?: () => 'taylor' | 'jorel';
  // passagem de bastão por voz ("passa pro Jorel"): tentar(texto) devolve true se virou troca de conversa (não vira mensagem)
  passagem?: { tentar(texto: string): Promise<boolean> };
};

const lerLS = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const gravarLS = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sem storage */ } };

export function criarVoz({ entrada, enviar, toast, api, sessaoId, botaoMic, botaoConversa, botaoLer, decisao, personagem, passagem }: OpcoesVoz): ControleVoz {
  const SR: any = (globalThis as any).SpeechRecognition || (globalThis as any).webkitSpeechRecognition;
  const st: EstadoVoz = {
    ouvindo: false, querOuvir: false, falando: false, fila: [], geracao: 0, tocando: false,
    conversa: lerLS('vozConversa') === '1',
    ler: lerLS('vozLer') === '1',
    interromper: lerLS('vozInterromper') === '1', // só com fone: na caixa de som o microfone pega a própria voz
    recentes: [], fimFala: 0, forcarEnvio: false, vezAte: 0, travada: false,
    rec: null, base: '', final: '', timer: null, voz: null, turnoAcabou: true,
    falado: 0, piper: false, audio: null, fluxo: null, taylorPc: false,
    porResposta: false, resposta: '', geminiSemCotaAte: null, gemini: false, turno: null,
    transcricao: false, gravador: null, pedacos: [], microfone: null,
  };
  let vivo = true;
  const temPendencia = () => { try { return !!decisao?.tem(); } catch { return false; } };
  const lendo = () => st.ler || st.conversa;
  // "Taylor no PC" (microfone fechado entre as falas, só o nome reabre) só vale se o ouvinte do PC está de pé e a tela
  // está aberta no próprio PC: no celular o ouvinte não te escuta, e com ele caído ninguém reabriria o microfone.
  const nestePc = () => typeof location !== 'undefined' && /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);
  const atualizarVoz = () => api('GET', '/api/voz').then((r) => {
    st.piper = !!(r.gemini || r.piper || r.taylor);
    st.transcricao = !!r.transcricao && typeof MediaRecorder !== 'undefined' && lerLS('vozTranscricaoNavegador') !== '1';
    st.taylorPc = !!(r.taylor && r.ouvinte?.ouvindo && nestePc() && !ehOverlay()); // na overlay do Jorel o microfone é dele
    // Gemini (cota grátis conta requisições): a resposta inteira vai numa chamada só, no fim do turno.
    // Sem cota (ou motor local), volta a falar por trechos, que começa a falar mais cedo.
    st.porResposta = r.motor === 'gemini';
    const semCota = r.gemini && r.geminiSemCotaAte ? String(r.geminiSemCotaAte) : null;
    if (semCota && semCota !== st.geminiSemCotaAte) {
      const hora = new Date(semCota).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      toast(`Voz do Gemini sem cota até ${hora}: usando a voz local.`, 5000);
    }
    st.geminiSemCotaAte = semCota;
    st.gemini = !!r.gemini && !semCota;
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
      const soNome = st.conversa && (soChamada(ouvido) || (personagem?.() === 'jorel' && soChamaJorel(ouvido)));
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
    const turnoAntes = st.turnoAcabou;
    st.turnoAcabou = false; st.forcarEnvio = false; st.vezAte = 0;
    if (!entrada.value.trim()) { descartarGravacao(); return; }
    if (st.gravador) {
      const texto = await transcreverGemini();
      if (texto) { entrada.value = texto; entrada.dispatchEvent(new Event('input')); }
      else if (texto === '') { entrada.value = ''; entrada.dispatchEvent(new Event('input')); return; } // Gemini: era só barulho
    }
    const texto = entrada.value.trim();
    if (!texto) return;
    // "passa pro Jorel" / "volta pra Taylor": troca de conversa em vez de virar mensagem
    if (passagem && await passagem.tentar(texto).catch(() => false)) {
      entrada.value = ''; entrada.dispatchEvent(new Event('input'));
      return;
    }
    // pendência aberta: "aprova", "nega", "a primeira"... decide em vez de virar mensagem
    if (temPendencia() && decisao) {
      const aviso = await decisao.decidir(texto).catch(() => null);
      if (aviso) {
        entrada.value = ''; entrada.dispatchEvent(new Event('input'));
        st.turnoAcabou ||= turnoAntes; // decidir não começa turno novo: o microfone segue como estava
        falar(aviso);
        return;
      }
    }
    enviar();
  }

  // ---------------------------------------------------------------- falar (fila: Piper local ou voz do sistema)
  const temSintese = () => typeof window !== 'undefined' && 'speechSynthesis' in window;
  function escolherVoz() {
    const vozes = speechSynthesis.getVoices().filter((v) => /^pt[-_]BR/i.test(v.lang));
    // reserva local do Jorel: prefere uma voz masculina (e mais grave, abaixo)
    const nomes = personagem?.() === 'jorel' ? /antonio|daniel|felipe|donato|ricardo|male|masculin/i : /francisca|thalita|antonio|maria/i;
    const nota = (v: SpeechSynthesisVoice) => (/natural|neural/i.test(v.name) ? 4 : 0) + (nomes.test(v.name) ? 2 : 0) + (v.localService ? 1 : 0);
    st.voz = vozes.sort((a, b) => nota(b) - nota(a))[0] || null;
  }
  if (temSintese()) { escolherVoz(); speechSynthesis.onvoiceschanged = escolherVoz; }

  const velocidade = () => Number(lerLS('vozVelocidade') || 1.08);
  function audioPiper(item: ItemFila): Promise<Response | null> {
    item.audio ||= fetch('/api/voz/falar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto: item.texto, voz: personagem?.() === 'jorel' ? 'jorel' : undefined }) })
      .then((r) => (r.ok ? r : null)).catch(() => null);
    return item.audio;
  }
  // PCM 16 bits mono em fluxo (Gemini): toca cada pedaço assim que chega, emendando no tempo do AudioContext
  let ctxAudio: AudioContext | null = null;
  // No iOS o AudioContext nasce suspenso e só volta com resume() dentro de um gesto; a voz do sistema idem.
  // Aqui cria/retoma o contexto da fala e toca um silêncio curtinho para deixar os dois liberados até a página fechar.
  function liberarAudio() {
    try {
      const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (Ctx) {
        const ctx: AudioContext = ctxAudio && ctxAudio.state !== 'closed' ? ctxAudio : (ctxAudio = new Ctx());
        ctx.resume().catch(() => {});
        const f = ctx.createBufferSource();
        f.buffer = ctx.createBuffer(1, 1, 22050); f.connect(ctx.destination); f.start(0);
      }
    } catch { /* sem áudio */ }
    try { if (temSintese()) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } } catch { /* */ }
  }
  function tocarFluxo(r: Response, taxa: number, g: number): Promise<void> {
    return new Promise<void>((ok) => {
      const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!Ctx || !r.body) return ok();
      const ctx: AudioContext = ctxAudio && ctxAudio.state !== 'closed' ? ctxAudio : (ctxAudio = new Ctx());
      ctx.resume().catch(() => {});
      const leitor = r.body.getReader();
      const fontes = new Set<AudioBufferSourceNode>();
      let proximo = 0; let acabou = false; let parado = false; let sobra: Uint8Array | null = null;
      const fim = () => { if (parado) return; parado = true; st.fluxo = null; ok(); };
      const talvezFim = () => { if (acabou && !fontes.size) fim(); };
      st.fluxo = { parar() { leitor.cancel().catch(() => {}); for (const f of fontes) { try { f.stop(); } catch { /* já parou */ } } fontes.clear(); fim(); } };
      const tocarPedaco = (bytes: Uint8Array) => {
        if (sobra) { const b = new Uint8Array(sobra.length + bytes.length); b.set(sobra); b.set(bytes, sobra.length); bytes = b; sobra = null; }
        if (bytes.length % 2) { sobra = bytes.slice(-1); bytes = bytes.slice(0, -1); }
        const n = bytes.length / 2;
        if (!n) return;
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const buf = ctx.createBuffer(1, n, taxa);
        const canal = buf.getChannelData(0);
        for (let i = 0; i < n; i++) canal[i] = dv.getInt16(i * 2, true) / 32768;
        const f = ctx.createBufferSource();
        f.buffer = buf; f.connect(saidaComNivel(ctx));
        proximo = Math.max(proximo, ctx.currentTime + 0.05);
        f.start(proximo); proximo += buf.duration;
        fontes.add(f);
        f.onended = () => { fontes.delete(f); talvezFim(); };
      };
      (async () => {
        try {
          for (;;) {
            const { done, value } = await leitor.read();
            if (done || parado || g !== st.geracao) break;
            if (value?.length) tocarPedaco(value);
          }
        } catch { /* cancelado ou caiu: toca o que já chegou */ }
        acabou = true; talvezFim();
      })();
    });
  }
  // Áudio pronto (WAV/MP3) pelo AudioContext já liberado: no iOS um new Audio() fora de gesto não toca.
  async function tocarNoContexto(blob: Blob, g: number): Promise<boolean> {
    const ctx = ctxAudio;
    if (!ctx) return false;
    let buf: AudioBuffer;
    try { buf = await ctx.decodeAudioData(await blob.arrayBuffer()); } catch { return false; }
    if (g !== st.geracao) return true;
    await new Promise<void>((ok) => {
      const f = ctx.createBufferSource();
      f.buffer = buf; f.playbackRate.value = velocidade(); f.connect(saidaComNivel(ctx));
      let feito = false;
      const fim = () => { if (feito) return; feito = true; if (st.fluxo === parar) st.fluxo = null; ok(); };
      const parar = { parar() { try { f.stop(); } catch { /* já parou */ } fim(); } };
      st.fluxo = parar;
      f.onended = fim;
      f.start();
    });
    return true;
  }
  function tocarSistema(texto: string, g: number): Promise<void> {
    return new Promise((ok) => {
      if (!temSintese() || g !== st.geracao) return ok();
      const u = new SpeechSynthesisUtterance(texto);
      u.lang = 'pt-BR'; if (st.voz) u.voice = st.voz; u.rate = velocidade();
      if (personagem?.() === 'jorel') { u.pitch = 0.8; u.rate = Math.min(u.rate, 1); } // reserva local: mais grave e sem pressa
      u.onend = u.onerror = () => ok();
      speechSynthesis.speak(u);
    });
  }
  async function tocar(item: ItemFila, g: number) {
    if (st.piper) {
      if (st.fila[1]) audioPiper(st.fila[1]); // já gera a próxima frase enquanto esta toca
      const r = await audioPiper(item);
      if (g !== st.geracao) return;
      const tipo = r?.headers.get('content-type') || '';
      if (r && tipo.startsWith('audio/pcm')) {
        await tocarFluxo(r, Number(/rate=(\d+)/.exec(tipo)?.[1] || 24000), g);
        return;
      }
      const blob = r ? await r.blob().catch(() => null) : null;
      if (g !== st.geracao) return;
      if (blob && ctxAudio?.state === 'running' && await tocarNoContexto(blob, g)) return;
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
  // modo "por resposta": junta o que seria falado no turno e fala tudo de uma vez (com o aviso extra, se houver)
  function falarResposta(extra = '') {
    const t = `${st.resposta} ${extra}`.trim();
    st.resposta = '';
    if (t) falar(t);
  }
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
    st.fila = []; st.tocando = false; st.resposta = '';
    if (temSintese()) speechSynthesis.cancel();
    if (st.audio) { st.audio.pause(); st.audio = null; }
    if (st.fluxo) st.fluxo.parar();
    st.falando = false; desenhar();
  }
  function agendarEnvio(ms = PAUSA_ENVIO_MS) {
    clearTimeout(st.timer);
    if (!st.turnoAcabou && !st.forcarEnvio && !temPendencia()) return;
    st.timer = setTimeout(() => { if (entrada.value.trim()) mandar(); }, ms);
  }
  function aoTerminarFala() {
    st.falando = false; st.fimFala = Date.now(); desenhar();
    if (!st.conversa || st.taylorPc) return; // com a Taylor no PC, só "Taylor" reabre o microfone
    // espera o som acabar de sair da caixa antes de reabrir o microfone (com pendência aberta também: dá para decidir falando)
    const reabrir = () => st.turnoAcabou || temPendencia();
    if (reabrir()) setTimeout(() => { if (st.conversa && !st.falando && reabrir()) ouvir({ manterFala: true }); }, 700);
    // falou um trecho mas ainda está trabalhando: fecha o microfone (barulho em volta não vira mensagem)
    else if (!entrada.value.trim()) pararDeOuvir(true);
  }

  // ---------------------------------------------------------------- reação na hora e avisos de progresso
  let turnoSeq = 0;
  const avisosLigados = () => lerLS('vozAvisos') !== '0';
  function pararTurno() {
    if (st.turno) clearInterval(st.turno.timer);
    st.turno = null;
  }
  // a Taylor só preenche silêncio: nada tocando, nada na fila, a vez não é sua e o pedido segue vivo nesta conversa
  const silencio = () => !st.falando && !st.fila.length;
  const turnoVivo = (t: Turno) => vivo && st.turno === t && t.pendentes > 0 && !t.pausado && st.conversa && !vezDoUsuario()
    && (!t.sessao || t.sessao === sessaoId?.());
  async function pedirReacao(t: Turno, tipo: 'inicio' | 'progresso', extra: { contexto?: string; atividades?: string[] } = {}): Promise<string | null> {
    try {
      const r = await fetch('/api/voz/reagir', {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(7000),
        body: JSON.stringify({ pedido: t.pedido, tipo, ...extra }),
      });
      const j = await r.json().catch(() => ({}));
      return r.ok && typeof j.texto === 'string' && j.texto.trim() ? j.texto.trim() : null;
    } catch { return null; }
  }
  function aoPedido(texto: string) {
    if (!vivo || !st.conversa) return;
    st.turnoAcabou = false; // turno em andamento: o que você falar agora espera o fim (como no envio por voz)
    const pedido = String(texto || '').replace(/\s+/g, ' ').trim();
    if (!pedido || !avisosLigados()) return;
    const contexto = st.recentes[st.recentes.length - 1] || '';
    const pendentes = (st.turno?.pendentes || 0) + 1;
    pararTurno();
    const agora = Date.now();
    const t: Turno = { id: ++turnoSeq, sessao: sessaoId?.(), pedido, pendentes, inicio: agora, atividades: [], avisos: 0,
      ultimoAviso: 0, pausado: false, pedindo: true, timer: null };
    st.turno = t;
    t.timer = setInterval(() => { void verificarAviso(t); }, VERIFICAR_AVISO_MS);
    void (async () => {
      const escrito = await pedirReacao(t, 'inicio', { contexto });
      t.pedindo = false;
      // já falou algo desde o pedido (resposta rápida, trecho do motor local): a reação ficou velha
      if (!turnoVivo(t) || !silencio() || st.fimFala > t.inicio) return;
      t.ultimoAviso = Date.now();
      falar(escrito || REACOES_RESERVA[t.id % REACOES_RESERVA.length]);
    })();
  }
  function cancelarPedido() {
    const t = st.turno;
    if (!t) return;
    if (t.pendentes > 1) t.pendentes--; else pararTurno();
  }
  async function verificarAviso(t: Turno) {
    if (st.turno !== t) return clearInterval(t.timer);
    if (t.sessao && t.sessao !== sessaoId?.()) return pararTurno(); // trocou de conversa
    if (!st.gemini || t.pedindo || t.avisos >= AVISOS_MAX || !t.atividades.length) return;
    if (!turnoVivo(t) || !silencio() || entrada.value.trim()) return;
    const desde = Math.max(t.inicio, st.fimFala, t.ultimoAviso);
    if (Date.now() - desde < (t.avisos ? AVISO_INTERVALO_MS : AVISO_PRIMEIRO_MS)) return;
    const atividades = t.atividades; t.atividades = [];
    t.pedindo = true;
    const escrito = await pedirReacao(t, 'progresso', { atividades });
    t.pedindo = false;
    t.ultimoAviso = Date.now(); // falhou: espera o intervalo antes de tentar de novo
    if (!escrito || !turnoVivo(t) || !silencio() || entrada.value.trim()) return;
    t.avisos++;
    falar(escrito);
  }
  // evento da conversa -> linha curta para o Gemini contar o que está acontecendo
  function anotarAtividade(ev: any) {
    const t = st.turno;
    if (!t) return;
    let linha = '';
    if (ev.k === 'texto') linha = `O agente escreveu: ${limparParaFala(parteFalada(ev.texto)).slice(0, 200)}`;
    else if (ev.k === 'ferramenta' && ev.tipo !== 'oculta') {
      if (ev.tipo === 'plano') {
        try {
          const itens = JSON.parse(ev.detalhe || '[]');
          const agora = itens.find((i: any) => i?.status === 'in_progress') || itens.find((i: any) => i?.status === 'pending');
          if (agora?.texto) linha = `Plano: agora "${String(agora.texto).slice(0, 120)}" (${ev.resumo || ''} feitos)`;
        } catch { /* plano ilegível: ignora */ }
      } else {
        const nome = ev.tipo === 'agente' ? 'Chamou um agente' : String(ev.rotulo || ev.nome || 'Ação');
        linha = `${ev.pai ? '(subagente) ' : ''}${nome}${ev.resumo ? `: ${String(ev.resumo).slice(0, 140)}` : ''}`;
      }
    }
    if (!linha.trim()) return;
    t.atividades = [...t.atividades, linha].slice(-MAX_ATIVIDADES);
  }

  // ---------------------------------------------------------------- eventos da conversa atual
  function aoDelta(texto: string) {
    if (!lendo() || st.porResposta) return; // por resposta: espera o turno acabar
    if (texto.length < st.falado) st.falado = 0; // começou outro bloco
    let p;
    while ((p = proximoTrecho(texto, st.falado))) { falar(p.trecho); st.falado = p.ate; }
  }
  function aoEvento(ev: any) {
    if (st.turno) {
      if (ev.k === 'texto' || ev.k === 'ferramenta') { anotarAtividade(ev); st.turno.pausado = false; }
      else if (ev.k === 'pergunta' || ev.k === 'permissao') st.turno.pausado = true; // espera você: aviso não ajuda
      else if (ev.k === 'resposta') st.turno.pausado = false;
      else if (ev.k === 'fim') { if (--st.turno.pendentes <= 0) pararTurno(); }
    }
    if (ev.k === 'texto') {
      if (lendo()) {
        const falada = parteFalada(ev.texto);
        if (st.porResposta) { const t = limparParaFala(falada); if (t) st.resposta = `${st.resposta} ${t}`.trim(); }
        else falar(falada.slice(st.falado));
      }
      st.falado = 0;
    }
    // pergunta/permissão param o turno esperando você: fala o que juntou até aqui junto com o aviso
    if (ev.k === 'pergunta' && st.conversa) falarResposta('Tenho uma pergunta na tela pra você.');
    if (ev.k === 'permissao' && st.conversa) falarResposta('Preciso da sua permissão na tela.');
    if (ev.k === 'fim') {
      falarResposta();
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
  // "Taylor" vale com a mesma certeza (a do ouvinte) falando ou não. Se ela acabou de dizer o próprio nome, o ouvinte
  // pode estar pegando a caixa de som: aí só passa com certeza alta (a sua voz vem 0,85+; o eco costuma vir fraco).
  const CONF_ECO = 0.85;
  const exigeGesto = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent || '');
  const audioLiberado = () => !!ctxAudio && ctxAudio.state === 'running';
  // Garante a conversa por voz inteira (ver garantir-conversa.ts). Devolve o plano para quem chamou.
  function garantirConversa(): PlanoGarantir {
    const plano = planoGarantirConversa({ conversa: st.conversa, travada: st.travada, ouvindo: st.ouvindo, falando: st.falando, audioLiberado: audioLiberado(), exigeGesto: exigeGesto() });
    if (plano.ligar) { st.conversa = true; gravarLS('vozConversa', '1'); }
    if (plano.destravar) st.travada = false;
    if (plano.liberarAudio) liberarAudio();
    // iOS sem gesto: o som não toca; mostra o "toque para falar" já existente em vez de falhar calado
    if (plano.pedirToque && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('devarea:toque'));
    desenhar();
    return plano;
  }
  function taylor(acao: 'despertar' | 'nome' | 'parar', conf = 1) {
    if (!vivo) return;
    if (acao === 'despertar') {
      st.turnoAcabou = true; st.forcarEnvio = false;
      garantirConversa(); calar(); bip();
      ouvir({ manterFala: true });
      return;
    }
    // "Taylor"/"escuta" a qualquer momento: garante a conversa por voz na conversa aberta e passa a ouvir
    if (!st.conversa) {
      if (acao !== 'nome') return;
      garantirConversa(); bip();
    } else if (acao === 'nome' && st.travada) garantirConversa();
    // o ouvinte do PC também ouve a caixa de som: "Taylor" dito pela própria Taylor não pode calá-la
    const falouONome = /\b(taylor|escuta)\b/.test(normalizar(`${st.fila.map((f) => f.texto).join(' ')} ${st.recentes.slice(-1).join(' ')}`));
    if (acao === 'nome' && falouONome && (st.falando || Date.now() - st.fimFala < 2500) && conf < CONF_ECO) return;
    calar();
    if (acao === 'nome') { passarAVez(); descartarGravacao(); } // a próxima fala vai mesmo com o turno em andamento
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
    // quem desenha a voz fora dos botões (a presença do tema Taylor) escuta este evento
    if (typeof window !== 'undefined') {
      ultimoEstadoVoz = { ouvindo: st.ouvindo, falando: st.falando, conversa: st.conversa, ler: lendo(), vivo };
      window.dispatchEvent(new CustomEvent<EstadoVozPublico>('devarea:voz', { detail: ultimoEstadoVoz }));
    }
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
    pararDeOuvir(true); calar(); descartarGravacao(); pararTurno();
    st.microfone?.getTracks().forEach((t) => t.stop()); st.microfone = null;
    if (temSintese() && speechSynthesis.onvoiceschanged === escolherVoz) speechSynthesis.onvoiceschanged = null;
  }
  // fala uma frase avulsa (aviso do sistema) só se a conversa por voz está ligada
  function dizer(texto: string) { if (st.conversa) falar(texto); }
  return { dizer, aoEvento, aoDelta, calar, pararDeOuvir, ouvir, taylor, estado: st, emConversa: () => st.conversa, destruir, liberarAudio, garantirConversa, temReconhecimento: !!SR, aoPedido, cancelarPedido };
}
