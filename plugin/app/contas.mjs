// Várias contas por IA (ex.: duas assinaturas do Claude). Cada conta extra tem uma pasta de configuração própria
// (Claude: CLAUDE_CONFIG_DIR; Codex: CODEX_HOME) só com o login dela; plugins, skills e o histórico de conversas
// são compartilhados com a conta principal por junção de pasta, então dá para trocar de conta no meio da conversa
// e o Claude continua a mesma sessão. A conta "padrão" é a configuração normal (~/.claude, ~/.codex).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export class ErroConta extends Error {}
const IAS_COM_CONTA = ['claude', 'codex'];
// o que a conta extra do Claude enxerga da principal (o login, .credentials.json, fica separado)
const COMPARTILHADO_CLAUDE = ['plugins', 'projects', 'skills', 'agents', 'commands', 'file-history', 'todos', 'shell-snapshots'];
const COPIADO_CLAUDE = ['settings.json', 'CLAUDE.md'];
// Codex: as sessões ficam compartilhadas (retomar a conversa depois de trocar de conta); config.toml copiado
const COMPARTILHADO_CODEX = ['sessions'];
const COPIADO_CODEX = ['config.toml'];

export const dirPrincipal = (ia) => (ia === 'claude'
  ? process.env.CLAUDE_CONFIG_DIR_PRINCIPAL || path.join(os.homedir(), '.claude')
  : process.env.CODEX_HOME_PRINCIPAL || path.join(os.homedir(), '.codex'));

export class Contas {
  constructor({ arquivo, raiz }) {
    this.arquivo = arquivo; // DEV_AREA_HOME/app/contas.json
    this.raiz = raiz;       // DEV_AREA_HOME/contas
    try { this.cfg = JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { this.cfg = {}; }
    for (const ia of IAS_COM_CONTA) this.cfg[ia] = this.cfg[ia] || { lista: [], padrao: null };
  }

  salvar() { fs.writeFileSync(this.arquivo, JSON.stringify(this.cfg, null, 1)); }

  lista(ia) {
    const c = this.cfg[ia];
    if (!c) return [];
    return [{ id: null, nome: 'Principal', dir: dirPrincipal(ia), principal: true }, ...c.lista].map((x) => ({ ...x, padrao: (c.padrao || null) === x.id }));
  }

  pegar(ia, id) { return id ? this.cfg[ia]?.lista.find((x) => x.id === id) || null : null; }

  criar(ia, nome) {
    if (!IAS_COM_CONTA.includes(ia)) throw new ErroConta('contas extras só para Claude e Codex');
    nome = String(nome || '').trim().slice(0, 40);
    if (!nome) throw new ErroConta('dê um nome para a conta (ex.: Trabalho)');
    if (this.cfg[ia].lista.some((x) => x.nome.toLowerCase() === nome.toLowerCase())) throw new ErroConta('já existe uma conta com esse nome');
    const id = crypto.randomBytes(3).toString('hex');
    const dir = path.join(this.raiz, `${ia}-${id}`);
    fs.mkdirSync(dir, { recursive: true });
    const conta = { id, nome, dir, criada: Date.now() };
    this.cfg[ia].lista.push(conta);
    this.salvar();
    this.preparar(ia, conta);
    return conta;
  }

  remover(ia, id) {
    const c = this.cfg[ia];
    const conta = this.pegar(ia, id);
    if (!conta) throw new ErroConta('conta não encontrada');
    c.lista = c.lista.filter((x) => x.id !== id);
    if (c.padrao === id) c.padrao = null;
    this.salvar();
    // tira as junções antes de apagar (apagar pela junção apagaria a pasta da conta principal)
    for (const nome of [...COMPARTILHADO_CLAUDE, ...COMPARTILHADO_CODEX]) {
      const p = path.join(conta.dir, nome);
      try { if (fs.lstatSync(p).isSymbolicLink()) fs.unlinkSync(p); } catch { /* não existe */ }
    }
    // só apaga se não sobrou nenhuma junção (apagar por ela levaria a pasta da conta principal junto)
    const sobrou = fs.readdirSync(conta.dir).some((n) => { try { return fs.lstatSync(path.join(conta.dir, n)).isSymbolicLink(); } catch { return false; } });
    if (!sobrou) fs.rmSync(conta.dir, { recursive: true, force: true });
  }

  definirPadrao(ia, id) {
    if (id && !this.pegar(ia, id)) throw new ErroConta('conta não encontrada');
    this.cfg[ia].padrao = id || null;
    this.salvar();
  }

  padrao(ia) { return this.cfg[ia]?.padrao || null; }

  // Liga a pasta da conta extra ao que é compartilhado. Roda na criação e antes de cada uso (idempotente).
  preparar(ia, conta) {
    if (!conta) return;
    fs.mkdirSync(conta.dir, { recursive: true });
    const base = dirPrincipal(ia);
    const [compartilhado, copiado] = ia === 'claude' ? [COMPARTILHADO_CLAUDE, COPIADO_CLAUDE] : [COMPARTILHADO_CODEX, COPIADO_CODEX];
    for (const nome of compartilhado) {
      const alvo = path.join(base, nome);
      const link = path.join(conta.dir, nome);
      if (!fs.existsSync(alvo)) fs.mkdirSync(alvo, { recursive: true });
      if (fs.existsSync(link)) continue;
      fs.symlinkSync(alvo, link, 'junction'); // junção: não exige admin no Windows
    }
    for (const nome of copiado) {
      const de = path.join(base, nome);
      const para = path.join(conta.dir, nome);
      try { if (fs.existsSync(de) && (!fs.existsSync(para) || fs.statSync(de).mtimeMs > fs.statSync(para).mtimeMs)) fs.copyFileSync(de, para); } catch { /* segue */ }
    }
  }

  // Variáveis de ambiente para rodar a IA nessa conta ({} = conta principal).
  ambiente(ia, id) {
    const conta = this.pegar(ia, id);
    if (!conta) return {};
    this.preparar(ia, conta);
    return ia === 'claude' ? { CLAUDE_CONFIG_DIR: conta.dir } : ia === 'codex' ? { CODEX_HOME: conta.dir } : {};
  }

  publico() {
    const r = {};
    for (const ia of IAS_COM_CONTA) r[ia] = this.lista(ia).map(({ id, nome, principal, padrao }) => ({ id, nome, principal: !!principal, padrao }));
    return r;
  }
}


// Login de cada conta (sem ler credenciais: pergunta ao próprio CLI rodando com a pasta da conta)
import { execFile } from 'node:child_process';
export function statusLogin(ia, env, comando) {
  const { cmd, pre } = comando(ia === 'claude' ? 'claude' : 'codex');
  const args = ia === 'claude' ? [...pre, 'auth', 'status', '--json'] : [...pre, 'login', 'status'];
  return new Promise((ok) => execFile(cmd, args, { env: { ...process.env, ...env }, timeout: 20000, windowsHide: true }, (e, out, err) => {
    const t = String(out || '') + String(err || '');
    if (ia === 'claude') {
      try { const j = JSON.parse(String(out)); return ok({ logado: !!j.loggedIn, email: j.email || null, plano: j.subscriptionType || null }); } catch { return ok({ logado: false }); }
    }
    ok({ logado: /logged in/i.test(t) && !/not logged in/i.test(t), email: null, como: /api key/i.test(t) ? 'chave de API' : /chatgpt/i.test(t) ? 'conta ChatGPT' : null });
  }));
}
