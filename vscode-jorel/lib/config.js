'use strict';
// Config da conexão com a tela do dev-area: URL (só loopback), arquivo do token e cookie. Funções puras (tests/vscode-jorel.test.cjs).
// O token nunca é logado: quem chama só o usa no cabeçalho cookie, e só para endereços locais.
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const PORTA_PADRAO = 4848;
const LOCAIS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

function pastaDoApp(env = process.env, home = os.homedir()) {
  return path.join(env.DEV_AREA_HOME || path.join(home, '.dev-area'), 'app');
}

function arquivoDoToken(cfg = {}, env = process.env, home = os.homedir()) {
  const dado = String(cfg.tokenArquivo || '').trim();
  if (dado) return dado.replace(/^~(?=$|[\\/])/, home);
  return path.join(pastaDoApp(env, home), 'token');
}

// { base, porta, cookie } ou lança Error com a razão (url inválida ou não-local)
function resolverUrl(cfg = {}, env = process.env) {
  const dada = String(cfg.url || '').trim();
  const porta = Number(env.DEV_AREA_PORTA) || PORTA_PADRAO;
  let u;
  try { u = new URL(dada || `http://127.0.0.1:${porta}`); } catch { throw new Error(`jorel.url inválida: ${dada}`); }
  if (u.protocol !== 'http:') throw new Error('jorel.url precisa ser http:// (a tela só escuta localmente)');
  if (!LOCAIS.has(u.hostname)) throw new Error('jorel.url precisa apontar para 127.0.0.1 ou localhost: o token não sai deste computador');
  const p = Number(u.port) || 80;
  return { base: `${u.protocol}//${u.host}`, porta: p, cookie: `devarea_${p}` };
}

function lerToken(arquivo) {
  let t;
  try { t = fs.readFileSync(arquivo, 'utf8').trim(); } catch { throw new Error('token do dev-area não encontrado: abra a tela do dev-area uma vez neste computador'); }
  if (!t) throw new Error('token do dev-area vazio');
  return t;
}

function cabecalhoCookie(r, token) { return `${r.cookie}=${token}`; }

module.exports = { PORTA_PADRAO, pastaDoApp, arquivoDoToken, resolverUrl, lerToken, cabecalhoCookie };
