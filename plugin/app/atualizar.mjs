// Atualização rápida do dev-area: baixa a versão nova do plugin (marketplace + plugin update) e troca o servidor
// da tela pela versão nova na mesma porta, sem perder nada (conversas, vigias, tarefas e config ficam no disco).
//
// Troca de servidor (handover):
//   1. o servidor antigo grava app/atualizacao.json (de, para, conversa) e sobe um "trocador" destacado (trocar.mjs);
//   2. o antigo encerra as sessões, fecha as portas e sai;
//   3. o trocador espera o antigo sair, sobe o server.mjs da versão nova (destacado) e confere /api/saude;
//      se a nova não subir em 40 s, sobe a antiga de novo (marca "falhou" no atualizacao.json);
//   4. o novo servidor lê atualizacao.json, avisa a conversa de onde veio o pedido e o navegador recarrega sozinho.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exec as execCb, spawn as spawnCb } from 'node:child_process';

export const PLUGIN_ID = 'dev-area@dev-area';
export const MARKETPLACE = 'dev-area';
export const COMANDO_PADRAO = `claude plugin marketplace update ${MARKETPLACE} && claude plugin update ${PLUGIN_ID}`;
const VERIFICAR_MS = 6 * 3600 * 1000;
const CACHE_MS = 30 * 60 * 1000;

export class ErroAtualizacao extends Error {
  constructor(msg, status = 400, extra = {}) { super(msg); this.status = status; Object.assign(this, extra); }
}

// "0.16.10" > "0.16.9"; pré-release ("1.0.0-beta") vale menos que a versão final.
export function compararVersoes(a, b) {
  const partes = (v) => {
    const [num, pre] = String(v || '0').trim().replace(/^v/, '').split('-', 2);
    return { n: num.split('.').map((x) => Number.parseInt(x, 10) || 0), pre: pre || '' };
  };
  const x = partes(a); const y = partes(b);
  for (let i = 0; i < Math.max(x.n.length, y.n.length); i++) {
    const d = (x.n[i] || 0) - (y.n[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre > y.pre ? 1 : -1;
}
const maior = (...vs) => vs.filter(Boolean).reduce((m, v) => (!m || compararVersoes(v, m) > 0 ? v : m), null);

export const dirConfigClaude = (env = process.env) => env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const lerJson = (arq) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return null; } };
const versaoDoPlugin = (dir) => lerJson(path.join(dir, '.claude-plugin', 'plugin.json'))?.version || null;

// Onde o Claude Code instalou o dev-area (a pasta muda a cada versão: cache/dev-area/dev-area/<versão>).
export function pluginInstalado({ configDir = dirConfigClaude() } = {}) {
  const j = lerJson(path.join(configDir, 'plugins', 'installed_plugins.json'));
  const lista = j?.plugins?.[PLUGIN_ID] || [];
  const inst = lista.find((x) => x.scope === 'user') || lista[0];
  if (!inst?.installPath || !fs.existsSync(path.join(inst.installPath, 'app', 'server.mjs'))) return null;
  return { dir: inst.installPath, versao: versaoDoPlugin(inst.installPath) || inst.version || null };
}

// Versão no clone local do marketplace (atualizado por "claude plugin marketplace update") + de onde ele vem.
export function marketplaceLocal({ configDir = dirConfigClaude() } = {}) {
  const km = lerJson(path.join(configDir, 'plugins', 'known_marketplaces.json'))?.[MARKETPLACE];
  if (!km) return null;
  const loc = km.installLocation;
  const entrada = loc && lerJson(path.join(loc, '.claude-plugin', 'marketplace.json'))?.plugins?.find((p) => p.name === 'dev-area');
  const sub = typeof entrada?.source === 'string' ? entrada.source.replace(/^\.\//, '') : 'plugin';
  return {
    versao: loc ? versaoDoPlugin(path.join(loc, sub)) : null,
    repo: km.source?.source === 'github' ? km.source.repo : null,
    ref: km.source?.ref || 'HEAD',
    sub,
  };
}

// Versão publicada no GitHub (sem baixar nada além do plugin.json). DEV_AREA_VERSAO_URL troca a URL; "off" desliga.
export async function versaoRemota({ repo, ref = 'HEAD', sub = 'plugin', url, fetcher = globalThis.fetch } = {}) {
  if (url === 'off') return null;
  const ler = async (alvo, headers) => {
    try {
      const r = await fetcher(alvo, { headers, signal: AbortSignal.timeout(8000) });
      return r.ok ? (await r.json()).version || null : null;
    } catch { return null; }
  };
  if (url) return ler(url);
  if (!repo) return null;
  // API primeiro: o raw.githubusercontent passa por CDN e fica alguns minutos com a versão antiga logo após um merge
  const api = `https://api.github.com/repos/${repo}/contents/${sub}/.claude-plugin/plugin.json${ref && ref !== 'HEAD' ? `?ref=${encodeURIComponent(ref)}` : ''}`;
  return (await ler(api, { accept: 'application/vnd.github.raw+json', 'user-agent': 'dev-area' }))
    || ler(`https://raw.githubusercontent.com/${repo}/${ref}/${sub}/.claude-plugin/plugin.json`);
}

// Conversas que não podem ser interrompidas por um reinício (permissões/perguntas pendentes não sobrevivem).
export function conversasOcupadas(lista) {
  const out = [];
  for (const s of lista || []) {
    const motivo = s.status === 'trabalhando' ? 'trabalhando'
      : s.status === 'esperando' || s.pendentes ? 'esperando você'
        : s.agentesAtivos ? `${s.agentesAtivos} agente${s.agentesAtivos > 1 ? 's' : ''} em segundo plano` : null;
    if (motivo) out.push({ id: s.id, titulo: s.titulo || 'conversa', motivo });
  }
  return out;
}
export const descreverOcupadas = (oc) => oc.map((o) => `"${o.titulo}" (${o.motivo})`).join(', ');

const semAnsi = (s) => String(s || '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').trim();
const fim = (s, n = 1500) => (s.length > n ? `…${s.slice(-n)}` : s);

// Roda o atualizador (padrão: marketplace update + plugin update). DEV_AREA_ATUALIZADOR troca o comando (testes).
export function rodarAtualizador({ env = process.env, exec = execCb } = {}) {
  const cmd = env.DEV_AREA_ATUALIZADOR || COMANDO_PADRAO;
  return new Promise((ok) => {
    exec(cmd, { timeout: 5 * 60_000, windowsHide: true, env, maxBuffer: 4 * 1024 * 1024 }, (e, out, err) => {
      ok({ ok: !e, saida: fim(semAnsi(`${out || ''}\n${err || ''}`)) });
    });
  });
}

// Dependências da versão nova (pasta nova no cache do Claude Code vem sem node_modules). Roda ANTES de derrubar a tela.
export function garantirDependencias(appDir, { exec = execCb } = {}) {
  if (fs.existsSync(path.join(appDir, 'node_modules', '@anthropic-ai', 'claude-agent-sdk'))) return Promise.resolve({ ok: true, instalou: false });
  return new Promise((ok) => {
    exec('npm install --omit=dev --no-audit --no-fund', { cwd: appDir, timeout: 5 * 60_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (e, out, err) => ok({ ok: !e, instalou: true, saida: fim(semAnsi(`${out || ''}\n${err || ''}`)) }));
  });
}

// Sobe o trocador destacado: ele sobrevive à saída deste servidor e faz a troca.
export function iniciarTrocador({ trocador, de, para, porta, pidAntigo, pendente, arqLog, log, env = process.env, spawn = spawnCb }) {
  const filho = spawn(process.execPath, [trocador, JSON.stringify({ de, para, porta, pidAntigo, pendente, arqLog })], {
    detached: true, stdio: ['ignore', log ?? 'ignore', log ?? 'ignore'], windowsHide: true, cwd: os.homedir(), env,
  });
  filho.unref();
  return filho.pid;
}

export const processoExiste = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

export async function esperarSair(pid, { ms = 30_000, existe = processoExiste, passo = 150 } = {}) {
  const ate = Date.now() + ms;
  while (existe(pid)) {
    if (Date.now() > ate) return false;
    await dormir(passo);
  }
  return true;
}

// O trocador: espera o antigo sair, sobe o novo e confere; se o novo não subir, volta o antigo.
// -> { ok, pid, voltou }
export async function trocarServidor({ de, para, porta, pidAntigo, pendente, log, env = process.env,
  spawn = spawnCb, existe = processoExiste, saude, prazoMs = 40_000, passo = 250 }) {
  await esperarSair(pidAntigo, { existe });
  const subir = (appDir) => {
    const f = spawn(process.execPath, [path.join(appDir, 'server.mjs')], {
      detached: true, stdio: ['ignore', log ?? 'ignore', log ?? 'ignore'], windowsHide: true, cwd: os.homedir(), env,
    });
    f.unref();
    return f.pid;
  };
  const esperarSaude = async (pid) => {
    const ate = Date.now() + prazoMs;
    while (Date.now() < ate) {
      const s = await saude().catch(() => null);
      if (s?.pid && s.pid !== pidAntigo) return s;
      if (pid && !existe(pid)) return null; // o processo novo morreu
      await dormir(passo);
    }
    return null;
  };
  const pid = subir(para);
  const s = await esperarSaude(pid);
  if (s) return { ok: true, pid: s.pid, versao: s.versao };
  // não subiu: volta a versão antiga e deixa registrado para ela avisar na tela
  try { if (existe(pid)) process.kill(pid); } catch { /* já morreu */ }
  if (pendente) {
    const p = lerJson(pendente) || {};
    fs.writeFileSync(pendente, JSON.stringify({ ...p, falhou: true }));
  }
  const pid2 = subir(de);
  const s2 = await esperarSaude(pid2);
  return { ok: false, voltou: !!s2, pid: s2?.pid || null };
}

// listen com novas tentativas enquanto a porta estiver ocupada (o servidor antigo ainda saindo).
export function escutar(servidor, porta, host, { tentativas = 40, intervalo = 250 } = {}) {
  return new Promise((ok, falha) => {
    let n = 0;
    const tentar = () => {
      const aoErro = (e) => {
        servidor.off('listening', aoOuvir);
        if (e.code === 'EADDRINUSE' && ++n < tentativas) setTimeout(tentar, intervalo);
        else falha(e);
      };
      const aoOuvir = () => { servidor.off('error', aoErro); ok(); };
      servidor.once('error', aoErro);
      servidor.once('listening', aoOuvir);
      servidor.listen(porta, host);
    };
    tentar();
  });
}

const FASES_OCUPADAS = ['baixando', 'preparando', 'reiniciando'];

// Estado e orquestração da atualização dentro do servidor da tela. Tudo injetável para testar.
export class Atualizador {
  constructor({ versaoAtual, appDir, porta, arqPendente, arqLog, log, sessoes, emitir, encerrar, env = process.env,
    configDir, exec, spawn, fetcher, intervaloLivre = 2000 }) {
    Object.assign(this, { versaoAtual, appDir, porta, arqPendente, arqLog, log, sessoes, emitir, encerrar, env, exec, spawn, fetcher, intervaloLivre });
    this.configDir = configDir || dirConfigClaude(env);
    this.st = { atual: versaoAtual, disponivel: null, temNova: false, verificadoEm: null, fase: 'ocioso' };
    this.cache = null;
  }

  estado() { return { ...this.st }; }
  mudar(campos) {
    Object.assign(this.st, campos);
    this.emitir?.({ k: 'atualizacao', atualizacao: this.estado() });
  }
  ocupadas() { return conversasOcupadas(this.sessoes()); }

  // Há versão nova? Compara a que está rodando com a instalada, o clone do marketplace e o GitHub.
  async verificar({ forcar = false } = {}) {
    if (!forcar && this.cache && Date.now() - this.cache < CACHE_MS) return this.estado();
    const inst = pluginInstalado({ configDir: this.configDir });
    const mk = marketplaceLocal({ configDir: this.configDir });
    const remota = await versaoRemota({ repo: mk?.repo, ref: mk?.ref, sub: mk?.sub, url: this.env.DEV_AREA_VERSAO_URL, fetcher: this.fetcher });
    const disponivel = maior(inst?.versao, mk?.versao, remota);
    this.cache = Date.now();
    this.mudar({ disponivel, temNova: !!disponivel && compararVersoes(disponivel, this.versaoAtual) > 0, verificadoEm: Date.now() });
    return this.estado();
  }
  agendarVerificacao() {
    const t1 = setTimeout(() => this.verificar().catch(() => {}), 15_000);
    const t2 = setInterval(() => this.verificar({ forcar: true }).catch(() => {}), VERIFICAR_MS);
    t1.unref?.(); t2.unref?.();
  }

  // Pede a atualização. quandoLivre: se houver conversa ocupada, baixa já e reinicia quando todas ficarem livres.
  iniciar({ quandoLivre = false, conversa = null, forcar = false } = {}) {
    if (FASES_OCUPADAS.includes(this.st.fase)) return this.estado(); // idempotente: já está em andamento
    if (this.st.fase === 'esperando-livre') {
      if (conversa) this.st.conversa = conversa;
      return this.estado();
    }
    const oc = this.ocupadas();
    if (oc.length && !quandoLivre) {
      throw new ErroAtualizacao(`Tem conversa em andamento: ${descreverOcupadas(oc)}. Espere terminar ou escolha "atualizar quando ficar livre".`, 409, { ocupadas: oc });
    }
    this.cancelado = false;
    this.mudar({ fase: 'baixando', mensagem: 'Baixando a versão nova…', erro: null, de: this.versaoAtual, para: null, conversa, quandoLivre, ocupadas: [] });
    this.rodando = this.executar({ forcar }).catch((e) => this.mudar({ fase: 'erro', erro: e.message, mensagem: null }));
    return this.estado();
  }

  cancelar() {
    if (this.st.fase !== 'esperando-livre') throw new ErroAtualizacao('não há atualização esperando para cancelar');
    this.cancelado = true;
    this.mudar({ fase: 'ocioso', mensagem: 'Atualização cancelada. A versão nova já está baixada: o próximo Atualizar é rápido.', ocupadas: [] });
    return this.estado();
  }

  async executar({ forcar }) {
    const r = await rodarAtualizador({ env: this.env, exec: this.exec });
    if (!r.ok) throw new Error(`A atualização falhou. ${r.saida || ''}`.trim());
    const inst = pluginInstalado({ configDir: this.configDir });
    if (!inst) throw new Error('Não achei o dev-area instalado no Claude Code (installed_plugins.json). Rode: claude plugin install dev-area@dev-area');
    const novaApp = path.join(inst.dir, 'app');
    const mesmaPasta = path.resolve(novaApp).toLowerCase() === path.resolve(this.appDir).toLowerCase();
    if (!forcar && (mesmaPasta || compararVersoes(inst.versao, this.versaoAtual) <= 0)) {
      this.cache = null;
      this.mudar({ fase: 'ocioso', temNova: false, disponivel: inst.versao, mensagem: `Já está na versão mais nova (${this.versaoAtual}).` });
      return;
    }
    this.mudar({ fase: 'preparando', para: inst.versao, mensagem: `Preparando a versão ${inst.versao}…` });
    const dep = await garantirDependencias(novaApp, { exec: this.exec });
    if (!dep.ok) throw new Error(`Não consegui instalar as dependências da versão ${inst.versao}. ${dep.saida || ''}`.trim());
    // espera todas as conversas ficarem livres (só no modo "quando ficar livre"; senão já estão)
    for (let oc = this.ocupadas(); oc.length; oc = this.ocupadas()) {
      if (this.cancelado) return;
      if (this.st.fase !== 'esperando-livre' || JSON.stringify(oc) !== JSON.stringify(this.st.ocupadas)) {
        this.mudar({ fase: 'esperando-livre', ocupadas: oc, mensagem: `Versão ${inst.versao} pronta. Reinicio quando ficar livre: ${descreverOcupadas(oc)}.` });
      }
      await dormir(this.intervaloLivre);
    }
    if (this.cancelado) return;
    this.mudar({ fase: 'reiniciando', ocupadas: [], mensagem: `Reiniciando na versão ${inst.versao}. Volto em segundos…` });
    fs.writeFileSync(this.arqPendente, JSON.stringify({ de: this.versaoAtual, para: inst.versao, dirDe: this.appDir, dirPara: novaApp, conversa: this.st.conversa || null, t: Date.now() }));
    await dormir(300); // deixa o evento chegar aos navegadores
    iniciarTrocador({ trocador: path.join(this.appDir, 'trocar.mjs'), de: this.appDir, para: novaApp, porta: this.porta,
      pidAntigo: process.pid, pendente: this.arqPendente, arqLog: this.arqLog, log: this.log ?? (this.arqLog ? fs.openSync(this.arqLog, 'a') : undefined), env: this.env, spawn: this.spawn });
    this.encerrar();
  }

  // No servidor que acabou de subir: o que veio de uma atualização? -> { ok, de, para, conversa } | null
  lerPendente(versaoAtual = this.versaoAtual) {
    const p = lerJson(this.arqPendente);
    if (!p) return null;
    fs.rmSync(this.arqPendente, { force: true });
    if (!p.t || Date.now() - p.t > 10 * 60_000) return null;
    const ok = !p.falhou && p.para === versaoAtual;
    if (ok) this.mudar({ fase: 'ocioso', mensagem: `Atualizado: ${p.de} → ${p.para}.`, de: p.de, para: p.para });
    else this.mudar({ fase: 'erro', erro: `A versão ${p.para} não subiu; a tela voltou para a ${versaoAtual}. Veja ~/.dev-area/app/servidor.log.` });
    return { ok, de: p.de, para: p.para, conversa: p.conversa };
  }
}
