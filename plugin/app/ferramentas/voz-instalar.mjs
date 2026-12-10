// Instala a voz natural local (Piper) em ~/.dev-area/voz: binário do GitHub (rhasspy/piper) + voz pt_BR do Hugging Face.
// Uso: node voz-instalar.mjs [voz]   (padrão: pt_BR-faber-medium)
//      node voz-instalar.mjs --taylor <áudio>   (instala também a Taylor: XTTS clonado + Vosk, precisa de uv)
//      node voz-instalar.mjs --inicializacao    (Windows: atalho na pasta Inicializar para a tela subir com o Windows)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const VOSK_MODELO = 'vosk-model-small-pt-0.3';
export const VOSK_URL = `https://alphacephei.com/vosk/models/${VOSK_MODELO}.zip`;
export const TORCH_INDICE = 'https://download.pytorch.org/whl/cu124';
export const PACOTES_TAYLOR = ['coqui-tts==0.28.0', 'transformers==4.57.3', 'six', 'librosa', 'av', 'vosk', 'sounddevice', 'soundfile'];

// Lê os argumentos: { taylor: caminho|null, inicializacao: bool, voz: string|undefined }
export function lerArgs(argv) {
  const r = { taylor: null, inicializacao: false, voz: undefined };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--taylor') r.taylor = argv[++i] || null;
    else if (argv[i] === '--inicializacao') r.inicializacao = true;
    else if (!argv[i].startsWith('--') && !r.voz) r.voz = argv[i];
  }
  return r;
}

// Caminhos e comandos da instalação da Taylor (nada é executado aqui).
export function planoTaylor(area, audio, plataforma = process.platform) {
  const dir = path.join(area, 'voz', 'taylor');
  const venv = path.join(dir, '.venv');
  const python = plataforma === 'win32' ? path.join(venv, 'Scripts', 'python.exe') : path.join(venv, 'bin', 'python');
  const ref = path.join(dir, 'referencia.wav');
  const vosk = path.join(dir, 'vosk');
  return {
    dir, venv, python, ref, vosk,
    voskModelo: path.join(vosk, VOSK_MODELO),
    voskZip: path.join(vosk, `${VOSK_MODELO}.zip`),
    audio: audio ? path.resolve(audio) : null,
    motor: path.join(AQUI, '..', 'voz', 'taylor.py'),
    comandos: {
      venv: ['uv', 'venv', '--python', '3.11', venv],
      torch: ['uv', 'pip', 'install', '--python', python, 'torch', 'torchaudio', '--index-url', TORCH_INDICE],
      pacotes: ['uv', 'pip', 'install', '--python', python, ...PACOTES_TAYLOR],
    },
  };
}

// Script Python (via -c) que converte qualquer áudio lido pelo av em referencia.wav (22050 Hz mono, pontas sem silêncio).
export const PY_CONVERTER = `
import sys, wave, av, numpy as np
entrada, saida = sys.argv[1], sys.argv[2]
rs = av.AudioResampler(format='s16', layout='mono', rate=22050)
partes = []
with av.open(entrada) as c:
    for f in c.decode(audio=0):
        for g in rs.resample(f):
            partes.append(g.to_ndarray().reshape(-1))
    for g in rs.resample(None):
        partes.append(g.to_ndarray().reshape(-1))
x = np.concatenate(partes).astype(np.int16)
ativo = np.where(np.abs(x.astype(np.int32)) > 500)[0]
if len(ativo):
    x = x[max(0, ativo[0] - 2205):ativo[-1] + 2205]
with wave.open(saida, 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(22050); w.writeframes(x.tobytes())
print(round(len(x) / 22050, 1))
`;

export function comandoConverter(plano) {
  return [plano.python, '-c', PY_CONVERTER, plano.audio, plano.ref];
}

// Atalho da pasta Inicializar (Windows): { pasta, atalho, alvo, argumentos }
// Usa o lançador estável <area>/abrir.mjs (o mesmo do atalho da área de trabalho), que sempre abre a versão
// instalada; sem ele, cai no abrir.mjs desta versão (que fica velho na próxima atualização).
export function planoInicializacao(appDir, { appData = process.env.APPDATA, node = process.execPath, lancador } = {}) {
  const pasta = path.join(appData || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
  const alvoJs = lancador && fs.existsSync(lancador) ? lancador : path.join(appDir, 'abrir.mjs');
  return { pasta, atalho: path.join(pasta, 'dev-area.lnk'), alvo: node, argumentos: `"${alvoJs}" --sem-janela` };
}

export function scriptAtalho(p) {
  const q = (t) => `'${String(t).replace(/'/g, "''")}'`;
  return `$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${q(p.atalho)});$s.TargetPath=${q(p.alvo)};$s.Arguments=${q(p.argumentos)};$s.WindowStyle=7;$s.Save()`;
}

function rodar(cmd, opcoes = {}) {
  console.log(`> ${cmd[0]} ${cmd.slice(1).map((a) => (a.length > 60 ? '…' : a)).join(' ')}`);
  return execFileSync(cmd[0], cmd.slice(1), { stdio: 'inherit', ...opcoes });
}

async function baixar(url, destino) {
  if (fs.existsSync(destino)) { console.log(`já existe: ${path.basename(destino)}`); return; }
  process.stdout.write(`baixando ${url} … `);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`);
  fs.writeFileSync(`${destino}.parcial`, Buffer.from(await r.arrayBuffer()));
  fs.renameSync(`${destino}.parcial`, destino);
  console.log(`${(fs.statSync(destino).size / 1e6).toFixed(1)} MB`);
}

function descompactar(zip, destino) {
  if (process.platform === 'win32') execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${destino}' -Force`], { stdio: 'inherit' });
  else execFileSync('unzip', ['-oq', zip, '-d', destino], { stdio: 'inherit' });
}

async function instalarTaylor(area, audio) {
  const pl = planoTaylor(area, audio);
  if (!pl.audio || !fs.existsSync(pl.audio)) { console.error('Informe o áudio de referência: --taylor <arquivo de áudio>.'); process.exit(1); }
  try { execFileSync('uv', ['--version'], { stdio: 'ignore' }); } catch {
    console.error('A Taylor precisa do uv (https://docs.astral.sh/uv/). Instale e rode de novo.'); process.exit(1);
  }
  fs.mkdirSync(pl.vosk, { recursive: true });
  if (!fs.existsSync(pl.python)) rodar(pl.comandos.venv);
  rodar(pl.comandos.torch);
  rodar(pl.comandos.pacotes);
  if (!fs.existsSync(pl.voskModelo)) {
    await baixar(VOSK_URL, pl.voskZip);
    descompactar(pl.voskZip, pl.vosk);
    fs.rmSync(pl.voskZip, { force: true });
  }
  rodar(comandoConverter(pl));
  console.log('Testando o motor (o primeiro uso baixa o XTTS-v2, ~2 GB)…');
  const { PontePc } = await import('../pc.mjs');
  const ponte = new PontePc({ comando: [pl.python, pl.motor, '--ref', pl.ref], timeoutMs: 600_000, ociosoMs: 60_000 });
  try {
    const r = await ponte.enviar('ping');
    if (r !== 'pong') throw new Error(`resposta inesperada: ${JSON.stringify(r)}`);
  } finally { ponte.fechar(); }
  console.log(`Pronto: Taylor instalada em ${pl.dir}. Recarregue a tela e diga "Olá Taylor".`);
}

function criarAtalho() {
  if (process.platform !== 'win32') {
    console.log('--inicializacao só se aplica ao Windows (pasta Inicializar); nada foi feito. Em outros sistemas, ponha `node <plugin>/app/abrir.mjs --sem-janela` no início de sessão.');
    return;
  }
  const p = planoInicializacao(path.join(AQUI, '..'), { lancador: path.join(process.env.DEV_AREA_HOME || path.join(os.homedir(), '.dev-area'), 'abrir.mjs') });
  fs.mkdirSync(p.pasta, { recursive: true });
  execFileSync('powershell', ['-NoProfile', '-Command', scriptAtalho(p)], { stdio: 'inherit' });
  console.log(`Atalho criado: ${p.atalho}. A tela (e o ouvinte da Taylor) sobem ao entrar no Windows.`);
}

async function instalarPiper(VOZ) {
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
}

const AREA = process.env.DEV_AREA_HOME || path.join(os.homedir(), '.dev-area');
const DIR = path.join(AREA, 'voz');

async function principal() {
  const a = lerArgs(process.argv.slice(2));
  if (a.inicializacao) criarAtalho();
  if (a.taylor) await instalarTaylor(AREA, a.taylor);
  if (a.inicializacao && !a.taylor && !a.voz) return;
  await instalarPiper(a.voz || 'pt_BR-faber-medium');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await principal();
