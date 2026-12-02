// Ferramentas que o Claude ganha dentro da tela: criar, listar e cancelar vigias desta conversa.
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';

const NOME = 'dev-area-tela';
const texto = (t) => ({ content: [{ type: 'text', text: t }] });

function descrever(v) {
  const prox = v.estado === 'ativo' ? `próxima checagem em ~${Math.max(0, Math.round((v.proxima - Date.now()) / 1000))}s` : v.estado;
  return `- [${v.id}] ${v.titulo} (${v.tipo}/${v.quando}) · ${v.situacao} · ${prox}${v.entao ? `\n  então: ${v.entao}` : ''}`;
}

export function ferramentasDeVigia({ vigias, sessao, aoCriar }) {
  const criar = tool('vigia_criar',
    `Cria um vigia que fica de olho em algo e, quando a condição acontecer, manda a instrução "entao" de volta para ESTA conversa
(você executa) e notifica o usuário. Prefira tipos baratos: pr, ci e comando não gastam tokens; claude (checagem com Haiku pelo
Chrome/web) só para o que não tem API (Slack, Teams, Jira, uma página). Confirme com o usuário antes de criar.
Tipos e "quando":
- pr: aprovado | ci-verde | ci-falhou | ci-terminou | comentario (novo comentário/review) | mergeado | fechado | mudou | pronto-merge. Precisa de "pr".
  pronto-merge + acao "merge" = AUTO MERGE: o servidor mergeia sozinho (gh pr merge) quando o PR ficar pronto (aprovado, CI verde, sem conflito);
  se o CI falhar ou der conflito, avisa a conversa e continua esperando. Só crie com pedido explícito do usuário para mergear.
- ci: terminou | sucesso | falhou. Precisa de "run" (id/URL) ou "branch" (vigia o próximo run da branch).
- comando: sucesso (exit 0) | falha | contem (saída contém "texto") | mudou (saída mudou). Precisa de "comando" (roda na pasta do projeto).
- claude: condicao. Precisa de "verificar" (o que olhar, com onde: canal do Slack, URL...) e "condicao" (quando disparar).
- script: linha (cada linha do stdout que bate o "filtro" dispara; repete por padrão) | saiu (dispara quando o script terminar).
  Como a ferramenta Monitor, mas durável: roda no servidor da tela, sem limite de 30 min, sobrevive à conversa fechada.
  Use para fluxo contínuo (tail -n0 -f de log, loop que emite uma linha por evento, websocket via script). O filtro (regex)
  deve cobrir sucesso E falha (silêncio não é sucesso). Use "tail -n0 -f" (não "tail -f"): o script reinicia se o servidor reiniciar.`,
    {
      tipo: z.enum(['pr', 'ci', 'comando', 'claude', 'script']),
      quando: z.string().describe('condição, conforme o tipo'),
      entao: z.string().describe('o que você deve fazer quando disparar, escrito como instrução concreta. Vazio = só avisar o usuário'),
      titulo: z.string().optional().describe('nome curto para a lista de vigias'),
      pr: z.string().optional().describe('número ou URL do PR'),
      repo: z.string().optional().describe('owner/repo, se não for o repo da pasta'),
      run: z.string().optional().describe('id ou URL do run do GitHub Actions'),
      branch: z.string().optional(),
      comando: z.string().optional().describe('comando de shell (PowerShell no Windows, bash no resto)'),
      texto: z.string().optional().describe('texto esperado na saída (quando=contem)'),
      verificar: z.string().optional().describe('tipo claude: o que verificar e onde'),
      condicao: z.string().optional().describe('tipo claude: quando disparar'),
      script: z.string().optional().describe('tipo script: script de longa duração (PowerShell no Windows, bash no resto); cada linha do stdout é um evento'),
      acao: z.enum(["merge"]).optional().describe("tipo pr: merge = o servidor faz o merge sozinho quando disparar (use com quando=pronto-merge)"),
      metodo: z.enum(["merge", "squash", "rebase"]).optional().describe("método do merge (padrão merge)"),
      filtro: z.string().optional().describe('tipo script: regex; só linhas que batem viram evento. Cubra sucesso e falha'),
      intervalo_segundos: z.number().optional().describe('padrão: pr 60, ci 45, comando 60, claude 600 (mínimo 300)'),
      repetir: z.boolean().optional().describe('continua vigiando depois de disparar (ex.: cada nova mensagem)'),
      horas: z.number().optional().describe('validade; padrão 72h'),
    },
    async (a) => {
      try {
        const v = await vigias.criar({
          tipo: a.tipo, quando: a.quando, entao: a.entao, acao: a.acao, metodo: a.metodo, titulo: a.titulo, intervalo: a.intervalo_segundos, repetir: a.repetir, horas: a.horas,
          alvo: { pr: a.pr, repo: a.repo, run: a.run, branch: a.branch, comando: a.comando, texto: a.texto, verificar: a.verificar, condicao: a.condicao, script: a.script, filtro: a.filtro },
          conversa: sessao.meta.id, pasta: sessao.meta.pasta,
        });
        aoCriar?.(v);
        return texto(`Vigia criado.\n${descrever(v)}\nSe a condição já estiver valendo, ele dispara em seguida.`);
      } catch (e) {
        return { ...texto(`Não criei o vigia: ${e.message}`), isError: true };
      }
    });

  const listar = tool('vigia_listar', 'Lista os vigias (desta conversa por padrão, ou todos).',
    { todos: z.boolean().optional() },
    async ({ todos }) => {
      const l = vigias.todas().filter((v) => todos || v.conversa === sessao.meta.id);
      return texto(l.length ? l.map(descrever).join('\n') : 'Nenhum vigia.');
    });

  const cancelar = tool('vigia_cancelar', 'Cancela um vigia pelo id.',
    { id: z.string() },
    async ({ id }) => {
      try { vigias.cancelar(id); return texto('Vigia cancelado.'); } catch (e) { return { ...texto(e.message), isError: true }; }
    });

  return {
    servidores: { [NOME]: createSdkMcpServer({ name: NOME, version: '1.0.0', tools: [criar, listar, cancelar] }) },
    permitidas: [`mcp__${NOME}__vigia_criar`, `mcp__${NOME}__vigia_listar`, `mcp__${NOME}__vigia_cancelar`],
  };
}
