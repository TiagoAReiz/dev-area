'use strict';
// Garante o binário do Electron depois do npm install. O npm 11 bloqueia o postinstall das dependências e o extract-zip do
// Electron trava no Node 26; então: roda o instalador dele e, se o binário não apareceu, extrai o zip do cache com o tar do sistema.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const dirEl = path.join(__dirname, '..', 'node_modules', 'electron');
if (!fs.existsSync(dirEl)) { console.error('Rode npm install antes.'); process.exit(1); }
const versao = require(path.join(dirEl, 'package.json')).version;
const exe = process.platform === 'win32' ? 'electron.exe' : process.platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : 'electron';
const pronto = () => fs.existsSync(path.join(dirEl, 'dist', exe)) && fs.existsSync(path.join(dirEl, 'path.txt'));

if (!pronto()) spawnSync(process.execPath, [path.join(dirEl, 'install.js')], { stdio: 'inherit', timeout: 300000 });
if (!pronto()) {
  const cache = process.env.electron_config_cache || (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || '', 'electron', 'Cache')
    : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Caches', 'electron') : path.join(os.homedir(), '.cache', 'electron'));
  const nome = `electron-v${versao}-${process.platform}-${process.arch}.zip`;
  let zip = null;
  try { for (const d of fs.readdirSync(cache)) { const z = path.join(cache, d, nome); if (fs.existsSync(z)) zip = z; } } catch { /* sem cache */ }
  if (!zip) { console.error(`Não achei ${nome} no cache do Electron (${cache}). Rode: node node_modules/electron/install.js`); process.exit(1); }
  fs.rmSync(path.join(dirEl, 'dist'), { recursive: true, force: true });
  fs.mkdirSync(path.join(dirEl, 'dist'), { recursive: true });
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'unzip';
  const r = process.platform === 'win32' ? spawnSync(tar, ['-xf', zip, '-C', path.join(dirEl, 'dist')], { stdio: 'inherit' })
    : spawnSync(tar, ['-q', zip, '-d', path.join(dirEl, 'dist')], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('Falhou ao extrair o Electron.'); process.exit(1); }
  fs.writeFileSync(path.join(dirEl, 'path.txt'), exe);
}
console.log(pronto() ? `Electron ${versao} pronto.` : 'Electron não ficou pronto.');
process.exit(pronto() ? 0 : 1);
