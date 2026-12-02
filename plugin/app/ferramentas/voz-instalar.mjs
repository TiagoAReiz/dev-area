// Instala a voz natural local (Piper) em ~/.dev-area/voz: binário do GitHub (rhasspy/piper) + voz pt_BR do Hugging Face.
// Uso: node voz-instalar.mjs [voz]   (padrão: pt_BR-faber-medium)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const AREA = process.env.DEV_AREA_HOME || path.join(os.homedir(), '.dev-area');
const DIR = path.join(AREA, 'voz');
const VOZ = process.argv[2] || 'pt_BR-faber-medium';
const REL = 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/';
const PACOTE = {
  'win32-x64': 'piper_windows_amd64.zip',
  'linux-x64': 'piper_linux_x86_64.tar.gz',
  'linux-arm64': 'piper_linux_aarch64.tar.gz',
  'darwin-x64': 'piper_macos_x64.tar.gz',
  'darwin-arm64': 'piper_macos_aarch64.tar.gz',
}[`${process.platform}-${process.arch}`];
if (!PACOTE) { console.error(`Sem binário do Piper para ${process.platform}-${process.arch}.`); process.exit(1); }

const m = VOZ.match(/^(([a-z]{2})_[A-Z]{2})-(\w+)-(\w+)$/);
if (!m) { console.error('voz inválida (ex.: pt_BR-faber-medium)'); process.exit(1); }
const [, local, lingua, nome, qualidade] = m;
const HF = `https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/${lingua}/${local}/${nome}/${qualidade}/${VOZ}`;

async function baixar(url, destino) {
  if (fs.existsSync(destino)) { console.log(`já existe: ${path.basename(destino)}`); return; }
  process.stdout.write(`baixando ${url} … `);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`);
  fs.writeFileSync(`${destino}.parcial`, Buffer.from(await r.arrayBuffer()));
  fs.renameSync(`${destino}.parcial`, destino);
  console.log(`${(fs.statSync(destino).size / 1e6).toFixed(1)} MB`);
}

fs.mkdirSync(DIR, { recursive: true });
const pacote = path.join(DIR, PACOTE);
await baixar(REL + PACOTE, pacote);
if (!fs.existsSync(path.join(DIR, 'piper'))) {
  if (PACOTE.endsWith('.zip')) {
    execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${pacote}' -DestinationPath '${DIR}' -Force`], { stdio: 'inherit' });
  } else execFileSync('tar', ['-xzf', pacote, '-C', DIR], { stdio: 'inherit' });
}
fs.rmSync(pacote, { force: true });
await baixar(`${HF}.onnx`, path.join(DIR, `${VOZ}.onnx`));
await baixar(`${HF}.onnx.json`, path.join(DIR, `${VOZ}.onnx.json`));
console.log(`Pronto: voz ${VOZ} em ${DIR}. Recarregue a tela.`);
