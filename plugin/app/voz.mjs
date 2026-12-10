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
    return { piper, voz: mod ? path.basename(mod, '.onnx') : null, pasta: this.dir, taylor, motor: taylor ? 'taylor' : piper ? 'piper' : 'sistema' };
  }

  // texto -> wav (Buffer): Taylor (XTTS) se instalada; erro ou sem instalação cai no Piper
  async falar(texto) {
    if (this.taylor.instalada || this.motor) {
      const frases = prepararFala(texto);
      if (!frases.length) throw new Error('texto vazio');
      const arquivo = path.join(os.tmpdir(), `devarea-taylor-${crypto.randomBytes(6).toString('hex')}.wav`);
      try {
        await this.motorTaylor().enviar('falar', { frases, arquivo });
        return fs.readFileSync(arquivo);
      } catch { /* cai no Piper */ } finally { fs.rmSync(arquivo, { force: true }); }
    }
    return this.falarPiper(texto);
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
