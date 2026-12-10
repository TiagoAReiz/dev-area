// Gera os ícones PNG do PWA "Taylor" em tela/public/: o monograma (um "t" claro sobre a esfera coral→ameixa)
// em fundo ameixa-grafite, o mesmo desenho de tela/public/taylor.svg. Sem dependências: PNG à mão com zlib.
// O fundo ocupa o quadrado todo e a esfera fica dentro do círculo seguro (80%), então o 512 serve também de maskable.
// Uso: node scripts/gerar-icones-taylor.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'tela', 'public');
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const FUNDO = hex('#140f17');
const LETRA = hex('#fff8f4');
const PARADAS = [[0, hex('#ffd2a8')], [0.45, hex('#ff8a76')], [1, hex('#b44a8c')]];
const mistura = (a, b, t) => a.map((c, i) => c + (b[i] - c) * t);
function gradiente(t) {
  t = Math.min(1, Math.max(0, t));
  for (let i = 1; i < PARADAS.length; i++) {
    const [p0, c0] = PARADAS[i - 1]; const [p1, c1] = PARADAS[i];
    if (t <= p1) return mistura(c0, c1, (t - p0) / (p1 - p0));
  }
  return PARADAS.at(-1)[1];
}

// o "t" em coordenadas 0..100 (igual ao SVG): barra, haste e a curvinha do pé (quadrática em segmentos)
const SEGMENTOS = [[37, 42, 63, 42], [50, 30, 50, 59]];
for (let i = 0, ant = [50, 59]; i < 16; i++) {
  const t = (i + 1) / 16;
  const p = [(1 - t) ** 2 * 50 + 2 * (1 - t) * t * 50 + t * t * 60, (1 - t) ** 2 * 59 + 2 * (1 - t) * t * 69 + t * t * 69];
  SEGMENTOS.push([...ant, ...p]); ant = p;
}
function distSeg(px, py, [ax, ay, bx, by]) {
  const dx = bx - ax; const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// cor do pixel (x, y em 0..1)
function cor(x, y) {
  const X = x * 100; const Y = y * 100;
  if (Math.min(...SEGMENTOS.map((s) => distSeg(X, Y, s))) <= 3.5) return LETRA;
  const r = Math.hypot(X - 50, Y - 50);
  if (r <= 34) return gradiente(Math.hypot(X - 42, Y - 36) / 52);
  // brilho suave em volta da esfera
  const halo = Math.exp(-(((r - 34) / 14) ** 2)) * 0.22;
  return mistura(FUNDO, hex('#ff8a76'), halo);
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
for (const [nome, tam] of [['taylor-192.png', 192], ['taylor-512.png', 512], ['apple-touch-icon.png', 180], ['apple-touch-icon-precomposed.png', 180]]) {
  writeFileSync(join(PUBLIC, nome), png(tam));
  console.log(nome);
}
