// Gera os ícones PNG do PWA "Jarvis" (núcleo ciano em fundo escuro) em tela/public/. Sem dependências: PNG à mão com zlib.
// Uso: node scripts/gerar-icones-jarvis.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'tela', 'public');
const FUNDO = [2, 7, 13];
const CIANO = [41, 211, 255];
const CLARO = [185, 243, 255];

// cor do pixel (x, y em 0..1): anéis do núcleo; maskable = conteúdo dentro do círculo seguro de 80%
function cor(x, y) {
  const dx = x - 0.5; const dy = y - 0.5;
  const r = Math.hypot(dx, dy);
  const ang = Math.atan2(dy, dx);
  const anel = (raio, esp) => Math.abs(r - raio) < esp / 2;
  if (r < 0.085) return CLARO;
  if (anel(0.14, 0.022)) return CIANO;
  if (anel(0.22, 0.012)) return CIANO;
  // arcos grossos (4 segmentos)
  if (anel(0.29, 0.035) && Math.sin(ang * 2) > 0.25) return CIANO;
  // tracinhos em volta
  if (anel(0.355, 0.03) && Math.abs(Math.sin(ang * 24)) > 0.85) return CIANO;
  const brilho = Math.max(0, 0.42 - r) * 0.55;
  return FUNDO.map((c, i) => Math.round(c + (CIANO[i] - c) * brilho));
}

function png(tam) {
  const S = 4; // supersampling
  const linhas = Buffer.alloc((tam * 4 + 1) * tam);
  for (let y = 0; y < tam; y++) {
    linhas[y * (tam * 4 + 1)] = 0;
    for (let x = 0; x < tam; x++) {
      const soma = [0, 0, 0];
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const c = cor((x + (sx + 0.5) / S) / tam, (y + (sy + 0.5) / S) / tam);
        soma[0] += c[0]; soma[1] += c[1]; soma[2] += c[2];
      }
      const o = y * (tam * 4 + 1) + 1 + x * 4;
      linhas[o] = soma[0] / (S * S); linhas[o + 1] = soma[1] / (S * S); linhas[o + 2] = soma[2] / (S * S); linhas[o + 3] = 255;
    }
  }
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (b) => { let c = -1; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const bloco = (tipo, dados) => {
    const t = Buffer.concat([Buffer.from(tipo), dados]);
    const len = Buffer.alloc(4); len.writeUInt32BE(dados.length);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(t));
    return Buffer.concat([len, t, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(tam, 0); ihdr.writeUInt32BE(tam, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloco('IHDR', ihdr), bloco('IDAT', zlib.deflateSync(linhas, { level: 9 })), bloco('IEND', Buffer.alloc(0))]);
}

mkdirSync(PUBLIC, { recursive: true });
for (const [nome, tam] of [['jarvis-192.png', 192], ['jarvis-512.png', 512], ['apple-touch-icon.png', 180]]) {
  writeFileSync(join(PUBLIC, nome), png(tam));
  console.log(nome);
}
