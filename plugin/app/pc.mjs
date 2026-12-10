// Controle do PC: ponte PowerShell persistente (fila de comandos), conversão de coordenadas do print e log das ações.
// A ponte (pc/ponte.ps1) fala uma linha JSON por requisição/resposta; aqui só o lado Node.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PRONTO_MS = 15000;

export function pcDisponivel() {
  return process.platform === 'win32' || !!process.env.DEV_AREA_PC_PONTE;
}

export function comandoPadrao() {
  if (process.env.DEV_AREA_PC_PONTE) {
    try {
      const c = JSON.parse(process.env.DEV_AREA_PC_PONTE);
      if (Array.isArray(c) && c.length) return c.map(String);
    } catch { /* cai no padrão */ }
  }
  return ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(AQUI, 'pc', 'ponte.ps1')];
}

export class PontePc {
  constructor({ comando = comandoPadrao(), timeoutMs = 20000, ociosoMs = 300000, prontoMs = PRONTO_MS } = {}) {
    this.prontoMs = prontoMs;
    this.comando = comando;
    this.timeoutMs = timeoutMs;
    this.ociosoMs = ociosoMs;
    this.proc = null;
    this.pronto = null; // promise da subida do processo atual
    this.prontoPend = null; // { ok, falha, timer } enquanto espera {"pronto":true}
    this.prontaOk = false;
    this.atual = null; // { id, ok, falha } do comando em andamento
    this.fila = Promise.resolve();
    this.id = 0;
    this.geracao = 0;
    this.timerOcioso = null;
  }

  get viva() { return !!this.proc && this.prontaOk; }

  enviar(cmd, args = {}) {
    const ger = this.geracao;
    const rodar = () => this.executar(cmd, args, ger);
    const p = this.fila.then(rodar, rodar);
    this.fila = p.catch(() => {});
    return p;
  }

  fechar() {
    this.geracao++; // o que ainda está na fila não sobe outro processo
    clearTimeout(this.timerOcioso);
    if (this.proc) this.encerrar(this.proc, new Error('ponte do PC fechada'));
  }

  async executar(cmd, args, ger) {
    if (ger !== this.geracao) throw new Error('ponte do PC fechada');
    clearTimeout(this.timerOcioso);
    try {
      await this.subir();
      const p = this.proc;
      if (!p) throw new Error('a ponte do PC encerrou');
      const id = ++this.id;
      return await new Promise((ok, falha) => {
        const timer = setTimeout(() => this.encerrar(p, new Error(`a ponte do PC não respondeu em ${this.timeoutMs / 1000}s`)), this.timeoutMs);
        this.atual = { id, ok: (r) => { clearTimeout(timer); ok(r); }, falha: (e) => { clearTimeout(timer); falha(e); } };
        p.stdin.write(`${JSON.stringify({ ...args, id, cmd })}\n`);
      });
    } finally {
      this.agendarOcioso();
    }
  }

  subir() {
    if (this.proc && this.pronto) return this.pronto;
    let p;
    try {
      p = spawn(this.comando[0], this.comando.slice(1), { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    } catch { return Promise.reject(new Error('a ponte do PC não iniciou')); }
    this.proc = p;
    this.prontaOk = false;
    this.pronto = new Promise((ok, falha) => {
      const timer = setTimeout(() => this.encerrar(p, new Error('a ponte do PC não iniciou')), this.prontoMs);
      this.prontoPend = { ok, falha, timer };
    });
    this.pronto.catch(() => {}); // quem espera trata; evita rejeição sem dono
    p.stdin.on('error', () => {});
    let buf = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) this.linha(p, l); }
    });
    p.on('error', () => this.encerrar(p, new Error('a ponte do PC não iniciou')));
    p.on('close', () => this.encerrar(p, new Error('a ponte do PC encerrou')));
    return this.pronto;
  }

  linha(p, l) {
    if (p !== this.proc) return;
    let m;
    try { m = JSON.parse(l); } catch { return; } // ruído no stdout
    if (!m || typeof m !== 'object') return;
    if (m.pronto === true && !this.prontaOk) {
      this.prontaOk = true;
      const pp = this.prontoPend; this.prontoPend = null;
      if (pp) { clearTimeout(pp.timer); pp.ok(); }
      return;
    }
    const a = this.atual;
    if (!a || m.id !== a.id) return;
    this.atual = null;
    if (m.ok) a.ok(m.r); else a.falha(new Error(String(m.erro || 'erro na ponte do PC')));
  }

  // descarta o processo p: rejeita o que dependia dele e o mata (o próximo enviar sobe outro)
  encerrar(p, erro) {
    if (this.proc === p) {
      this.proc = null;
      this.pronto = null;
      this.prontaOk = false;
      const pp = this.prontoPend; this.prontoPend = null;
      if (pp) { clearTimeout(pp.timer); pp.falha(erro); }
      const a = this.atual; this.atual = null;
      a?.falha(erro);
    }
    try { p.kill(); } catch { /* já morreu */ }
  }

  agendarOcioso() {
    clearTimeout(this.timerOcioso);
    const p = this.proc;
    if (!p) return;
    this.timerOcioso = setTimeout(() => this.encerrar(p, new Error('ponte do PC ociosa')), this.ociosoMs);
    this.timerOcioso.unref?.();
  }
}

// Coordenadas do print (reduzido) -> pixels físicos da tela virtual.
export function paraTela(print, x, y) {
  if (!print) throw new Error('tire um pc_print antes de usar coordenadas');
  if (!(x >= 0 && x < print.largura && y >= 0 && y < print.altura)) {
    throw new Error(`coordenada fora do print (${print.largura}x${print.altura})`);
  }
  return { x: Math.round(print.x0 + x * print.escala), y: Math.round(print.y0 + y * print.escala) };
}

export class LogPc {
  constructor(dir) {
    this.dir = dir;
    this.contador = 0;
  }

  pasta(conversa) {
    const d = path.join(this.dir, String(conversa));
    fs.mkdirSync(d, { recursive: true });
    return d;
  }

  caminhoPrint(conversa) {
    return path.join(this.pasta(conversa), `${Date.now()}-${++this.contador}.png`);
  }

  registrar(conversa, { acao, args, ok, erro, print } = {}) {
    try {
      fs.appendFileSync(path.join(this.pasta(conversa), 'acoes.jsonl'), `${JSON.stringify({ t: new Date().toISOString(), acao, args, ok, erro, print })}\n`);
    } catch { /* o log nunca derruba a ação */ }
  }
}
