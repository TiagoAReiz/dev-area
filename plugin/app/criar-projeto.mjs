// Criar projeto novo pela tela (como o antigo `project create`): pasta no workfolder com git e commit inicial,
// memória do projeto nos dados do dev-area (modelos da skill memoria) + CLAUDE.md apontando para ela, e repo no
// GitHub via gh (privado por padrão; "local" não cria repo). A conversa seguinte faz o kickoff.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

export class ErroProjeto extends Error {}
export const NOME_OK = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const rodar = (cmd, args, cwd, timeout = 120_000) => new Promise((ok) => execFile(cmd, args, { cwd, timeout, windowsHide: true },
  (e, out, err) => ok({ ok: !e, out: String(out || '').trim(), err: String(err || e?.message || '').trim() })));

export function problemaNoNome(nome, { workfolder, dados }) {
  if (!nome) return 'o nome não pode ser vazio';
  if (!NOME_OK.test(nome)) return 'use só minúsculas, números e hífens (ex.: meu-app)';
  if (fs.existsSync(path.join(workfolder, nome))) return `a pasta ${path.join(workfolder, nome)} já existe`;
  if (dados && fs.existsSync(path.join(dados, nome))) return `a memória "${nome}" já existe nos dados do dev-area`;
  return null;
}

function aplicarModelo(arq, nome, hoje) { return fs.readFileSync(arq, 'utf8').replaceAll('{{NOME}}', nome).replaceAll('{{DATA}}', hoje); }

// Memória do projeto (mesmo layout da skill memoria) + linha no índice. Devolve true se criou.
export function criarMemoria({ nome, descricao, dados, modelos, hoje }) {
  if (!dados || !fs.existsSync(dados)) return false;
  const dir = path.join(dados, nome);
  fs.mkdirSync(path.join(dir, 'specs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'specs', '.gitkeep'), '');
  const pasta = path.join(modelos, 'memory');
  for (const f of fs.readdirSync(pasta).filter((x) => x.endsWith('.md.tpl'))) {
    fs.writeFileSync(path.join(dir, f.replace(/\.tpl$/, '')), aplicarModelo(path.join(pasta, f), nome, hoje));
  }
  const indice = path.join(dados, 'README.md');
  if (fs.existsSync(indice)) {
    const linha = `- [${nome}](${nome}/README.md): ${descricao || '_descreva em 1 linha_'}`;
    let t = fs.readFileSync(indice, 'utf8');
    const marca = /<!-- dev-area:memoria adiciona linhas abaixo deste marcador -->\r?\n/;
    t = marca.test(t) ? t.replace(marca, (m) => `${m}${linha}\n`) : `${t.replace(/\s*$/, '')}\n${linha}\n`;
    fs.writeFileSync(indice, t);
  }
  return true;
}

export async function criarProjeto({ nome, descricao = '', visibilidade = 'privado', workfolder, dados, modelos, hoje = new Date().toISOString().slice(0, 10), progresso = () => {} }) {
  nome = String(nome || '').trim();
  const prob = problemaNoNome(nome, { workfolder, dados });
  if (prob) throw new ErroProjeto(prob);
  if (!['privado', 'publico', 'local'].includes(visibilidade)) throw new ErroProjeto('visibilidade: privado, publico ou local');
  const pasta = path.join(workfolder, nome);
  const avisos = [];

  progresso('Criando a pasta e o git…');
  fs.mkdirSync(pasta, { recursive: true });
  let r = await rodar('git', ['init', '-q', '-b', 'main'], pasta);
  if (!r.ok) throw new ErroProjeto(`git init falhou: ${r.err}`);
  fs.writeFileSync(path.join(pasta, 'README.md'), `# ${nome}\n${descricao ? `\n${descricao}\n` : ''}`);
  fs.writeFileSync(path.join(pasta, 'CLAUDE.md'), aplicarModelo(path.join(modelos, 'CLAUDE.md.tpl'), nome, hoje));

  progresso('Criando a memória do projeto…');
  const memoria = criarMemoria({ nome, descricao, dados, modelos, hoje });
  if (memoria) {
    // a pasta de dados costuma ser um repo git (sincroniza entre PCs): commita e tenta mandar
    const g = (args) => rodar('git', args, dados);
    if ((await g(['rev-parse', '--is-inside-work-tree'])).ok) {
      await g(['add', '--', nome, 'README.md']);
      const c = await g(['commit', '-q', '-m', `memory(${nome}): cria projeto`, '--', nome, 'README.md']);
      if (c.ok && (await g(['remote'])).out) { if (!(await g(['push', '-q'])).ok) avisos.push('memória commitada, mas o push dos dados falhou'); }
    }
  } else avisos.push('pasta de dados do dev-area não encontrada: memória não criada (rode /dev-area:setup)');

  r = await rodar('git', ['add', 'README.md', 'CLAUDE.md'], pasta);
  r = await rodar('git', ['commit', '-q', '-m', 'Initial commit'], pasta);
  if (!r.ok) throw new ErroProjeto(`commit inicial falhou (git user.name/email configurados?): ${r.err}`);

  let repo = null;
  if (visibilidade !== 'local') {
    progresso(`Criando o repositório no GitHub (${visibilidade})…`);
    r = await rodar('gh', ['repo', 'create', nome, visibilidade === 'publico' ? '--public' : '--private', '--source=.', '--remote=origin', '--push'], pasta, 180_000);
    if (r.ok) repo = (r.out.match(/https:\/\/github\.com\/\S+/) || [null])[0];
    else avisos.push(`não consegui criar o repo no GitHub (o projeto local ficou pronto): ${r.err.split('\n').slice(-1)[0]}`);
  }
  return { pasta, nome, repo, memoria, avisos };
}
