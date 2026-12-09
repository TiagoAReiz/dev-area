// Orquestrador: regras de worktree dos agentes, relatório do turno e as ferramentas agente_* da conversa principal.
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import os from 'node:os';
import path from 'node:path';
import { resumoParaPassagem } from './sessoes.mjs';

export const MAX_AGENTES = 4;

const texto = (t) => ({ content: [{ type: 'text', text: t }] });
const erro = (t) => ({ ...texto(t), isError: true });

// minúsculas, "/" como separador, "/c/x" = "c:/x", sem "." e ".." e sem barra final
function norm(p) {
  let s = String(p).replace(/\\/g, '/');
  const m = s.match(/^\/([a-zA-Z])(\/.*)?$/);
  if (m) s = `${m[1]}:${m[2] || '/'}`;
  s = path.posix.normalize(s.toLowerCase());
  return s.length > 1 ? s.replace(/\/+$/, '') : s;
}

function dentro(p, base) {
  const a = norm(p);
  const b = norm(base);
  return a === b || a.startsWith(b.endsWith('/') ? b : `${b}/`);
}

// Motivo (string) se a ação sai da pasta do agente; null se pode rodar liberado.
export function foraDaWorktree(ferramenta, input, raiz) {
  input = input || {};
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(ferramenta)) {
    const alvo = ferramenta === 'NotebookEdit' ? input.notebook_path : input.file_path;
    if (!alvo) return null;
    const bruto = String(alvo).replace(/\\/g, '/');
    const abs = /^([a-zA-Z]:)?\//.test(bruto) ? bruto : `${String(raiz).replace(/\\/g, '/')}/${bruto}`;
    return dentro(abs, raiz) ? null : `escreve fora da worktree: ${alvo}`;
  }
  if (ferramenta === 'Bash') {
    const cmd = String(input.command || '');
    if (/\bgit\s+push\b/.test(cmd)) return 'git push';
    if (/\bgh\s+(pr\s+(create|merge|comment|review|close|edit)|issue\s+(create|comment|close|edit)|release\s+create|api\b)/.test(cmd)) return 'ação no GitHub';
    const drives = cmd.match(/[A-Za-z]:[\\/][^\s"'`;|&<>]*/g) || [];
    // tira os caminhos de drive antes de procurar "/c/x", para "C:/a/b" não virar "/a/b"
    const resto = cmd.replace(/[A-Za-z]:[\\/][^\s"'`;|&<>]*/g, ' ');
    const unix = resto.match(/(?<![\w.])\/[a-z]\/[^\s"'`;|&<>]*/g) || [];
    const tmp = os.tmpdir();
    for (const c of [...drives, ...unix]) {
      if (!dentro(c, raiz) && !dentro(c, tmp)) return `mexe fora da worktree: ${c}`;
    }
  }
  return null;
}

// Texto do último bloco k:'texto' depois do último k:'user' dos eventos; '' se não houver.
export function relatorioDoTurno(eventos, limite = 1500) {
  const evs = eventos || [];
  let ini = -1;
  for (let i = evs.length - 1; i >= 0; i--) if (evs[i].k === 'user') { ini = i; break; }
  let t = '';
  for (let i = evs.length - 1; i > ini; i--) if (evs[i].k === 'texto') { t = String(evs[i].texto || ''); break; }
  return t.length > limite ? `${t.slice(0, limite)}…` : t;
}

export function instrucoesDoOrquestrador() {
  return `- Agentes: você é o orquestrador desta conversa. Para trabalho separável (implementar, pesquisar, testar, operar Chrome/PC),
  crie agentes Claude com agente_criar (sonnet por padrão; opus só para tarefa pesada; até ${MAX_AGENTES} ativos, o resto entra na fila).
  O agente NÃO viu a conversa: a tarefa precisa ser autocontida (objetivo, arquivos, restrições, critério de pronto).
  Cada agente roda liberado na própria worktree, aparece na lateral e, ao terminar, manda um relatório curto como
  mensagem "🤖 Agente ...". Mantenha seu contexto enxuto: leia o relatório, use agente_detalhes só se precisar e leve ao
  usuário só o que importa. Pedidos de permissão dos agentes chegam aqui: responda com agente_responder. Push, PR e
  mensagens só com ok do usuário, salvo se ele já autorizou nesta conversa. Para juntar o trabalho, faça o merge da
  branch do agente (o nome está em agente_listar).`;
}

export function instrucoesDoAgente(pasta) {
  return `# Agente do orquestrador
Você é um agente disparado pela conversa principal da tela (o orquestrador); não fala direto com o usuário.
Trabalhe sozinho até terminar, sem AskUserQuestion: se faltar informação, termine e diga o que falta.
Você roda liberado dentro de ${pasta}. Escrever fora dela, git push e ações no GitHub passam pelo orquestrador (pode demorar).
Commite o trabalho na sua branch quando fizer sentido; nunca dê push.
Termine SEMPRE com um relatório curto (até 10 linhas):
Feito: ...
Resultado: ...
Bloqueio: ... (ou nenhum)
Precisa de: ... (ou nada)`;
}

const ESTADOS = { fila: 'fila', trabalhando: 'rodando', esperando: 'precisa de resposta', pronta: 'pronto', erro: 'erro', parada: 'parado', limite: 'limite' };

export function ferramentasDeOrquestrador({ sessao }) {
  const meu = sessao.meta.id;
  const filho = (id) => {
    const ag = sessao.g.pegar(id);
    return ag && ag.meta.pai === meu ? ag : null;
  };
  const desconhecido = () => erro('id desconhecido');

  const criar = tool('agente_criar',
    `Cria um agente Claude (sessão própria, liberada na worktree dele) para um trabalho separável. Volta na hora; o relatório
chega nesta conversa quando ele terminar. A tarefa precisa ser autocontida: o agente não viu a conversa.`,
    {
      tarefa: z.string().describe('prompt autocontido: objetivo, arquivos, restrições, critério de pronto'),
      titulo: z.string().describe('nome curto para a lateral'),
      pasta: z.string().optional().describe('pasta/repo base (padrão: a desta conversa)'),
      modelo: z.enum(['sonnet', 'opus', 'haiku']).optional().describe('padrão sonnet'),
      worktree: z.boolean().optional().describe('cria uma worktree própria (padrão true)'),
    },
    async (a) => {
      const base = a.pasta || sessao.meta.worktree?.raiz || sessao.meta.pasta;
      const modelo = a.modelo || 'sonnet';
      const ativos = sessao.g.ativosDe(meu);
      const opcoes = { pasta: base, modelo, modo: 'bypassPermissions', titulo: `🤖 ${a.titulo}`, pai: meu, tarefa: a.tarefa };
      let ag;
      let aviso = '';
      try {
        ag = await sessao.g.criar({ ...opcoes, worktree: a.worktree ?? true });
      } catch (e) {
        if (a.worktree === false) return erro(`Não criei o agente: ${e.message}`);
        try {
          ag = await sessao.g.criar({ ...opcoes, worktree: false });
          aviso = ` Aviso: a worktree falhou (${e.message}); ele roda direto na pasta.`;
        } catch (e2) {
          return erro(`Não criei o agente: ${e2.message}`);
        }
      }
      const id = ag.meta.id;
      if (ativos >= MAX_AGENTES) {
        ag.mudar({ status: 'fila' });
        return texto(`Agente [${id}] na fila (${MAX_AGENTES} rodando)${aviso}`);
      }
      ag.enviar({ texto: a.tarefa, conteudo: a.tarefa, origem: 'principal' });
      const branch = ag.meta.worktree?.branch || 'sem worktree';
      return texto(`Agente [${id}] criado em ${ag.meta.pasta}, branch ${branch}. O relatório chega aqui quando terminar; siga com outra coisa.${aviso}`);
    });

  const listar = tool('agente_listar', 'Lista os agentes desta conversa (estado, modelo, branch e relatório).', {},
    async () => {
      const l = sessao.g.filhos(meu);
      if (!l.length) return texto('Nenhum agente.');
      return texto(l.map((ag) => {
        const m = ag.meta;
        const rel = String(m.agente?.relatorio || '').replace(/\s+/g, ' ').slice(0, 200);
        return `- [${m.id}] ${m.titulo} · ${ESTADOS[m.status] || m.status} · ${m.modelo || '-'} · ${m.worktree?.branch || 'sem worktree'} · ${rel}`;
      }).join('\n'));
    });

  const mensagem = tool('agente_mensagem', 'Manda uma instrução a um agente (ajuste, nova tarefa, continuação).',
    { id: z.string(), texto: z.string() },
    async ({ id, texto: t }) => {
      const ag = filho(id);
      if (!ag) return desconhecido();
      if (ag.meta.status === 'fila') return erro('O agente está na fila e ainda não começou.');
      ag.enviar({ texto: t, conteudo: t, origem: 'principal' });
      return texto('Enviado.');
    });

  const detalhes = tool('agente_detalhes', 'Mostra o que o agente fez (resumo da conversa dele) e as pendências abertas. Use só se o relatório não bastar.',
    { id: z.string(), max_caracteres: z.number().optional().describe('padrão 6000') },
    async ({ id, max_caracteres }) => {
      const ag = filho(id);
      if (!ag) return desconhecido();
      const pend = [...ag.pendentes.keys()];
      return texto(`${resumoParaPassagem(ag.eventos(), max_caracteres || 6000)}\n\nPendências abertas: ${pend.length ? pend.join(', ') : 'nenhuma'}`);
    });

  const responder = tool('agente_responder', 'Responde a um pedido de permissão de um agente (escrever fora da worktree, git push, GitHub).',
    { id: z.string(), pedido: z.string(), decisao: z.enum(['permitir', 'negar']), mensagem: z.string().optional() },
    async ({ id, pedido, decisao, mensagem }) => {
      const ag = filho(id);
      if (!ag) return desconhecido();
      try {
        ag.responder(pedido, { decisao, mensagem });
        return texto(decisao === 'permitir' ? 'Permitido.' : 'Negado.');
      } catch (e) {
        return erro(e.message);
      }
    });

  const parar = tool('agente_parar', 'Para um agente (ou tira da fila).',
    { id: z.string() },
    async ({ id }) => {
      const ag = filho(id);
      if (!ag) return desconhecido();
      await ag.parar();
      ag.mudar({ status: 'parada' });
      sessao.g.proximoDaFila(meu);
      return texto('Parado.');
    });

  return [criar, listar, mensagem, detalhes, responder, parar];
}
