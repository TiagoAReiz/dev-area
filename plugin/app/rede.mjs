// Acesso pela rede local (celular): desligado por padrão, só ligado pelo próprio PC.
// Cada aparelho entra por um QR de uso único (5 min) e recebe uma chave própria, revogável.
// Só aceita conexões de IPs privados (casa/escritório); o resto é recusado.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import QRCode from 'qrcode';

const PAREAMENTO_MS = 5 * 60 * 1000;
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

export function ehLocal(endereco) {
  const a = String(endereco || '').replace(/^::ffff:/, '');
  return a === '127.0.0.1' || a === '::1';
}

export function ehPrivado(endereco) {
  const a = String(endereco || '').replace(/^::ffff:/, '').toLowerCase();
  if (ehLocal(a)) return true;
  const m = a.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const [x, y] = [Number(m[1]), Number(m[2])];
    // 100.64.0.0/10: faixa do Tailscale (rede privada entre os seus aparelhos)
    return x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 169 && y === 254) || (x === 100 && y >= 64 && y <= 127);
  }
  return a.startsWith('fe80:') || a.startsWith('fd') || a.startsWith('fc');
}

// IPs desta máquina na rede local (prefere 192.168.x, depois 10.x, depois 172.16-31.x)
export function ipsDaRede() {
  const lista = [];
  for (const [nome, ifs] of Object.entries(os.networkInterfaces())) {
    for (const i of ifs || []) {
      if (i.family !== 'IPv4' || i.internal || !ehPrivado(i.address) || i.address.startsWith('169.254.')) continue;
      // adaptadores virtuais (WSL, Hyper-V, VirtualBox, Docker) raramente são o Wi-Fi
      const virtual = /vEthernet|WSL|Hyper-V|VirtualBox|VMware|docker|Loopback/i.test(nome);
      lista.push({ ip: i.address, interface: nome, virtual });
    }
  }
  const peso = (x) => (x.virtual ? 10 : 0) + (x.ip.startsWith('192.168.') ? 0 : x.ip.startsWith('10.') ? 1 : 2);
  return lista.sort((a, b) => peso(a) - peso(b));
}

export class Rede {
  constructor({ dir }) {
    this.arqConfig = path.join(dir, 'rede.json');
    this.pareamentos = new Map(); // codigo -> expira
    try { this.cfg = JSON.parse(fs.readFileSync(this.arqConfig, 'utf8')); } catch { this.cfg = {}; }
    this.cfg.ativo = !!this.cfg.ativo;
    this.cfg.aparelhos = this.cfg.aparelhos || [];
  }

  salvar() { fs.writeFileSync(this.arqConfig, JSON.stringify(this.cfg, null, 1), { mode: 0o600 }); }

  publico() {
    return {
      ativo: this.cfg.ativo,
      ips: ipsDaRede(),
      aparelhos: this.cfg.aparelhos.map(({ id, nome, criado, ultimoUso, ip }) => ({ id, nome, criado, ultimoUso, ip })),
    };
  }

  ativar(ativo) { this.cfg.ativo = !!ativo; this.salvar(); }

  // Gera um código de pareamento de uso único e o QR (SVG) com a URL para o celular abrir.
  async parear(porta, ipEscolhido, base) {
    const ips = ipsDaRede();
    const ip = ipEscolhido && ips.some((x) => x.ip === ipEscolhido) ? ipEscolhido : ips[0]?.ip;
    if (!ip && !base) throw new Error('não achei um IP de rede local nesta máquina (está conectado no Wi-Fi/cabo?)');
    const codigo = crypto.randomBytes(16).toString('hex');
    for (const [c, exp] of this.pareamentos) if (exp < Date.now()) this.pareamentos.delete(c);
    this.pareamentos.set(codigo, Date.now() + PAREAMENTO_MS);
    const url = base ? `${base}/parear?c=${codigo}` : `http://${ip}:${porta}/parear?c=${codigo}`;
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    return { url, svg, expira: Date.now() + PAREAMENTO_MS };
  }

  // Troca um código válido por uma chave de aparelho (devolve a chave para virar cookie).
  usarCodigo(codigo, { nome, ip }) {
    const exp = this.pareamentos.get(String(codigo || ''));
    if (!exp || exp < Date.now()) return null;
    this.pareamentos.delete(codigo);
    const chave = crypto.randomBytes(24).toString('hex');
    this.cfg.aparelhos.push({ id: crypto.randomBytes(4).toString('hex'), nome: nome || 'aparelho', chave: sha(chave), criado: Date.now(), ultimoUso: Date.now(), ip });
    this.salvar();
    return chave;
  }

  // Chave de aparelho válida? (atualiza o último uso no máximo a cada minuto)
  aparelhoDaChave(chave) {
    if (!chave) return null;
    const h = sha(chave);
    return this.cfg.aparelhos.find((a) => a.chave.length === h.length && crypto.timingSafeEqual(Buffer.from(a.chave), Buffer.from(h))) || null;
  }

  aparelhoValido(chave, ip) {
    const ap = this.aparelhoDaChave(chave);
    if (!ap) return false;
    if (Date.now() - (ap.ultimoUso || 0) > 60_000) { ap.ultimoUso = Date.now(); ap.ip = ip; this.salvar(); }
    return true;
  }

  revogar(id) {
    const antes = this.cfg.aparelhos.length;
    this.cfg.aparelhos = this.cfg.aparelhos.filter((a) => a.id !== id);
    this.salvar();
    return antes !== this.cfg.aparelhos.length;
  }
}

// Nome amigável a partir do User-Agent ("Android · Chrome", "iPhone · Safari")
export function nomeDoAparelho(ua = '') {
  const so = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'aparelho';
  const nav = /EdgA?\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'navegador';
  return `${so} · ${nav}`;
}

// ---- Tailscale: acesso de qualquer lugar sem expor nada na internet. `tailscale serve` dá HTTPS (microfone funciona)
// e repassa para a tela em 127.0.0.1; o servidor reconhece esse repasse pelos cabeçalhos e trata como aparelho remoto.
import { execFile as execFileTs } from 'node:child_process';
// recém-instalado o Tailscale não está no PATH dos processos já abertos: no Windows usa o caminho padrão
const binTs = () => {
  if (process.platform !== 'win32') return 'tailscale';
  const p = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe');
  return fs.existsSync(p) ? p : 'tailscale';
};
const tsExec = (args) => new Promise((ok) => execFileTs(binTs(), args, { timeout: 15000, windowsHide: true },
  (e, out, err) => ok({ ok: !e, out: String(out || ''), err: String(err || e?.message || '') })));

export async function estadoTailscale(porta) {
  const st = await tsExec(['status', '--json']);
  if (!st.ok && /not found|ENOENT|não é reconhecido/i.test(st.err)) return { instalado: false, instalando: instalacaoTs.rodando, erroInstalacao: instalacaoTs.erro };
  let j = {};
  try { j = JSON.parse(st.out); } catch { return { instalado: true, logado: false, erro: st.err.trim().slice(0, 200) }; }
  const logado = j.BackendState === 'Running';
  const dns = String(j.Self?.DNSName || '').replace(/\.$/, '') || null;
  let servindo = false;
  if (logado) {
    const sv = await tsExec(['serve', 'status', '--json']);
    servindo = sv.ok && new RegExp(`127\\.0\\.0\\.1:${porta}|localhost:${porta}`).test(sv.out);
  }
  return { instalado: true, logado, dns, servindo, url: dns && servindo ? `https://${dns}` : null };
}

export async function ligarServeTailscale(porta, ligar = true) {
  const r = await tsExec(ligar ? ['serve', '--bg', `http://127.0.0.1:${porta}`] : ['serve', '--https=443', 'off']);
  const saida = `${r.out}\n${r.err}`;
  // primeira vez: o Serve precisa ser liberado na conta (o CLI mostra um link e fica esperando)
  const liberar = saida.match(/https:\/\/login\.tailscale\.com\/f\/serve\S*/);
  if (/serve is not enabled/i.test(saida) || liberar) {
    throw new Error(`O HTTPS do Tailscale ainda não foi liberado na sua conta. Abra ${liberar ? liberar[0] : 'o painel do Tailscale'}, confirme (aceite HTTPS Certificates/MagicDNS se pedir) e clique em Ligar de novo.`);
  }
  if (!r.ok) throw new Error(`tailscale serve falhou: ${saida.trim().split('\n').slice(-2).join(' ')}`);
  return estadoTailscale(porta);
}

// ---- Ativar do zero pela tela: instala (winget/brew) em segundo plano e faz o login abrindo o link no navegador.
import { spawn as spawnTs } from 'node:child_process';
const instalacaoTs = { rodando: false, erro: null };
export const statusInstalacaoTailscale = () => ({ ...instalacaoTs });

// comando de instalação por plataforma (null: sem instalação automática)
export function comandoInstalarTailscale(plataforma = process.platform) {
  if (plataforma === 'win32') return ['winget', ['install', '--id', 'Tailscale.Tailscale', '-e', '--silent', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity']];
  if (plataforma === 'darwin') return ['brew', ['install', '--cask', 'tailscale']];
  return null;
}

// Começa a instalação e volta na hora (pode levar minutos; a tela acompanha pelo GET /api/rede).
export function instalarTailscale({ plataforma = process.platform, exec = execFileTs } = {}) {
  if (instalacaoTs.rodando) return statusInstalacaoTailscale();
  const cmd = comandoInstalarTailscale(plataforma);
  if (!cmd) throw new Error('Neste sistema instale pelo terminal: curl -fsSL https://tailscale.com/install.sh | sh (pede sudo). Depois clique de novo.');
  Object.assign(instalacaoTs, { rodando: true, erro: null });
  exec(cmd[0], cmd[1], { timeout: 15 * 60_000, windowsHide: true, maxBuffer: 8 << 20 }, (e, out, err) => {
    const saida = `${out || ''}\n${err || ''}`;
    instalacaoTs.rodando = false;
    if (e && !/already installed|existing package|já instalad/i.test(saida)) {
      instalacaoTs.erro = e.code === 'ENOENT'
        ? `${cmd[0]} não encontrado: baixe o Tailscale em https://tailscale.com/download e clique de novo`
        : `a instalação falhou: ${saida.trim().split('\n').filter(Boolean).slice(-2).join(' ') || e.message}`;
      return;
    }
    // Windows: abre o app (ícone na bandeja) para o serviço ficar de pé
    const ipn = path.join(process.env.ProgramFiles || 'C:\Program Files', 'Tailscale', 'tailscale-ipn.exe');
    if (plataforma === 'win32' && fs.existsSync(ipn)) { try { spawnTs(ipn, [], { detached: true, stdio: 'ignore' }).unref(); } catch { /* */ } }
  });
  return statusInstalacaoTailscale();
}

export function abrirNoNavegador(url) {
  if (!/^https:\/\/login\.tailscale\.com\//.test(url)) return;
  if (process.platform === 'win32') spawnTs('rundll32', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  else spawnTs(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
}

// `tailscale login` mostra um link e fica esperando até a pessoa entrar. Devolve o link assim que aparece
// (o processo segue vivo e termina sozinho com o login); { url: null } se já estava logado.
let loginTs = null;
export function loginTailscale({ bin = binTs(), args = ['login'], espera = 20000 } = {}) {
  if (loginTs?.url) return Promise.resolve({ url: loginTs.url });
  return new Promise((ok, falha) => {
    const p = spawnTs(bin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    loginTs = { p, url: null };
    let txt = ''; let feito = false;
    const fim = (fn, v) => { if (!feito) { feito = true; clearTimeout(t); fn(v); } };
    const ler = (b) => {
      txt += b;
      const m = txt.match(/https:\/\/login\.tailscale\.com\/\S+/);
      if (m && loginTs) { loginTs.url = m[0]; fim(ok, { url: m[0] }); }
    };
    p.stdout.on('data', ler); p.stderr.on('data', ler);
    p.on('error', (e) => { loginTs = null; fim(falha, new Error(`tailscale login falhou: ${e.message}`)); });
    p.on('exit', (code) => { loginTs = null; fim(code === 0 ? ok : falha, code === 0 ? { url: null } : new Error(`tailscale login falhou: ${txt.trim().split('\n').slice(-1)[0] || `saiu com ${code}`}`)); });
    const t = setTimeout(() => { try { p.kill(); } catch { /* */ } fim(falha, new Error('o Tailscale não mostrou o link de login a tempo; entre pelo ícone dele na bandeja')); }, espera);
  });
}
