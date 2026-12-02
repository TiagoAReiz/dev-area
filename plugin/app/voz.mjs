// Voz natural local: Piper (TTS neural offline). Fica em ~/.dev-area/voz/ (binário em piper/, modelo .onnx + .onnx.json).
// Sem Piper instalado, a tela usa as vozes do sistema.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

export const NOTA_VOZ = `(Modo voz: o usuário está falando com você por voz, a mensagem é uma transcrição (pode ter erros de reconhecimento; interprete pelo contexto) e ele vai OUVIR sua resposta. Responda como numa conversa falada: comece direto, frases curtas e naturais, em geral 1 a 3 frases; sem markdown, listas, tabelas, emojis, caminhos ou código no trecho falado. Se precisar mostrar código, comandos, listas ou detalhes, escreva depois de uma linha contendo só "---": essa parte aparece só na tela e não é lida.)`;

export class Voz {
  constructor(area) { this.dir = path.join(area, 'voz'); }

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
    return { piper: !!(bin && mod), voz: mod ? path.basename(mod, '.onnx') : null, pasta: this.dir };
  }

  // texto -> wav (Buffer)
  falar(texto) {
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
