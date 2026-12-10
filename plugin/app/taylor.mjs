// "Olá Taylor": mantém o ouvinte (voz/ouvinte.py, Vosk offline) rodando e repassa despertar/nome/parar.
// O ouvinte fala uma linha JSON por evento; se morrer, sobe de novo com espera crescente.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { caminhosTaylor } from './voz.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const ESPERAS_MS = [5000, 15000, 60000];
const INTERVALO_DESPERTAR_MS = 15000;
const ESTAVEL_MS = 60000; // rodou tanto tempo: zera a contagem de esperas

export class Taylor {
  constructor({ area, comando, aoDespertar, aoNome, aoParar, log, esperasMs = ESPERAS_MS, intervaloMs = INTERVALO_DESPERTAR_MS } = {}) {
    this.caminhos = area ? caminhosTaylor(area) : null;
    this.comando = comando || null;
    this.cb = { despertar: aoDespertar, nome: aoNome, parar: aoParar };
    this.log = log || (() => {});
    this.esperasMs = esperasMs;
    this.intervaloMs = intervaloMs;
    this.proc = null;
    this.ouvindo = false;
    this.erro = null;
    this.ligada = false;
    this.tentativa = 0;
    this.timer = null;
    this.ultimoDespertar = 0;
  }

  comandoOuvinte() {
    if (this.comando) return this.comando;
    const c = this.caminhos;
    if (!c || !c.instalada || !fs.existsSync(c.vosk)) return null;
    return [c.python, path.join(AQUI, 'voz', 'ouvinte.py'), '--modelo', c.vosk];
  }

  estado() {
    const instalada = !!this.comandoOuvinte();
    return { instalada, ouvindo: this.ouvindo, erro: this.erro };
  }

  ligar() {
    if (this.ligada) return;
    if (!this.comandoOuvinte()) return;
    this.ligada = true;
    this.tentativa = 0;
    this.subir();
  }

  desligar() {
    this.ligada = false;
    clearTimeout(this.timer);
    this.timer = null;
    const p = this.proc;
    this.proc = null;
    this.ouvindo = false;
    if (p) { try { p.kill(); } catch { /* já morreu */ } }
  }

  subir() {
    const cmd = this.comandoOuvinte();
    if (!this.ligada || !cmd) return;
    let p;
    try {
      p = spawn(cmd[0], cmd.slice(1), { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    } catch (e) { this.erro = String(e?.message || e); this.religar(); return; }
    this.proc = p;
    const inicio = Date.now();
    let buf = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) this.linha(p, l); }
    });
    let fim = false;
    const morreu = () => {
      if (fim) return;
      fim = true;
      if (this.proc !== p) return; // desligada ou já trocada
      this.proc = null;
      this.ouvindo = false;
      if (Date.now() - inicio >= ESTAVEL_MS) this.tentativa = 0;
      this.religar();
    };
    p.on('error', (e) => { this.erro = String(e?.message || e); morreu(); });
    p.on('close', morreu);
  }

  religar() {
    if (!this.ligada) return;
    const espera = this.esperasMs[Math.min(this.tentativa, this.esperasMs.length - 1)];
    this.tentativa++;
    this.log(`ouvinte da Taylor caiu; nova tentativa em ${espera}ms`);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; this.subir(); }, espera);
    this.timer.unref?.();
  }

  linha(p, l) {
    if (p !== this.proc) return;
    let m;
    try { m = JSON.parse(l); } catch { return; } // ruído no stdout
    if (!m || typeof m !== 'object') return;
    if (m.pronto === true) { this.ouvindo = true; this.erro = null; this.log('ouvinte da Taylor pronto'); return; }
    if (m.erro) { this.erro = String(m.erro); this.log(`ouvinte da Taylor: ${this.erro}`); return; }
    const ev = m.evento;
    if (ev) this.log(`ouvinte da Taylor: ${ev}${typeof m.conf === 'number' ? ` (${m.conf})` : ''}`);
    if (ev === 'despertar') {
      const agora = Date.now();
      if (this.ultimoDespertar && agora - this.ultimoDespertar < this.intervaloMs) return;
      this.ultimoDespertar = agora;
    }
    const f = this.cb[ev];
    if (!f) return;
    try { Promise.resolve(f({ conf: typeof m.conf === 'number' ? m.conf : 1 })).catch((e) => this.log(`erro em ${ev}: ${e?.message || e}`)); } catch (e) { this.log(`erro em ${ev}: ${e?.message || e}`); }
  }
}
