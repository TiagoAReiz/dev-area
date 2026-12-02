// Git da tela: worktree por conversa e diff do que a conversa mudou.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';

const MAX_DIFF = 600 * 1024;     // acima disso o diff vem truncado
const MAX_NOVOS = 60;            // arquivos novos (não rastreados) com conteúdo no diff

export class ErroGit extends Error {}

export function git(args, cwd, { aceitar = [0], timeout = 60_000, max = 32 * 1024 * 1024 } = {}) {
  return new Promise((ok, falha) => {
    execFile('git', args, { cwd, timeout, maxBuffer: max, windowsHide: true, encoding: 'utf8' }, (erro, stdout, stderr) => {
      const codigo = erro ? (typeof erro.code === 'number' ? erro.code : 1) : 0;
      if (!aceitar.includes(codigo)) return falha(new ErroGit((stderr || erro?.message || '').trim() || `git ${args[0]} falhou`));
      ok(stdout);
    });
  });
}

export async function raizDoRepo(pasta) {
  try { return path.resolve((await git(['rev-parse', '--show-toplevel'], pasta)).trim()); } catch { return null; }
}

const slug = (s) => String(s || 'tarefa').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'tarefa';

// Cria uma worktree isolada para a conversa. Devolve { raiz, caminho, branch, base, baseSha }.
export async function criarWorktree(pasta, nome) {
  const raiz = await raizDoRepo(pasta);
  if (!raiz) throw new ErroGit('a pasta não é um repositório git');
  const base = (await git(['rev-parse', '--abbrev-ref', 'HEAD'], raiz)).trim();
  const baseSha = (await git(['rev-parse', 'HEAD'], raiz).catch(() => '')).trim();
  if (!baseSha) throw new ErroGit('o repositório ainda não tem nenhum commit');
  const id = crypto.randomBytes(2).toString('hex');
  const nomeCurto = `${slug(nome)}-${id}`;
  const branch = `dev-area/${nomeCurto}`;
  const area = process.env.DEV_AREA_HOME || path.join(os.homedir(), '.dev-area');
  const caminho = path.join(area, 'worktrees', path.basename(raiz), nomeCurto);
  fs.mkdirSync(path.dirname(caminho), { recursive: true });
  await git(['worktree', 'add', '-b', branch, caminho, baseSha], raiz);
  // subpasta: se a conversa foi aberta numa subpasta do repo, abre a mesma subpasta na worktree
  const sub = path.relative(raiz, path.resolve(pasta));
  return { raiz, caminho, pasta: sub && !sub.startsWith('..') ? path.join(caminho, sub) : caminho, branch, base: base === 'HEAD' ? baseSha.slice(0, 8) : base, baseSha };
}

// Script de setup do projeto (instalar dependências, copiar config local...): .dev-area/setup.ps1|.sh
export function scriptDeSetup(caminho) {
  const nomes = process.platform === 'win32' ? ['setup.ps1', 'setup.cmd', 'setup.sh'] : ['setup.sh', 'setup'];
  for (const n of nomes) {
    const arq = path.join(caminho, '.dev-area', n);
    if (fs.existsSync(arq)) return arq;
  }
  return null;
}

export async function removerWorktree({ raiz, caminho, branch }) {
  // No Windows a pasta pode ficar presa alguns segundos depois que um processo sai: tenta de novo.
  for (let tentativa = 1; ; tentativa++) {
    try {
      await git(['worktree', 'remove', '--force', caminho], raiz);
      break;
    } catch (e) {
      if (!fs.existsSync(caminho)) { await git(['worktree', 'prune'], raiz); break; } // apagada à mão: só limpa o registro
      // o git já tirou do registro mas a pasta ficou (arquivo preso no Windows): termina apagando a pasta
      if (/is not a working tree/i.test(e.message)) {
        try { fs.rmSync(caminho, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); await git(['worktree', 'prune'], raiz); break; } catch (x) { if (tentativa >= 5) throw x; }
      }
      if (tentativa >= 5) throw e;
      await new Promise((r) => setTimeout(r, 1000 * tentativa));
    }
  }
  // apaga a branch só se não tiver commits que não estão em nenhum outro lugar (-d recusa nesse caso)
  let branchApagada = false;
  try { await git(['branch', '-d', branch], raiz); branchApagada = true; } catch { /* tem commits próprios: fica */ }
  return { branchApagada };
}

// Diff do que mudou desde `baseSha` (commits + arquivos alterados + novos não rastreados).
export async function diffDesde(pasta, baseSha) {
  const raiz = await raizDoRepo(pasta);
  if (!raiz) return { repo: false };
  const base = baseSha || (await git(['rev-parse', 'HEAD'], raiz)).trim();
  const [numstat, nomes, novosTxt, branch, head] = await Promise.all([
    git(['diff', '--numstat', '-z', base], raiz),
    git(['diff', '--name-status', '-z', '-M', base], raiz),
    git(['ls-files', '--others', '--exclude-standard', '-z'], raiz),
    git(['rev-parse', '--abbrev-ref', 'HEAD'], raiz).then((s) => s.trim()).catch(() => ''),
    git(['rev-parse', 'HEAD'], raiz).then((s) => s.trim()).catch(() => ''),
  ]);
  const arquivos = new Map();
  // name-status -z: STATUS\0caminho\0 (ou R100\0velho\0novo\0)
  const ns = nomes.split('\0');
  for (let i = 0; i < ns.length - 1;) {
    const st = ns[i++];
    if (!st) continue;
    if (st.startsWith('R') || st.startsWith('C')) { const de = ns[i++]; const para = ns[i++]; arquivos.set(para, { caminho: para, de, status: 'R' }); }
    else { const c = ns[i++]; arquivos.set(c, { caminho: c, status: st[0] }); }
  }
  // numstat -z: add\tdel\tcaminho\0  (renomeado: add\tdel\t\0velho\0novo\0)
  const nt = numstat.split('\0');
  for (let i = 0; i < nt.length - 1;) {
    const [a, d, c] = nt[i++].split('\t');
    let cam = c;
    if (cam === '') { i++; cam = nt[i++]; }
    const f = arquivos.get(cam);
    if (f) { f.binario = a === '-'; f.add = Number(a) || 0; f.del = Number(d) || 0; }
  }
  let texto = await git(['diff', '--no-color', '--no-ext-diff', '-U3', '-M', base], raiz, { max: 64 * 1024 * 1024 });
  const novos = novosTxt.split('\0').filter(Boolean);
  for (const c of novos.slice(0, MAX_NOVOS)) {
    const st = fs.statSync(path.join(raiz, c), { throwIfNoEntry: false });
    if (!st?.isFile()) continue;
    // o git (inclusive o do Windows) entende "/dev/null"; o os.devNull do Windows ("\\.\nul") ele não entende
    const d = await git(['diff', '--no-color', '--no-index', '--', '/dev/null', c], raiz, { aceitar: [0, 1] }).catch(() => '');
    const add = (d.match(/^\+(?!\+\+)/gm) || []).length;
    arquivos.set(c, { caminho: c, status: '?', add, del: 0, binario: /^Binary files/m.test(d) });
    texto += d;
  }
  let truncado = false;
  if (texto.length > MAX_DIFF) { texto = texto.slice(0, MAX_DIFF); truncado = true; }
  const lista = [...arquivos.values()].sort((a, b) => a.caminho.localeCompare(b.caminho));
  return {
    repo: true, raiz, base, branch, head, arquivos: lista, texto, truncado,
    novosOmitidos: Math.max(0, novos.length - MAX_NOVOS),
    totais: { arquivos: lista.length, add: lista.reduce((t, f) => t + (f.add || 0), 0), del: lista.reduce((t, f) => t + (f.del || 0), 0) },
  };
}

// Volta um arquivo para como estava em `baseSha` (ou apaga, se ele não existia).
export async function descartarArquivo(pasta, baseSha, caminho) {
  const raiz = await raizDoRepo(pasta);
  if (!raiz) throw new ErroGit('não é um repositório git');
  const alvo = path.resolve(raiz, caminho);
  const rel = path.relative(raiz, alvo);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new ErroGit('caminho fora do repositório');
  const existiaNaBase = await git(['cat-file', '-e', `${baseSha}:${rel.split(path.sep).join('/')}`], raiz).then(() => true, () => false);
  if (existiaNaBase) {
    await git(['restore', `--source=${baseSha}`, '--staged', '--worktree', '--', rel], raiz);
  } else {
    await git(['rm', '--cached', '--quiet', '--ignore-unmatch', '--', rel], raiz).catch(() => {});
    fs.rmSync(alvo, { force: true });
  }
}
