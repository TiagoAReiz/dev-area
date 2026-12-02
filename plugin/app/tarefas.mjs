// Quadro de tarefas: a fazer → rodando → revisão → feito.
// Iniciar um card abre uma (ou N, no "melhor de N") conversa em worktree própria com o pedido da tarefa.
import fs from 'node:fs';
import crypto from 'node:crypto';

export const COLUNAS = ['fazer', 'rodando', 'revisao', 'feito'];
export class ErroTarefa extends Error {}

export class Tarefas {
  constructor({ arquivo, emitir }) {
    this.arquivo = arquivo;
    this.emitir = emitir;
    try { this.lista = JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { this.lista = []; }
  }

  salvar() { fs.writeFileSync(this.arquivo, JSON.stringify(this.lista, null, 1)); }
  todas() { return [...this.lista].sort((a, b) => (a.ordem ?? a.criada) - (b.ordem ?? b.criada)); }
  pegar(id) { const t = this.lista.find((x) => x.id === id); if (!t) throw new ErroTarefa('tarefa não encontrada'); return t; }
  publicar(t, acao) { this.salvar(); this.emitir({ k: 'tarefa', tarefa: t, acao }); return t; }

  criar({ titulo, descricao, pasta, modelo, origem }) {
    if (!String(titulo || '').trim()) throw new ErroTarefa('dê um título para a tarefa');
    if (!pasta) throw new ErroTarefa('escolha o projeto (pasta)');
    // não duplica issue já importada no mesmo projeto
    if (origem?.url && this.lista.some((t) => t.origem?.url === origem.url)) throw new ErroTarefa('essa issue já está no quadro');
    const agora = Date.now();
    const t = {
      id: crypto.randomBytes(5).toString('hex'), titulo: String(titulo).trim().slice(0, 160), descricao: String(descricao || '').slice(0, 20_000),
      pasta, modelo: modelo || '', origem: origem || null, coluna: 'fazer', conversas: [], criada: agora, atualizada: agora, ordem: agora,
    };
    this.lista.push(t);
    return this.publicar(t, 'criada');
  }

  mudar(id, campos) {
    const t = this.pegar(id);
    if (campos.coluna !== undefined && !COLUNAS.includes(campos.coluna)) throw new ErroTarefa('coluna inválida');
    for (const k of ['titulo', 'descricao', 'coluna', 'modelo', 'ordem', 'escolhida']) if (campos[k] !== undefined) t[k] = campos[k];
    t.atualizada = Date.now();
    return this.publicar(t, 'mudou');
  }

  apagar(id) {
    const t = this.pegar(id);
    this.lista = this.lista.filter((x) => x.id !== id);
    this.salvar();
    this.emitir({ k: 'tarefa', tarefa: t, acao: 'apagada' });
  }

  // texto que a conversa recebe ao iniciar a tarefa
  pedido(t, { versao, total }) {
    const partes = [`Tarefa do quadro: **${t.titulo}**`];
    if (t.descricao) partes.push(t.descricao);
    if (t.origem?.url) partes.push(`Origem: ${t.origem.url}`);
    if (total > 1) partes.push(`(Você é a versão ${versao} de ${total} rodando em paralelo, cada uma na sua branch. Siga sua própria abordagem; o usuário vai comparar e escolher.)`);
    partes.push('Implemente nesta branch. Ao terminar, resuma o que mudou, como testar e o que ficou de fora. Não abra PR sem eu pedir.');
    return partes.join('\n\n');
  }

  // conversa mudou de estado: card "rodando" vai para "revisão" quando todas as versões terminaram
  aoMudarConversa(meta) {
    for (const t of this.lista) {
      if (t.coluna !== 'rodando' || !t.conversas.some((c) => c.id === meta.id)) continue;
      const c = t.conversas.find((x) => x.id === meta.id);
      if (c.status === meta.status && c.agentes === (meta.agentesAtivos || 0)) continue; // nada relevante mudou
      c.status = meta.status;
      c.agentes = meta.agentesAtivos || 0;
      const todasProntas = t.conversas.every((x) => ['pronta', 'erro', 'parada'].includes(x.status) && !x.agentes);
      if (todasProntas) { t.coluna = 'revisao'; t.atualizada = Date.now(); }
      this.publicar(t, 'mudou');
    }
  }
}
