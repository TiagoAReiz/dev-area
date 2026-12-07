// Projetos para o seletor da tela: repos do GitHub (via gh, como o antigo comando `project`) + repos que já
// estão no computador. Um repo do GitHub que ainda não está clonado é clonado com `gh repo clone` no workfolder
// (padrão: Documentos/Projetos).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

const REPO_OK = /^[A-Za-z0-9-]+\/(?!\.\.?$)[\w.-]+$/;
const exec = (cmd, args, { cwd, timeout = 20000 } = {}) => new Promise((ok) => execFile(cmd, args, { cwd, timeout, windowsHide: true, maxBuffer: 8 << 20 },
  (e, out, err) => ok({ ok: !e, out: String(out || '').trim(), err: String(err || e?.message || '').trim() })));

// https://github.com/o/r(.git) | git@github.com:o/r(.git) -> o/r
export function repoDoRemote(url) {
  const m = String(url || '').match(/github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

export class Projetos {
  constructor({ pastasLocais, workfolder }) {
    this.pastasLocais = pastasLocais; // () => [caminhos de repos/pastas conhecidos, mais recentes primeiro]
    this.workfolder = workfolder;     // () => pasta onde clonar
    this.cacheGh = null;
    this.cacheRemote = new Map();     // pasta -> owner/repo | null
  }

  async remoteDe(pasta) {
    if (this.cacheRemote.has(pasta)) return this.cacheRemote.get(pasta);
    const r = await exec('git', ['remote', 'get-url', 'origin'], { cwd: pasta, timeout: 5000 });
    const repo = r.ok ? repoDoRemote(r.out) : null;
    this.cacheRemote.set(pasta, repo);
    return repo;
  }

  async doGithub({ forcar } = {}) {
    if (!forcar && this.cacheGh && Date.now() - this.cacheGh.t < 5 * 60_000) return this.cacheGh;
    const campos = 'nameWithOwner,description,isPrivate,pushedAt,isArchived';
    const eu = await exec('gh', ['repo', 'list', '--limit', '200', '--json', campos]);
    if (!eu.ok) return (this.cacheGh = { t: Date.now(), repos: [], erro: /auth|login/i.test(eu.err) ? 'gh não está logado (rode: gh auth login)' : 'gh indisponível (instale o GitHub CLI e rode gh auth login)' });
    let repos = JSON.parse(eu.out || '[]');
    const orgs = await exec('gh', ['api', 'user/orgs', '--jq', '.[].login']);
    for (const org of (orgs.ok ? orgs.out.split('\n').filter(Boolean) : []).slice(0, 10)) {
      const r = await exec('gh', ['repo', 'list', org, '--limit', '100', '--json', campos]);
      if (r.ok) repos = repos.concat(JSON.parse(r.out || '[]'));
    }
    return (this.cacheGh = { t: Date.now(), repos: repos.filter((r) => !r.isArchived) });
  }

  async listar({ forcar } = {}) {
    const locais = [...new Set(this.pastasLocais())].filter((p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } });
    const [gh, remotes] = await Promise.all([this.doGithub({ forcar }), Promise.all(locais.map((p) => this.remoteDe(p)))]);
    const porRepo = new Map();
    const itens = [];
    locais.forEach((pasta, i) => {
      const repo = remotes[i];
      if (repo && porRepo.has(repo.toLowerCase())) return; // mesmo repo em duas pastas: fica a mais recente
      const it = { repo, nome: repo ? repo.split('/')[1] : path.basename(pasta), pasta, local: true, ordem: i };
      if (repo) porRepo.set(repo.toLowerCase(), it);
      itens.push(it);
    });
    for (const r of gh.repos) {
      const ja = porRepo.get(r.nameWithOwner.toLowerCase());
      if (ja) { Object.assign(ja, { descricao: r.description || '', privado: r.isPrivate, atualizado: r.pushedAt }); continue; }
      itens.push({ repo: r.nameWithOwner, nome: r.nameWithOwner.split('/')[1], pasta: null, local: false,
        descricao: r.description || '', privado: r.isPrivate, atualizado: r.pushedAt });
    }
    // no computador primeiro (na ordem de uso), depois o GitHub pelo push mais recente
    itens.sort((a, b) => (a.local !== b.local ? (a.local ? -1 : 1)
      : a.local ? a.ordem - b.ordem : String(b.atualizado || '').localeCompare(String(a.atualizado || ''))));
    return { projetos: itens.map(({ ordem, ...x }) => x), gh: gh.erro ? { ok: false, erro: gh.erro } : { ok: true } };
  }

  // garante uma cópia local do repo; devolve a pasta
  async clonar(repo) {
    if (!REPO_OK.test(String(repo || ''))) throw new Error('repo inválido (use dono/nome)');
    const { projetos } = await this.listar();
    const ja = projetos.find((p) => p.repo?.toLowerCase() === repo.toLowerCase() && p.pasta);
    if (ja) return { pasta: ja.pasta, clonado: false };
    const base = this.workfolder();
    fs.mkdirSync(base, { recursive: true });
    const destino = path.join(base, repo.split('/')[1]);
    if (fs.existsSync(destino)) {
      const atual = await this.remoteDe(destino);
      if (atual?.toLowerCase() === repo.toLowerCase()) return { pasta: destino, clonado: false };
      throw new Error(`${destino} já existe e não é ${repo}`);
    }
    const r = await exec('gh', ['repo', 'clone', repo, destino, '--', '-q'], { timeout: 10 * 60_000 });
    if (!r.ok) throw new Error(`falhou ao clonar ${repo}: ${r.err.split('\n').slice(-2).join(' ')}`);
    this.cacheRemote.set(destino, repo);
    return { pasta: destino, clonado: true };
  }
}

// Pasta Documentos de verdade: no Windows pode estar movida (OneDrive, outro disco); no Linux vem do xdg-user-dir.
import { execFileSync } from 'node:child_process';
let cacheDocs = null;
export function pastaDocumentos({ plataforma = process.platform, home = os.homedir(), env = process.env, rodar = execFileSync } = {}) {
  const ler = (cmd, args) => { try { return String(rodar(cmd, args, { encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })).trim(); } catch { return ''; } };
  let d = '';
  if (plataforma === 'win32') {
    const m = ler('reg', ['query', 'HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders', '/v', 'Personal']).match(/Personal\s+REG_(?:EXPAND_)?SZ\s+(.+)/i);
    if (m) d = m[1].trim().replace(/%([^%]+)%/g, (x, v) => env[v] ?? env[Object.keys(env).find((k) => k.toLowerCase() === v.toLowerCase())] ?? x);
  } else if (plataforma === 'linux') d = ler('xdg-user-dir', ['DOCUMENTS']);
  const absoluto = plataforma === 'win32' ? path.win32.isAbsolute(d) : path.posix.isAbsolute(d);
  return d && !d.includes('%') && absoluto && d !== home ? d : path.join(home, 'Documents');
}
// onde clonar e criar projetos: WORKFOLDER, senão Documentos/Projetos
export const workfolderPadrao = () => process.env.WORKFOLDER || path.join(cacheDocs ??= pastaDocumentos(), 'Projetos');
