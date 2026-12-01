#!/usr/bin/env node
// video.mjs <arquivo-ou-url> [pasta-de-saida]
// Prepara um vídeo para o Claude "assistir": extrai quadros espaçados (ffmpeg) e, para links,
// baixa a legenda/transcrição automática quando existir (yt-dlp). Imprime o que gerou.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_QUADROS = 24;
const alvo = process.argv[2];
if (!alvo) { console.error('uso: node video.mjs <arquivo-ou-url> [pasta-de-saida]'); process.exit(2); }

// Windows: ferramentas instaladas (winget) depois que a tela abriu só aparecem no PATH de processos novos.
// Relê o PATH do usuário e da máquina para achá-las sem reiniciar nada.
if (process.platform === 'win32') {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command',
    "[Environment]::GetEnvironmentVariable('Path','User') + ';' + [Environment]::GetEnvironmentVariable('Path','Machine')"], { encoding: 'utf8' });
  if (r.status === 0 && r.stdout.trim()) process.env.PATH = `${r.stdout.trim()};${process.env.PATH}`;
}

const existe = (cmd) => spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { stdio: 'ignore' }).status === 0;
const instalar = {
  ffmpeg: { win32: 'winget install --id Gyan.FFmpeg -e', darwin: 'brew install ffmpeg', linux: 'sudo apt install ffmpeg' },
  'yt-dlp': { win32: 'winget install --id yt-dlp.yt-dlp -e', darwin: 'brew install yt-dlp', linux: 'pipx install yt-dlp' },
};
const faltando = (cmd) => {
  console.log(`FALTA: ${cmd}. Instale com: ${instalar[cmd][process.platform] || instalar[cmd].linux} (depois reabra a tela).`);
  process.exit(3);
};

const ehUrl = /^https?:\/\//i.test(alvo);
const saida = path.resolve(process.argv[3] || path.join(os.homedir(), '.dev-area', 'app', 'videos', `${Date.now().toString(36)}`));
fs.mkdirSync(saida, { recursive: true });

let arquivo = alvo;
// O YouTube exige um runtime JS no yt-dlp; o Node já está aqui.
const JS = ['--js-runtimes', `node:${process.execPath}`];
const gerados = [];
if (ehUrl) {
  if (!existe('yt-dlp')) faltando('yt-dlp');
  // legenda (manual ou automática), em pt ou en
  spawnSync('yt-dlp', [...JS, '--skip-download', '--write-subs', '--write-auto-subs', '--sub-langs', 'pt.*,en.*', '--sub-format', 'vtt',
    '-o', path.join(saida, 'legenda.%(ext)s'), alvo], { stdio: 'ignore' });
  for (const f of fs.readdirSync(saida).filter((f) => f.endsWith('.vtt'))) {
    const txt = limparVtt(fs.readFileSync(path.join(saida, f), 'utf8'));
    const arq = path.join(saida, f.replace(/\.vtt$/, '.txt'));
    fs.writeFileSync(arq, txt);
    gerados.push(`transcrição: ${arq}`);
  }
  if (!existe('ffmpeg')) {
    console.log(gerados.join('\n') || 'sem legenda disponível');
    faltando('ffmpeg');
  }
  const r = spawnSync('yt-dlp', [...JS, '-f', 'bv*[height<=720]/bv*/b', '-o', path.join(saida, 'video.%(ext)s'), alvo], { encoding: 'utf8' });
  arquivo = fs.readdirSync(saida).map((f) => path.join(saida, f)).find((f) => /video\.\w+$/.test(f));
  if (!arquivo) { console.log(`não consegui baixar o vídeo: ${(r.stderr || '').slice(-400)}`); process.exit(1); }
} else {
  if (!fs.existsSync(arquivo)) { console.log(`arquivo não existe: ${arquivo}`); process.exit(1); }
  if (!existe('ffmpeg')) faltando('ffmpeg');
}

// duração -> intervalo entre quadros
const pr = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', arquivo], { encoding: 'utf8' });
const duracao = Math.max(1, parseFloat(pr.stdout) || 60);
const intervalo = Math.max(2, Math.ceil(duracao / MAX_QUADROS));
const r = spawnSync('ffmpeg', ['-v', 'error', '-i', arquivo, '-vf', `fps=1/${intervalo},scale='min(1280,iw)':-2`,
  '-q:v', '4', path.join(saida, 'quadro-%03d.jpg')], { encoding: 'utf8' });
if (r.status !== 0) { console.log(`ffmpeg falhou: ${(r.stderr || '').slice(-400)}`); process.exit(1); }
const quadros = fs.readdirSync(saida).filter((f) => f.startsWith('quadro-')).sort();
const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

console.log(`Vídeo: ${alvo}`);
console.log(`Duração: ${mmss(duracao)} | ${quadros.length} quadros, 1 a cada ${intervalo}s | pasta: ${saida}`);
for (const g of gerados) console.log(g);
quadros.forEach((q, i) => console.log(`${mmss(i * intervalo)}  ${path.join(saida, q)}`));
console.log('Leia os quadros com Read (todos, ou os trechos que importam) e, se houver, a transcrição.');

function limparVtt(vtt) {
  const linhas = [];
  let ultimo = '';
  for (const bruto of vtt.split(/\r?\n/)) {
    if (!bruto.trim() || bruto.startsWith('WEBVTT') || /^(Kind|Language):/.test(bruto) || /^\d+$/.test(bruto)) continue;
    const tempo = bruto.match(/^(\d\d:\d\d:\d\d)\.\d+ -->/);
    if (tempo) { linhas.push(`[${tempo[1]}]`); continue; }
    const t = bruto.replace(/<[^>]+>/g, '').trim();
    if (t && t !== ultimo) { linhas.push(t); ultimo = t; }
  }
  return linhas.join('\n').replace(/(\[\d\d:\d\d:\d\d\]\n)+(?=\[)/g, '');
}
