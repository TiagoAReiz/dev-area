#!/usr/bin/env node
// abrir.mjs [--atalho] [--sem-janela]
// Garante as dependências, sobe o servidor da tela (se não estiver no ar, ou se estiver numa versão antiga)
// e abre a tela numa janela de app do Chrome (ou no navegador padrão).
// --atalho: cria também o atalho "dev-area" na área de trabalho / menu de aplicativos.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const AREA = process.env.DEV_AREA_HOME || path.join(os.homedir(), '.dev-area');
const APP = path.join(AREA, 'app');
const PORTA = Number(process.env.DEV_AREA_PORTA || 4848);
const BASE = `http://127.0.0.1:${PORTA}`;
const VERSAO = JSON.parse(fs.readFileSync(path.join(AQUI, 'package.json'), 'utf8')).version;
const args = new Set(process.argv.slice(2));
const win = process.platform === 'win32';
fs.mkdirSync(APP, { recursive: true });

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function saude() {
  try { const r = await fetch(`${BASE}/api/saude`, { signal: AbortSignal.timeout(1500) }); return r.ok ? r.json() : null; } catch { return null; }
}

// 1. dependências
if (!fs.existsSync(path.join(AQUI, 'node_modules', '@anthropic-ai', 'claude-agent-sdk'))) {
  console.log('Primeira vez: instalando dependências da tela...');
  const r = win
    ? spawnSync('npm install --omit=dev --no-audit --no-fund', { cwd: AQUI, stdio: 'inherit', shell: true })
    : spawnSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: AQUI, stdio: 'inherit' });
  if (r.status !== 0) { console.error('npm install falhou. Precisa de Node 18+ e acesso ao registry do npm.'); process.exit(1); }
}

// 2. servidor
let s = await saude();
if (s && s.versao !== VERSAO) {
  console.log(`Atualizando a tela (${s.versao} -> ${VERSAO})...`);
  const token = fs.readFileSync(path.join(APP, 'token'), 'utf8').trim();
  await fetch(`${BASE}/api/desligar`, { method: 'POST', headers: { cookie: `devarea=${token}; devarea_${PORTA}=${token}` /* nome antigo: versões até 0.3.x */ } }).catch(() => {});
  for (let i = 0; i < 20 && (await saude()); i++) await dormir(250);
  s = null;
}
if (!s) {
  const log = fs.openSync(path.join(APP, 'servidor.log'), 'a');
  const filho = spawn(process.execPath, [path.join(AQUI, 'server.mjs')], { detached: true, stdio: ['ignore', log, log], windowsHide: true, cwd: os.homedir() });
  filho.unref();
  for (let i = 0; i < 60 && !(s = await saude()); i++) await dormir(250);
  if (!s) { console.error(`A tela não subiu. Veja ${path.join(APP, 'servidor.log')}`); process.exit(1); }
}

// 3. lançador estável (sobrevive a atualizações do plugin) + atalho
const stub = path.join(AREA, 'abrir.mjs');
fs.writeFileSync(stub, `// Gerado pelo dev-area: abre a tela usando a versão instalada do plugin.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
let dir = ${JSON.stringify(AQUI)};
try {
  const j = JSON.parse(fs.readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'plugins', 'installed_plugins.json'), 'utf8'));
  const inst = (j.plugins?.['dev-area@dev-area'] || [])[0];
  if (inst?.installPath && fs.existsSync(path.join(inst.installPath, 'app', 'abrir.mjs'))) dir = path.join(inst.installPath, 'app');
} catch {}
await import(pathToFileURL(path.join(dir, 'abrir.mjs')).href);
`);
if (args.has('--atalho')) criarAtalho(stub);

// 4. janela
const token = fs.readFileSync(path.join(APP, 'token'), 'utf8').trim();
const url = `${BASE}/entrar?t=${token}`;
if (!args.has('--sem-janela')) abrirJanela(url);
console.log(`Tela do dev-area no ar: ${BASE}`);

function acharChrome() {
  const c = win
    ? [path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
       path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
       path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
       path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe')]
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return c.find((p) => p && fs.existsSync(p));
}
function abrirJanela(u) {
  const chrome = acharChrome();
  if (chrome) {
    spawn(chrome, [`--app=${u}`, '--window-size=1400,900'], { detached: true, stdio: 'ignore' }).unref();
  } else if (win) {
    spawn('cmd', ['/c', 'start', '""', u], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } else {
    spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [u], { detached: true, stdio: 'ignore' }).unref();
  }
}
function criarAtalho(alvo) {
  const node = process.execPath;
  if (win) {
    const ps = `$s=(New-Object -ComObject WScript.Shell);
foreach($d in @([Environment]::GetFolderPath('Desktop'), (Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs'))){
 $l=$s.CreateShortcut((Join-Path $d 'dev-area.lnk'));
 $l.TargetPath='${node.replace(/'/g, "''")}'; $l.Arguments='"${alvo.replace(/'/g, "''")}"';
 $l.WorkingDirectory='${os.homedir().replace(/'/g, "''")}'; $l.WindowStyle=7; $l.Description='dev-area: conversar com o Claude e acompanhar as sessões';
 $l.Save() }`;
    const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], { stdio: 'ignore' });
    console.log(r.status === 0 ? 'Atalho "dev-area" criado na área de trabalho e no menu Iniciar.' : 'Não consegui criar o atalho.');
  } else if (process.platform === 'linux') {
    const dir = path.join(os.homedir(), '.local', 'share', 'applications');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'dev-area.desktop'), `[Desktop Entry]\nType=Application\nName=dev-area\nComment=Conversar com o Claude e acompanhar as sessões\nExec="${node}" "${alvo}"\nTerminal=false\nCategories=Development;\n`);
    console.log('Atalho "dev-area" criado no menu de aplicativos.');
  } else {
    const app = path.join(os.homedir(), 'Applications', 'dev-area.command');
    fs.mkdirSync(path.dirname(app), { recursive: true });
    fs.writeFileSync(app, `#!/bin/sh\n"${node}" "${alvo}"\n`, { mode: 0o755 });
    console.log(`Atalho criado: ${app}`);
  }
}
