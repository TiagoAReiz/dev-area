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
export const MODELO_GEMINI_VOZ = 'gemini-4-live';
export const MODELO_GEMINI_VOZ_RESERVA = 'gemini-2.5-flash-native-audio-preview-12-2025';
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

export const NOTA_VOZ = `(Modo voz: seu nome aqui é Taylor. No modo voz não use AskUserQuestion: pergunte falando, uma pergunta por vez, já com a sua recomendação. O usuário está falando com você por voz, a mensagem é uma transcrição (pode ter erros de reconhecimento; interprete pelo contexto) e ele vai OUVIR sua resposta. Responda como numa conversa falada: comece direto, frases curtas e naturais, em geral 1 a 3 frases; sem markdown, listas, tabelas, emojis, caminhos ou código no trecho falado. Se precisar mostrar código, comandos, listas ou detalhes, escreva depois de uma linha contendo só "---": essa parte aparece só na tela e não é lida.)`;

export class Voz {
  constructor(area, { motor } = {}) {
    this.dir = path.join(area, 'voz');
    this.taylor = caminhosTaylor(area);
    this.motor = motor || null;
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
    return { piper, gemini, transcricao: gemini, voz: mod ? path.basename(mod, '.onnx') : null, pasta: this.dir, taylor, motor: gemini ? 'gemini' : taylor ? 'taylor' : piper ? 'piper' : 'sistema' };
  }

  // texto -> fluxo de PCM 16 bits mono 24 kHz pelo Gemini Live, entregue conforme chega (o Live gera em tempo real:
  // esperar a frase inteira custava a duração do áudio + a latência). Resolve no primeiro pedaço de áudio; erro antes
  // dele rejeita (para tentar o próximo modelo), erro depois só encerra o fluxo.
  fluxoGemini(texto, modelo) {
    if (typeof WebSocket === 'undefined') return Promise.reject(new Error('WebSocket indisponível neste Node'));
    const chave = process.env.GEMINI_API_KEY;
    if (!chave) return Promise.reject(new Error('GEMINI_API_KEY não configurada'));
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(chave)}`);
      let pronto = false; let controle = null; let finalizado = false; let sobra = null;
      const timer = setTimeout(() => terminar(new Error('tempo esgotado no Gemini')), 25_000);
      const terminar = (erro) => {
        if (finalizado) return;
        finalizado = true; clearTimeout(timer);
        try { ws.close(); } catch { /* conexão já fechou */ }
        if (!controle) return reject(erro || new Error('Gemini não gerou áudio'));
        try { controle.close(); } catch { /* leitor já cancelou */ }
      };
      const empurrar = (buf) => {
        if (sobra) { buf = Buffer.concat([sobra, buf]); sobra = null; }
        if (buf.length % 2) { sobra = buf.subarray(buf.length - 1); buf = buf.subarray(0, buf.length - 1); } // amostra inteira
        if (!buf.length) return;
        if (controle) { try { controle.enqueue(new Uint8Array(buf)); } catch { terminar(); } return; }
        resolve(new ReadableStream({
          start(c) { controle = c; c.enqueue(new Uint8Array(buf)); },
          cancel() { terminar(); },
        }));
      };
      ws.addEventListener('error', () => terminar(new Error('falha de conexão com o Gemini')));
      ws.addEventListener('close', () => terminar(controle ? null : new Error('Gemini encerrou sem devolver áudio')));
      ws.addEventListener('open', () => ws.send(JSON.stringify({ setup: {
        model: `models/${modelo}`,
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { languageCode: 'pt-BR' } },
        systemInstruction: { parts: [{ text: 'Fale em português brasileiro exatamente o texto recebido, sem acrescentar nem omitir conteúdo. Use voz natural, calorosa e conversacional.' }] },
      } })));
      ws.addEventListener('message', async (ev) => {
        try {
          const bruto = typeof ev.data === 'string' ? ev.data
            : typeof ev.data?.text === 'function' ? await ev.data.text()
              : Buffer.from(ev.data).toString('utf8');
          const msg = JSON.parse(bruto);
          if (msg.error) return terminar(new Error(msg.error.message || 'erro na API Gemini Live'));
          if (msg.setupComplete && !pronto) {
            pronto = true;
            ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: String(texto) }] }], turnComplete: true } }));
          }
          for (const part of msg.serverContent?.modelTurn?.parts || []) {
            if (part.inlineData?.data) empurrar(Buffer.from(part.inlineData.data, 'base64'));
          }
          if (msg.serverContent?.turnComplete) terminar(controle ? null : new Error('Gemini não gerou áudio'));
        } catch (e) { terminar(e); }
      });
    });
  }

  // texto -> fluxo de PCM (24 kHz) pelo primeiro modelo Gemini que responder; sem Gemini (ou todos falharam): null
  async falarFluxo(texto) {
    const limpo = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, MAX_FALA);
    if (!limpo || !process.env.GEMINI_API_KEY) return null;
    for (const modelo of [MODELO_GEMINI_VOZ, MODELO_GEMINI_VOZ_RESERVA]) {
      try { return await this.fluxoGemini(limpo, modelo); } catch { /* tenta o próximo */ }
    }
    return null;
  }

  async falarGemini(texto, modelo) {
    const fluxo = await this.fluxoGemini(texto, modelo);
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

  async falar(texto) {
    const limpo = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, MAX_FALA);
    if (!limpo) throw new Error('texto vazio');
    if (process.env.GEMINI_API_KEY) {
      for (const modelo of [MODELO_GEMINI_VOZ, MODELO_GEMINI_VOZ_RESERVA]) {
        try { return await this.falarGemini(limpo, modelo); } catch { /* usa o próximo motor disponível */ }
      }
    }
    if (this.taylor.instalada || this.motor) {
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

function wavPcm(pcm, taxa) {
  const wav = Buffer.alloc(44 + pcm.length);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + pcm.length, 4); wav.write('WAVE', 8);
  wav.write('fmt ', 12); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22); wav.writeUInt32LE(taxa, 24); wav.writeUInt32LE(taxa * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(pcm.length, 40);
  pcm.copy(wav, 44);
  return wav;
}
