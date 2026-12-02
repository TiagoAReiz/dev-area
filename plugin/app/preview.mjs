// Preview por conversa: sobe o servidor de dev do projeto (na pasta/worktree da conversa) numa porta própria.
// Cada conversa tem a sua porta, então várias worktrees do mesmo projeto rodam lado a lado sem brigar pela porta.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { ScriptVivo } from './script-vivo.mjs';

const PORTA_INICIAL = 5100;
const MAX_LOG = 200;

export class ErroPreview extends Error {}

// Alguém está atendendo na porta? Testa conectando (em IPv4 e IPv6): no Windows, ocupar 127.0.0.1
// funciona mesmo com outro processo escutando em "::", então "consigo escutar" não prova que está livre.
const conecta = (porta, host) => new Promise((ok) => {
  const s = net.connect({ port: porta, host });
  const fim = (r) => { s.destroy(); ok(r); };
  s.once('connect', () => fim(true));
  s.once('error', () => fim(false));
  s.setTimeout(800, () => fim(false));
});
const portaEmUso = async (porta) => (await conecta(porta, '127.0.0.1')) || (await conecta(porta, '::1'));
const portaLivre = async (porta) => {
  if (await portaEmUso(porta)) return false;
  return new Promise((ok) => {
    const srv = net.createServer();
    srv.once('error', () => ok(false));
    srv.listen(porta, '127.0.0.1', () => srv.close(() => ok(true)));
  });
};

// Comando sugerido a partir do package.json: {porta} é trocado pela porta da conversa.
export function sugerirComando(pasta) {
  const arq = path.join(pasta, 'package.json');
  if (!fs.existsSync(arq)) return null;
  let pkg;
  try { pkg = JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return null; }
  const scripts = pkg.scripts || {};
  const nome = ['dev', 'start', 'serve', 'preview'].find((n) => scripts[n]);
  if (!nome) return null;
  const pm = fs.existsSync(path.join(pasta, 'pnpm-lock.yaml')) ? 'pnpm' : fs.existsSync(path.join(pasta, 'yarn.lock')) ? 'yarn'
    : fs.existsSync(path.join(pasta, 'bun.lockb')) || fs.existsSync(path.join(pasta, 'bun.lock')) ? 'bun' : 'npm';
  const run = pm === 'npm' ? `npm run ${nome}` : `${pm} ${nome}`;
  const corpo = scripts[nome];
  // ferramentas que pedem a porta por flag (o resto costuma ler a variável PORT)
  if (/\bvite\b|\bastro\b|\bnext\b|\bnuxt\b|\bsvelte-kit\b/.test(corpo)) return `${run} ${pm === 'npm' ? '-- ' : ''}--port {porta}`;
  return run;
}

export class Previews {
  constructor({ arquivoConfig, emitir }) {
    this.arquivoConfig = arquivoConfig; // comandos escolhidos por projeto
    this.emitir = emitir;
    this.ativos = new Map(); // id da conversa -> { vivo, porta, url, comando, log, inicio, status }
    try { this.cfg = JSON.parse(fs.readFileSync(arquivoConfig, 'utf8')); } catch { this.cfg = {}; }
  }

  comandoSalvo(raiz) { return this.cfg[raiz] || null; }
  salvarComando(raiz, comando) { this.cfg[raiz] = comando; fs.writeFileSync(this.arquivoConfig, JSON.stringify(this.cfg, null, 1)); }

  estado(id) {
    const p = this.ativos.get(id);
    if (!p) return null;
    return { porta: p.porta, url: p.url, comando: p.comando, status: p.status, inicio: p.inicio, log: p.log.slice(-60), codigo: p.codigo };
  }

  async iniciar(id, { pasta, comando }) {
    if (this.ativos.get(id)?.status === 'rodando' || this.ativos.get(id)?.status === 'subindo') throw new ErroPreview('o preview já está rodando');
    if (!comando) throw new ErroPreview('informe o comando do servidor de dev');
    const usadas = new Set([...this.ativos.values()].map((p) => p.porta));
    let porta = PORTA_INICIAL;
    while (usadas.has(porta) || !(await portaLivre(porta))) porta++;
    const cmd = comando.replaceAll('{porta}', String(porta));
    // PORT para quem lê variável; BROWSER=none evita abrir navegador sozinho (CRA, etc.)
    const prefixo = process.platform === 'win32' ? `$env:PORT='${porta}'; $env:BROWSER='none'; ` : `PORT=${porta} BROWSER=none `;
    const p = { porta, url: `http://localhost:${porta}`, comando, status: 'subindo', inicio: Date.now(), log: [] };
    p.vivo = new ScriptVivo({
      script: prefixo + cmd, cwd: pasta, tudo: true,
      aoEvento: (linhas) => this.aoLog(id, linhas),
      aoSair: (codigo, ultimas) => {
        p.status = 'parado'; p.codigo = codigo;
        if (!p.log.length) p.log.push(...ultimas);
        this.emitir(id, { k: 'preview', preview: this.estado(id) });
      },
    });
    this.ativos.set(id, p);
    this.emitir(id, { k: 'preview', preview: this.estado(id) });
    this.esperarPorta(id, p);
    return this.estado(id);
  }

  aoLog(id, linhas) {
    const p = this.ativos.get(id);
    if (!p) return;
    for (const l of linhas) {
      p.log.push(l.replace(/\x1b\[[0-9;]*m/g, '')); // tira cores ANSI
      // URL anunciada pelo próprio servidor (ex.: "Local: http://localhost:5173/")
      const m = l.replace(/\x1b\[[0-9;]*m/g, '').match(/https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)\S*/);
      if (m && Number(m[1]) === p.porta) p.url = m[0].replace(/[),.]+$/, '');
    }
    if (p.log.length > MAX_LOG) p.log.splice(0, p.log.length - MAX_LOG);
    this.emitir(id, { k: 'preview', preview: this.estado(id) });
  }

  // fica "rodando" quando a porta começa a responder
  async esperarPorta(id, p) {
    for (let i = 0; i < 240 && this.ativos.get(id) === p && p.status === 'subindo'; i++) {
      await new Promise((r) => setTimeout(r, 500));
      if (await portaEmUso(p.porta)) { p.status = 'rodando'; this.emitir(id, { k: 'preview', preview: this.estado(id) }); return; }
    }
  }

  parar(id) {
    const p = this.ativos.get(id);
    if (!p) return;
    p.vivo.parar();
    p.status = 'parado';
    this.ativos.delete(id);
    this.emitir(id, { k: 'preview', preview: null });
  }

  pararTodos() { for (const id of [...this.ativos.keys()]) this.parar(id); }
}
