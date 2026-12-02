// Script contínuo de um vigia (semântica do Monitor do Claude Code, mas durável):
// cada linha do stdout é um evento; linhas próximas (até 1,5 s) chegam juntas; um filtro (regex) escolhe as linhas.
import { spawn, spawnSync } from 'node:child_process';
import readline from 'node:readline';

const JUNTAR_MS = 1500;
const MAX_LINHAS_POR_EVENTO = 40;
// No Windows o PowerShell 5 lê e escreve no encoding antigo: força UTF-8 nos dois sentidos.
export const UTF8_PS = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $OutputEncoding=[Text.Encoding]::UTF8; $PSDefaultParameterValues['*:Encoding']='utf8'; ";
// O PowerShell -Command transforma o exit code de programas (node, npm, git...) em 0/1: repassa o código real.
export const REPASSA_EXIT = '\nif ($LASTEXITCODE -ne $null) { exit $LASTEXITCODE }';

export class ScriptVivo {
  // aoEvento(linhas[]) ; aoSair(codigo, ultimas[])
  // tudo: também repassa o stderr como evento (logs de servidor de dev, por exemplo)
  constructor({ script, filtro, cwd, aoEvento, aoSair, tudo = false }) {
    this.tudo = tudo;
    this.filtro = filtro ? new RegExp(filtro) : null;
    this.aoEvento = aoEvento;
    this.aoSair = aoSair;
    this.pendentes = [];
    this.ultimas = [];         // contexto: últimas linhas (stdout e stderr), mesmo as que não batem o filtro
    this.parando = false;
    const win = process.platform === 'win32';
    this.proc = win
      ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', UTF8_PS + script + REPASSA_EXIT], { cwd, windowsHide: true })
      : spawn('/bin/bash', ['-c', script], { cwd, detached: true });
    this.pid = this.proc.pid;
    readline.createInterface({ input: this.proc.stdout }).on('line', (l) => this.linha(l, true));
    readline.createInterface({ input: this.proc.stderr }).on('line', (l) => this.linha(l, false));
    this.proc.on('error', (e) => this.sair(127, [`não consegui iniciar o script: ${e.message}`]));
    this.proc.on('close', (codigo) => this.sair(codigo ?? 1));
  }

  linha(texto, ehStdout) {
    const l = texto.replace(/\r$/, '');
    this.ultimas.push(ehStdout ? l : `[stderr] ${l}`);
    if (this.ultimas.length > 30) this.ultimas.shift();
    // só o stdout é evento (como no Monitor); stderr fica de contexto
    if ((!ehStdout && !this.tudo) || !l.trim() || (this.filtro && !this.filtro.test(l))) return;
    this.pendentes.push(l);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.despejar(), JUNTAR_MS);
  }

  despejar() {
    if (!this.pendentes.length) return;
    const linhas = this.pendentes.splice(0);
    const extra = linhas.length > MAX_LINHAS_POR_EVENTO ? linhas.length - MAX_LINHAS_POR_EVENTO : 0;
    this.aoEvento(extra ? [...linhas.slice(0, MAX_LINHAS_POR_EVENTO), `… (+${extra} linhas)`] : linhas);
  }

  sair(codigo, extra = []) {
    if (this.saiu) return;
    this.saiu = true;
    clearTimeout(this.timer);
    this.despejar();
    if (!this.parando) this.aoSair(codigo, [...this.ultimas, ...extra]);
  }

  parar() {
    this.parando = true;
    if (this.saiu || !this.pid) return;
    try {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(this.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      else process.kill(-this.pid, 'SIGTERM');
    } catch { /* já tinha saído */ }
  }
}
