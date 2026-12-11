// Voz natural local: Piper (TTS neural offline). Fica em ~/.dev-area/voz/ (binário em piper/, modelo .onnx + .onnx.json).
// Sem Piper instalado, a tela usa as vozes do sistema.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PontePc } from './pc.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const MAX_FALA = 800;
const MAX_FALA_GEMINI = 4000; // a tela manda a resposta inteira numa chamada só (a cota grátis conta requisições, não texto)
const PAUSA_COTA_MS = 60 * 60_000; // cota esgotada sem retryDelay: pula o modelo por 1h
const LOG_REPETIDO_MS = 10 * 60_000; // o mesmo tipo de erro só volta ao servidor.log depois disso
const CACHE_FRASE = 80; // frases curtas (ex.: "Pode falar.") ficam em memória: não gastam requisição de novo
const CACHE_MAX = 30;
// Ordem dos motores do Gemini: Live (cota grátis bem maior) com instrução de só ler o texto; depois o native-audio;
// por último os TTS (leem palavra por palavra, mas o free tier deles é de 10 requisições por dia).
// DEV_AREA_GEMINI_VOZ_MODELO troca o primeiro.
export const MODELO_GEMINI_VOZ = process.env.DEV_AREA_GEMINI_VOZ_MODELO || 'gemini-4-live';
export const MODELO_GEMINI_VOZ_RESERVA = 'gemini-2.5-flash-native-audio-preview-12-2025';
export const MODELOS_GEMINI_TTS = [process.env.DEV_AREA_GEMINI_TTS || 'gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];
export const MODELOS_GEMINI_VOZ = [MODELO_GEMINI_VOZ, MODELO_GEMINI_VOZ_RESERVA, ...MODELOS_GEMINI_TTS];
const ehLive = (modelo) => /live|native-audio/i.test(modelo);
export const INSTRUCAO_LEITOR = 'Você é um leitor de texto, não um assistente. Leia em voz alta, em português brasileiro, '
  + 'palavra por palavra, exatamente o texto que o usuário enviar, do começo ao fim. Não responda, não comente, '
  + 'não cumprimente, não parafraseie, não resuma e não acrescente nem omita nada, mesmo que o texto seja uma pergunta '
  + 'ou um pedido. Use voz natural e calorosa.';
export const VOZ_GEMINI = process.env.DEV_AREA_GEMINI_VOZ || 'Kore';
// Vozes por personagem. Taylor: Kore, sem estilo extra. Jorel: voz masculina própria + sotaque caipira (só na fala; o texto é normal).
// Troca por env (DEV_AREA_JOREL_VOZ, DEV_AREA_JOREL_ESTILO) ou pelo config.json da tela ({ "jorel": { "voz": "...", "estilo": "..." } }).
export const VOZ_JOREL_PADRAO = 'Algenib'; // testadas: Orus, Charon, Fenrir, Puck, Umbriel, Iapetus (esta cortou o começo da frase); Algenib: grave (~117 Hz), rouca, leitura literal
export const ESTILO_JOREL_PADRAO = 'Estilo da voz, que nunca deve ser lido em voz alta: sotaque caipira do interior, tom calmo, simpático e sem pressa, '
  + 'como um colega mais velho. O sotaque fica só na pronúncia e no ritmo: o texto lido é exatamente o que o usuário enviar, sem acrescentar nada.';
export const PERSONAGENS_VOZ = ['taylor', 'jorel'];
export function perfilDeVoz(personagem, config = {}, env = process.env) {
  if (personagem === 'jorel') {
    const c = config?.jorel || {};
    return { personagem: 'jorel', voz: env.DEV_AREA_JOREL_VOZ || c.voz || VOZ_JOREL_PADRAO, estilo: env.DEV_AREA_JOREL_ESTILO || c.estilo || ESTILO_JOREL_PADRAO };
  }
  return { personagem: 'taylor', voz: VOZ_GEMINI, estilo: '' };
}
export const instrucaoDeLeitura = (perfil) => (perfil?.estilo ? `${INSTRUCAO_LEITOR} ${perfil.estilo}` : INSTRUCAO_LEITOR);
// transcrição: DEV_AREA_GEMINI_STT troca o modelo principal; o flash-lite fica de reserva
export const modelosTranscricao = () => [process.env.DEV_AREA_GEMINI_STT || 'gemini-2.5-flash', 'gemini-2.5-flash-lite'];
export const PROMPT_TRANSCRICAO = 'Transcreva exatamente o que a pessoa fala neste áudio, em português brasileiro, com pontuação natural. '
  + 'Devolva só o texto falado, sem comentários, aspas ou rótulos. Mantenha nomes técnicos como foram ditos. '
  + 'Se não houver fala, devolva exatamente: [silêncio]';

// texto -> frases prontas para o XTTS: sem pontuação final que ele "lê" (mantém ? e !), máx. 800 caracteres no total
export function prepararFala(texto) {
  const limpo = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, MAX_FALA);
  return limpo.split(/(?<=[.!?…])\s+/).map((f) => f.trim().replace(/[.…,;:]+$/, '').trim()).filter(Boolean);
}

// pastas da voz da Taylor dentro de <area>/voz/taylor
export function caminhosTaylor(area) {
  const dir = path.join(area, 'voz', 'taylor');
  const python = process.platform === 'win32' ? path.join(dir, '.venv', 'Scripts', 'python.exe') : path.join(dir, '.venv', 'bin', 'python');
  const ref = path.join(dir, 'referencia.wav');
  const vosk = path.join(dir, 'vosk', 'vosk-model-small-pt-0.3');
  return { dir, python, ref, vosk, instalada: fs.existsSync(python) && fs.existsSync(ref) };
}

// Reação rápida da Taylor: enquanto o Claude trabalha, um modelo de texto rápido do Gemini escreve uma frase curta
// ("Beleza, vou olhar o código e já te falo") que a tela fala pela voz de sempre. DEV_AREA_GEMINI_REACAO troca o primeiro.
export const modelosReacao = () => [process.env.DEV_AREA_GEMINI_REACAO || 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
const MAX_REACAO = 240;
const MAX_PEDIDO = 1500;
const MAX_ATIVIDADES = 10;
export const INSTRUCAO_REACAO = 'Você é a Taylor, assistente de voz. Quem faz o trabalho de verdade é outro agente, que já começou '
  + 'a trabalhar no pedido do usuário enquanto você fala. Seu papel é só dar um retorno curto e natural, falado, em português do '
  + 'Brasil, para o usuário não ficar no silêncio. Regras: uma ou duas frases curtas, no máximo umas 25 palavras; tom de conversa, '
  + 'caloroso e direto; diga que entendeu e o que vai fazer primeiro. Nunca dê a resposta, nunca invente resultados, fatos, números, '
  + 'nomes de arquivo ou prazos e nunca diga que já terminou. Não faça perguntas. Se o pedido for uma pergunta simples, algo como '
  + '"Deixa eu ver." basta. Sem markdown, listas, emojis, aspas, caminhos ou comandos.';
export const INSTRUCAO_PROGRESSO = 'Você é a Taylor, assistente de voz. Outro agente está trabalhando no pedido do usuário e ainda não '
  + 'terminou. Você recebe o pedido e o que o agente fez desde o último aviso. Dê um aviso falado bem curto, em português do Brasil, '
  + 'dizendo em linguagem simples o que está acontecendo agora (por exemplo "Tô rodando os testes agora." ou "Achei onde mexer, '
  + 'agora tô ajustando."). Regras: uma frase, no máximo umas 15 palavras; no presente; sem caminhos de arquivo, comandos, nomes '
  + 'de ferramentas, números de linha ou detalhes técnicos; não invente nada que não esteja nas atividades; nunca diga que '
  + 'terminou; não faça perguntas; sem markdown, emojis ou aspas.';

// texto do modelo -> frase pronta para falar: uma linha, sem markdown/aspas/rótulos, cortada no fim da última frase que cabe
export function limparReacao(texto) {
  let t = String(texto || '').replace(/```[\s\S]*?```/g, ' ').replace(/[*_`#>~|]/g, '').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(taylor|resposta|aviso)\s*:\s*/i, '').replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  if (t.length > MAX_REACAO) {
    const corte = t.slice(0, MAX_REACAO);
    const fim = Math.max(corte.lastIndexOf('. '), corte.lastIndexOf('! '), corte.lastIndexOf('? '));
    t = fim > 20 ? corte.slice(0, fim + 1) : `${corte.replace(/\s+\S*$/, '')}…`;
  }
  return t;
}

export const NOTA_VOZ = `(Modo voz: seu nome aqui é Taylor. No modo voz não use AskUserQuestion: pergunte falando, uma pergunta por vez, já com a sua recomendação. O usuário está falando com você por voz, a mensagem é uma transcrição (pode ter erros de reconhecimento; interprete pelo contexto) e ele vai OUVIR sua resposta. Responda como numa conversa falada: comece direto, frases curtas e naturais, em geral 1 a 3 frases; sem markdown, listas, tabelas, emojis, caminhos ou código no trecho falado. Se precisar mostrar código, comandos, listas ou detalhes, escreva depois de uma linha contendo só "---": essa parte aparece só na tela e não é lida.)`;

// erro do Gemini -> { cota, ms, resumo }: cota = 429/RESOURCE_EXHAUSTED/"quota"; ms = retryDelay (se veio)
export function analisarErroGemini(e) {
  const msg = String(e?.message || e || '');
  const cota = e?.status === 429 || e?.codigo === 'RESOURCE_EXHAUSTED' || /quota|RESOURCE_EXHAUSTED|rate.?limit/i.test(msg);
  let ms = null;
  const d = /^(\d+(?:\.\d+)?)s$/.exec(String(e?.retryDelay || ''));
  if (d) ms = Math.round(Number(d[1]) * 1000);
  else { const m = /retry in ([\d.]+)\s*s/i.exec(msg); if (m) ms = Math.round(Number(m[1]) * 1000); }
  const diaria = /per.?day|PerDay|limit: \d+, model/i.test(msg) || /PerDay/i.test(String(e?.quotaId || ''));
  const resumo = cota ? `cota${diaria ? ' diária' : ''} esgotada`
    : msg.replace(/AIza[\w-]+/g, '***').replace(/\s+/g, ' ').trim().slice(0, 120) || 'erro desconhecido';
  return { cota, ms, resumo };
}
const horaMinuto = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export class Voz {
  constructor(area, { motor, log = (m) => console.error(m), agora = () => Date.now(), config = () => ({}) } = {}) {
    this.config = config; // () => config.json da tela (voz do Jorel)
    this.dir = path.join(area, 'voz');
    this.taylor = caminhosTaylor(area);
    this.motor = motor || null;
    this.log = log; this.agora = agora;
    this.pausas = new Map(); // modelo -> { ate, resumo }: cota esgotada, não tenta até lá
    this.pausasReacao = new Map(); // idem, para os modelos de texto da reação (não contam como "voz sem cota")
    this.logados = new Map(); // "modelo|resumo" -> quando logou
    this.cache = new Map(); // texto curto -> PCM
  }

  modelosGemini() {
    const agora = this.agora();
    return MODELOS_GEMINI_VOZ.filter((m) => !((this.pausas.get(m)?.ate || 0) > agora));
  }

  // todos os modelos sem cota: até quando (ms) ou null
  geminiSemCotaAte() {
    if (!process.env.GEMINI_API_KEY || this.modelosGemini().length) return null;
    return Math.min(...[...this.pausas.values()].map((p) => p.ate));
  }

  // registra a falha no servidor.log (uma vez por tipo a cada LOG_REPETIDO_MS) e, se for cota, pausa o modelo
  falhaGemini(modelo, e, pausas = this.pausas) {
    const { cota, ms, resumo } = analisarErroGemini(e);
    const agora = this.agora();
    let texto = resumo;
    if (cota) {
      const ate = agora + (ms || PAUSA_COTA_MS);
      pausas.set(modelo, { ate, resumo });
      texto += `, volta às ${horaMinuto(ate)}`;
    }
    const chave = `${modelo}|${resumo}`;
    if (agora - (this.logados.get(chave) ?? -Infinity) < LOG_REPETIDO_MS) return;
    this.logados.set(chave, agora);
    try { this.log(`voz: Gemini ${modelo} falhou: ${texto}`); } catch { /* log nunca derruba a voz */ }
  }

  // tenta cada modelo Gemini com cota; devolve o resultado do primeiro que der certo ou null
  async comGemini(fn) {
    for (const modelo of this.modelosGemini()) {
      try { return await fn(modelo); } catch (e) { this.falhaGemini(modelo, e); }
    }
    return null;
  }

  motorTaylor() {
    if (!this.motor) {
      const { python, ref } = this.taylor;
      this.motor = new PontePc({ comando: [python, path.join(AQUI, 'voz', 'taylor.py'), '--ref', ref], timeoutMs: 120_000, ociosoMs: 4 * 60 * 60_000, prontoMs: 180_000 });
    }
    return this.motor;
  }

  // sobe o XTTS em segundo plano (a 1ª carga leva até ~1 min): a primeira fala já sai rápido
  aquecer() {
    if (!this.taylor.instalada && !this.motor) return Promise.resolve(false);
    return this.motorTaylor().enviar('ping').then(() => true, () => false);
  }

  fechar() { this.motor?.fechar(); }

  binario() {
    const nomes = process.platform === 'win32' ? ['piper.exe'] : ['piper'];
    for (const n of nomes) {
      for (const c of [path.join(this.dir, 'piper', n), path.join(this.dir, n)]) if (fs.existsSync(c)) return c;
    }
    return null;
  }

  modelo() {
    try {
      const onnx = fs.readdirSync(this.dir).filter((f) => f.endsWith('.onnx') && fs.existsSync(path.join(this.dir, `${f}.json`)));
      const pt = onnx.find((f) => /^pt_BR/i.test(f)) || onnx[0];
      return pt ? path.join(this.dir, pt) : null;
    } catch { return null; }
  }

  estado() {
    const bin = this.binario(); const mod = this.modelo();
    const piper = !!(bin && mod);
    const taylor = this.taylor.instalada;
    const gemini = !!process.env.GEMINI_API_KEY;
    const semCota = this.geminiSemCotaAte();
    const geminiSemCotaAte = semCota ? new Date(semCota).toISOString() : null;
    const motor = gemini && !semCota ? 'gemini' : taylor ? 'taylor' : piper ? 'piper' : 'sistema';
    return { piper, gemini, transcricao: gemini, voz: mod ? path.basename(mod, '.onnx') : null, pasta: this.dir, taylor, motor, geminiSemCotaAte };
  }

  // texto -> fluxo de PCM 16 bits mono 24 kHz (Live ou TTS, conforme o modelo), entregue conforme chega.
  perfil(personagem) {
    let cfg = {}; try { cfg = this.config() || {}; } catch { /* sem config */ }
    return perfilDeVoz(personagem, cfg);
  }

  fluxoGemini(texto, modelo, op = {}) {
    const o = { ...op, perfil: op.perfil || this.perfil(op.voz) };
    return ehLive(modelo) ? this.fluxoLive(texto, modelo, o) : this.fluxoTts(texto, modelo, o);
  }

  // texto -> fluxo de PCM 16 bits mono 24 kHz pelo Gemini Live (WebSocket), entregue conforme chega. Uma conexão por
  // fala; a instrução de sistema manda só ler o texto. aoTranscrever recebe a transcrição do áudio gerado (se vier).
  // Resolve no primeiro pedaço de áudio; erro antes dele rejeita (para tentar o próximo modelo), depois só encerra o fluxo.
  fluxoLive(texto, modelo, { WebSocket: WS = globalThis.WebSocket, aoTranscrever, perfil = perfilDeVoz('taylor') } = {}) {
    if (typeof WS === 'undefined') return Promise.reject(new Error('WebSocket indisponível neste Node'));
    const chave = process.env.GEMINI_API_KEY;
    if (!chave) return Promise.reject(new Error('GEMINI_API_KEY não configurada'));
    return new Promise((resolve, reject) => {
      const ws = new WS(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(chave)}`);
      let pronto = false; let controle = null; let finalizado = false; let sobra = null; let transcricao = '';
      // 25 s até o primeiro áudio; depois o prazo reinicia a cada pedaço
      let timer = setTimeout(() => terminar(new Error('tempo esgotado no Gemini')), 25_000);
      const vivo = () => { clearTimeout(timer); timer = setTimeout(() => terminar(), 25_000); };
      const terminar = (erro) => {
        if (finalizado) return;
        finalizado = true; clearTimeout(timer);
        try { ws.close(); } catch { /* conexão já fechou */ }
        if (transcricao) { try { aoTranscrever?.(transcricao.trim()); } catch { /* só informativo */ } }
        if (!controle) return reject(erro || new Error('Gemini não gerou áudio'));
        try { controle.close(); } catch { /* leitor já cancelou */ }
      };
      const empurrar = (buf) => {
        if (sobra) { buf = Buffer.concat([sobra, buf]); sobra = null; }
        if (buf.length % 2) { sobra = buf.subarray(buf.length - 1); buf = buf.subarray(0, buf.length - 1); } // amostra inteira
        if (!buf.length) return;
        vivo();
        if (controle) { try { controle.enqueue(new Uint8Array(buf)); } catch { terminar(); } return; }
        resolve(new ReadableStream({
          start(c) { controle = c; c.enqueue(new Uint8Array(buf)); },
          cancel() { terminar(); },
        }));
      };
      ws.addEventListener('error', () => terminar(new Error('falha de conexão com o Gemini')));
      // erro de cota/modelo chega no motivo do fechamento (código 1011/1008)
      ws.addEventListener('close', (ev) => terminar(controle ? null : erroGemini({ message: ev?.reason || 'Gemini encerrou sem devolver áudio', code: /quota|exhausted/i.test(ev?.reason || '') ? 429 : undefined })));
      ws.addEventListener('open', () => ws.send(JSON.stringify({ setup: {
        model: `models/${modelo}`,
        generationConfig: { responseModalities: ['AUDIO'], temperature: 0.1, speechConfig: { languageCode: 'pt-BR', voiceConfig: { prebuiltVoiceConfig: { voiceName: perfil.voz } } } },
        systemInstruction: { parts: [{ text: instrucaoDeLeitura(perfil) }] },
        outputAudioTranscription: {},
      } })));
      ws.addEventListener('message', async (ev) => {
        try {
          const bruto = typeof ev.data === 'string' ? ev.data
            : typeof ev.data?.text === 'function' ? await ev.data.text()
              : Buffer.from(ev.data).toString('utf8');
          const msg = JSON.parse(bruto);
          if (msg.error) return terminar(erroGemini(msg.error));
          if (msg.setupComplete && !pronto) {
            pronto = true;
            ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: `Leia exatamente:\n${String(texto)}` }] }], turnComplete: true } }));
          }
          if (msg.serverContent?.outputTranscription?.text) transcricao += msg.serverContent.outputTranscription.text;
          for (const part of msg.serverContent?.modelTurn?.parts || []) {
            if (part.inlineData?.data) empurrar(Buffer.from(part.inlineData.data, 'base64'));
          }
          if (msg.serverContent?.turnComplete) terminar(controle ? null : new Error('Gemini não gerou áudio'));
        } catch (e) { terminar(e); }
      });
    });
  }

  // texto -> fluxo de PCM 16 bits mono 24 kHz pelo TTS do Gemini (streamGenerateContent em SSE).
  async fluxoTts(texto, modelo, { fetch: buscar = globalThis.fetch, perfil = perfilDeVoz('taylor') } = {}) {
    const chave = process.env.GEMINI_API_KEY;
    if (!chave) throw new Error('GEMINI_API_KEY não configurada');
    const abortar = new AbortController();
    // 25 s até o primeiro áudio; depois o prazo reinicia a cada pedaço (resposta inteira pode levar mais que isso)
    let timer = setTimeout(() => abortar.abort(), 25_000);
    const vivo = () => { clearTimeout(timer); timer = setTimeout(() => abortar.abort(), 25_000); };
    const r = await buscar(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:streamGenerateContent?alt=sse`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': chave }, signal: abortar.signal,
      body: JSON.stringify({ contents: [{ parts: [{ text: perfil.estilo ? `${perfil.estilo}

${String(texto)}` : String(texto) }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: perfil.voz } } } } }),
    }).catch((e) => { clearTimeout(timer); throw e; });
    if (!r.ok || !r.body) {
      clearTimeout(timer);
      const j = await r.json().catch(() => ({}));
      throw erroGemini(j?.error, r.status);
    }
    const leitor = r.body.getReader();
    const dec = new TextDecoder();
    let buf = ''; let sobra = null; let terminou = false;
    const fim = () => { terminou = true; clearTimeout(timer); };
    // próximo pedaço de PCM (amostras inteiras) ou null no fim
    const pendentes = [];
    async function proximo() {
      while (!pendentes.length) {
        if (terminou) return null;
        const { done, value } = await leitor.read();
        if (done) { fim(); return null; }
        if (!terminou) vivo();
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!l.startsWith('data:')) continue;
          let msg; try { msg = JSON.parse(l.slice(5)); } catch { continue; }
          if (msg.error) throw erroGemini(msg.error);
          for (const p of msg.candidates?.[0]?.content?.parts || []) {
            if (!p.inlineData?.data) continue;
            let b = Buffer.from(p.inlineData.data, 'base64');
            if (sobra) { b = Buffer.concat([sobra, b]); sobra = null; }
            if (b.length % 2) { sobra = b.subarray(b.length - 1); b = b.subarray(0, b.length - 1); }
            if (b.length) pendentes.push(new Uint8Array(b));
          }
        }
      }
      return pendentes.shift();
    }
    let primeiro;
    try { primeiro = await proximo(); } catch (e) { fim(); leitor.cancel().catch(() => {}); throw e; }
    if (!primeiro) throw new Error('Gemini não gerou áudio');
    return new ReadableStream({
      start(c) { c.enqueue(primeiro); },
      async pull(c) {
        try { const p = await proximo(); if (p) c.enqueue(p); else c.close(); } catch { fim(); c.close(); }
      },
      cancel() { fim(); leitor.cancel().catch(() => {}); abortar.abort(); },
    });
  }

  // texto -> fluxo de PCM (24 kHz) pelo primeiro modelo Gemini que responder; sem Gemini (ou todos falharam/sem cota): null
  async falarFluxo(texto, op = {}) {
    const limpo = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, MAX_FALA_GEMINI);
    if (!limpo || !process.env.GEMINI_API_KEY) return null;
    const chaveCache = `${op.voz === 'jorel' ? 'jorel' : 'taylor'}|${limpo}`;
    const guardado = this.cache.get(chaveCache);
    if (guardado) return new ReadableStream({ start(c) { c.enqueue(new Uint8Array(guardado)); c.close(); } });
    const fluxo = await this.comGemini((modelo) => this.fluxoGemini(limpo, modelo, op));
    if (!fluxo || limpo.length > CACHE_FRASE) return fluxo;
    // frase curta: guarda o áudio inteiro quando terminar de chegar
    const pedacos = []; const cache = this.cache;
    return fluxo.pipeThrough(new TransformStream({
      transform(p, c) { pedacos.push(Buffer.from(p)); c.enqueue(p); },
      flush() {
        if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
        cache.set(chaveCache, Buffer.concat(pedacos));
      },
    }));
  }

  async falarGemini(texto, modelo, op = {}) {
    const fluxo = await this.fluxoGemini(texto, modelo, op);
    const pedacos = [];
    for await (const p of fluxo) pedacos.push(Buffer.from(p));
    const pcm = Buffer.concat(pedacos);
    if (!pcm.length) throw new Error('Gemini devolveu áudio vazio');
    return wavPcm(pcm, 24_000);
  }

  // áudio gravado (webm/ogg/wav) -> texto em pt-BR pelo Gemini; a tela usa no lugar do reconhecimento do navegador
  async transcrever(audio, mime = 'audio/webm', { fetch: buscar = globalThis.fetch } = {}) {
    const chave = process.env.GEMINI_API_KEY;
    if (!chave) throw new Error('GEMINI_API_KEY não configurada');
    if (!audio?.length) throw new Error('áudio vazio');
    const corpo = {
      contents: [{ role: 'user', parts: [
        { inline_data: { mime_type: String(mime).split(';')[0] || 'audio/webm', data: Buffer.from(audio).toString('base64') } },
        { text: PROMPT_TRANSCRICAO },
      ] }],
      generationConfig: { temperature: 0 },
    };
    let ultimo;
    for (const modelo of modelosTranscricao()) {
      try {
        const r = await buscar(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': chave },
          body: JSON.stringify(corpo), signal: AbortSignal.timeout(15_000),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error?.message || `Gemini respondeu ${r.status}`);
        const texto = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').replace(/\s+/g, ' ').trim();
        return texto === '[silêncio]' ? '' : texto;
      } catch (e) { ultimo = e; }
    }
    throw ultimo || new Error('transcrição falhou');
  }

  // Reação rápida (texto curto para falar) enquanto o agente trabalha. tipo 'inicio': logo que o pedido chega;
  // 'progresso': de tempos em tempos, a partir das atividades novas do agente. Sem Gemini, sem cota ou com erro: null
  // (a tela decide o que fazer). Nunca lança: a reação é um extra e não pode atrapalhar o pedido.
  async reagir({ pedido, tipo = 'inicio', atividades = [], contexto = '' } = {}, { fetch: buscar = globalThis.fetch, timeoutMs = 6000 } = {}) {
    const chave = process.env.GEMINI_API_KEY;
    const textoPedido = String(pedido || '').replace(/\s+/g, ' ').trim().slice(0, MAX_PEDIDO);
    if (!chave || !textoPedido) return null;
    const progresso = tipo === 'progresso';
    const lista = (Array.isArray(atividades) ? atividades : []).map((a) => String(a || '').replace(/\s+/g, ' ').trim().slice(0, 200))
      .filter(Boolean).slice(-MAX_ATIVIDADES);
    if (progresso && !lista.length) return null;
    const partes = [`Pedido do usuário: ${textoPedido}`];
    const ctx = String(contexto || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    if (ctx) partes.push(`Última coisa que você (Taylor) falou antes do pedido: ${ctx}`);
    if (progresso) partes.push(`O que o agente fez desde o último aviso:\n${lista.map((a) => `- ${a}`).join('\n')}`);
    const corpo = {
      systemInstruction: { parts: [{ text: progresso ? INSTRUCAO_PROGRESSO : INSTRUCAO_REACAO }] },
      contents: [{ role: 'user', parts: [{ text: partes.join('\n\n') }] }],
      generationConfig: { temperature: 0.6, maxOutputTokens: 512 },
    };
    const agora = this.agora();
    for (const modelo of modelosReacao()) {
      if ((this.pausasReacao.get(modelo)?.ate || 0) > agora) continue;
      try {
        const r = await buscar(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': chave },
          body: JSON.stringify(corpo), signal: AbortSignal.timeout(timeoutMs),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw erroGemini(j?.error, r.status);
        const bruto = (j.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
        const texto = limparReacao(bruto);
        if (texto) return texto;
        throw new Error('Gemini devolveu reação vazia');
      } catch (e) { this.falhaGemini(modelo, e, this.pausasReacao); }
    }
    return null;
  }

  async falar(texto, { voz } = {}) {
    const limpo = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, MAX_FALA);
    if (!limpo) throw new Error('texto vazio');
    if (process.env.GEMINI_API_KEY) {
      const wav = await this.comGemini((modelo) => this.falarGemini(limpo, modelo, { voz }));
      if (wav) return wav;
    }
    if (voz !== 'jorel' && (this.taylor.instalada || this.motor)) { // a voz clonada é da Taylor: o Jorel cai direto no Piper
      const frases = prepararFala(limpo);
      if (!frases.length) throw new Error('texto vazio');
      const arquivo = path.join(os.tmpdir(), `devarea-taylor-${crypto.randomBytes(6).toString('hex')}.wav`);
      try {
        await this.motorTaylor().enviar('falar', { frases, arquivo });
        return fs.readFileSync(arquivo);
      } catch { /* cai no Piper */ } finally { fs.rmSync(arquivo, { force: true }); }
    }
    return this.falarPiper(limpo);
  }

  falarPiper(texto) {
    const bin = this.binario(); const mod = this.modelo();
    if (!bin || !mod) return Promise.reject(new Error('Piper não instalado'));
    const limpo = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 800);
    if (!limpo) return Promise.reject(new Error('texto vazio'));
    const saida = path.join(os.tmpdir(), `devarea-voz-${crypto.randomBytes(6).toString('hex')}.wav`);
    return new Promise((ok, falha) => {
      const p = spawn(bin, ['--model', mod, '--output_file', saida], { cwd: path.dirname(bin), windowsHide: true });
      let erro = '';
      p.stderr.on('data', (d) => { erro += d; });
      const t = setTimeout(() => p.kill(), 30_000);
      p.on('error', (e) => { clearTimeout(t); falha(e); });
      p.on('close', (cod) => {
        clearTimeout(t);
        try {
          if (cod !== 0) throw new Error(`piper saiu com ${cod}: ${erro.slice(-300)}`);
          ok(fs.readFileSync(saida));
        } catch (e) { falha(e); } finally { fs.rmSync(saida, { force: true }); }
      });
      p.stdin.end(`${limpo}\n`);
    });
  }
}

// erro da API do Gemini -> Error com status, código e retryDelay (para decidir se é cota e quanto esperar)
function erroGemini(erro, status) {
  const e = new Error(erro?.message || (status ? `Gemini respondeu ${status}` : 'erro no TTS do Gemini'));
  e.status = erro?.code || status;
  e.codigo = erro?.status;
  for (const d of erro?.details || []) {
    if (d?.retryDelay) e.retryDelay = d.retryDelay;
    for (const v of d?.violations || []) if (v?.quotaId) e.quotaId = v.quotaId;
  }
  return e;
}

function wavPcm(pcm, taxa) {
  const wav = Buffer.alloc(44 + pcm.length);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + pcm.length, 4); wav.write('WAVE', 8);
  wav.write('fmt ', 12); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22); wav.writeUInt32LE(taxa, 24); wav.writeUInt32LE(taxa * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(pcm.length, 40);
  pcm.copy(wav, 44);
  return wav;
}
