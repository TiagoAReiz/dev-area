#!/usr/bin/env node
// chrome.mjs: garante o Google Chrome aberto (com o perfil do usuário) para a extensão Claude in Chrome conectar.
// Uso: node chrome.mjs        -> abre se estiver fechado e espera alguns segundos
//      node chrome.mjs --so-ver -> só diz se está aberto
// Não mexe em abas nem em perfis: só inicia o Chrome como o usuário faria pelo atalho.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';

const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';

export function caminhoChrome(env = process.env) {
  if (WIN) {
    const bases = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
    for (const b of bases) {
      const p = path.join(b, 'Google', 'Chrome', 'Application', 'chrome.exe');
      if (fs.existsSync(p)) return p;
    }
    return null;
  }
  if (MAC) return fs.existsSync('/Applications/Google Chrome.app') ? '/Applications/Google Chrome.app' : null;
  for (const p of ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']) if (fs.existsSync(p)) return p;
  return null;
}

export function chromeAberto() {
  try {
    if (WIN) return /chrome\.exe/i.test(execFileSync('tasklist', ['/FI', 'IMAGENAME eq chrome.exe', '/NH'], { encoding: 'utf8', windowsHide: true }));
    return execFileSync('pgrep', ['-f', MAC ? 'Google Chrome' : 'chrome'], { encoding: 'utf8' }).trim().length > 0;
  } catch { return false; }
}

export function abrirChrome() {
  const c = caminhoChrome();
  if (!c) throw new Error('Google Chrome não encontrado neste computador');
  if (MAC) spawn('open', ['-a', 'Google Chrome'], { detached: true, stdio: 'ignore' }).unref();
  else spawn(c, [], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
}

async function main() {
  const soVer = process.argv.includes('--so-ver');
  if (chromeAberto()) { console.log('O Chrome já está aberto. Se a extensão não responder, peça ao usuário para conferir se o Claude in Chrome está ligado.'); return; }
  if (soVer) { console.log('O Chrome está fechado.'); process.exit(1); }
  abrirChrome();
  // a extensão leva alguns segundos para conectar depois que o Chrome abre
  for (let i = 0; i < 20 && !chromeAberto(); i++) await new Promise((r) => setTimeout(r, 500));
  await new Promise((r) => setTimeout(r, 6000));
  console.log(chromeAberto() ? 'Abri o Chrome. Chame tabs_context_mcp de novo (se ainda não conectar, espere mais uns segundos e tente outra vez).' : 'Tentei abrir o Chrome, mas ele não apareceu.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) main();
