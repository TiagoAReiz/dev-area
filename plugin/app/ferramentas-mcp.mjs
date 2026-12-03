// Ferramentas que o Claude ganha dentro da tela: criar, listar e cancelar vigias desta conversa.
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import crypto from 'node:crypto';
import { IAS, executar, estadoContas } from './ias.mjs';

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

  const ia = ferramentasDeIa({ sessao });
  const todas = [criar, listar, cancelar, ...ia];
  return {
    servidores: { [NOME]: createSdkMcpServer({ name: NOME, version: '1.0.0', tools: todas }) },
    permitidas: todas.map((t) => `mcp__${NOME}__${t.name}`),
  };
}

// ---- subagentes de outras IAs (Codex, Gemini): rodam em segundo plano, aparecem no painel de agentes e
// o resultado volta para esta conversa como mensagem quando terminam.
const execucoes = new Map(); // id -> { ia, descricao, status, texto, sessao, controle, conversa }

export function ferramentasDeIa({ sessao }) {
  const iniciar = tool('ia_agente_iniciar',
    `Dispara um subagente de OUTRA IA (Codex ou Gemini, outras assinaturas) em segundo plano, para distribuir a carga.
Volta na hora com o id; o subagente aparece no painel de agentes da tela e, quando terminar, o resultado chega nesta conversa
como mensagem ("🤖 Agente ... terminou"). Pode disparar vários em paralelo e seguir trabalhando.
Use para tarefas independentes e bem especificadas (pesquisa/análise de código, revisão de diff, testes, refactor mecânico,
segunda opinião). A outra IA NÃO viu a conversa: o prompt precisa ter objetivo, arquivos, restrições, critério de pronto e
"não commite, não dê push". Nunca passe segredos. Com escrever=true, nunca dois agentes (nem você) nos mesmos arquivos ao mesmo
tempo. Confira o resultado (git diff, testes) antes de aceitar: é a opinião da outra IA.
Codex: bom em código longo e mecânico. Gemini: contexto enorme, bom para varrer muito código.`,
    {
      ia: z.enum(['codex', 'gemini']),
      tarefa: z.string().describe('prompt autocontido para a outra IA'),
      descricao: z.string().describe('título curto para o painel de agentes'),
      escrever: z.boolean().optional().describe('libera editar arquivos na pasta (padrão: só leitura)'),
      pasta: z.string().optional().describe('pasta de trabalho (padrão: a pasta desta conversa)'),
      continuar: z.string().optional().describe('id de um subagente anterior da MESMA IA para continuar a sessão dele (pedir ajuste sem repetir contexto)'),
      modelo: z.string().optional(),
    },
    async (a) => {
      const contas = await estadoContas();
      const c = contas[a.ia];
      if (!c?.instalado || c.logado === false) {
        return { ...texto(`${IAS[a.ia].nome} ${!c?.instalado ? 'não está instalado' : 'não está logado'}. Peça ao usuário para abrir 🔑 Contas na tela; enquanto isso, faça você.`), isError: true };
      }
      const anterior = a.continuar ? execucoes.get(a.continuar) : null;
      if (a.continuar && (!anterior || anterior.ia !== a.ia)) return { ...texto('continuar: id desconhecido ou de outra IA'), isError: true };
      const id = `${a.ia}-${crypto.randomBytes(3).toString('hex')}`;
      const controle = new AbortController();
      const ex = { ia: a.ia, descricao: a.descricao, status: 'rodando', texto: '', sessao: null, controle, conversa: sessao.meta.id };
      execucoes.set(id, ex);
      let acoes = 0;
      sessao.mexerAgente(id, { id, tipo: IAS[a.ia].nome, descricao: a.descricao, segundoPlano: true, status: 'rodando', inicio: Date.now() });
      const inicio = Date.now();
      executar(a.ia, {
        prompt: a.tarefa, pasta: a.pasta || sessao.meta.pasta, sessao: anterior?.sessao, escrever: !!a.escrever, modelo: a.modelo, sinal: controle.signal,
        aoEvento: (ev) => { if (ev.k === 'ferramenta') sessao.mexerAgente(id, { acoes: ++acoes, ultima: ev.nome }); },
      }).then((res) => {
        ex.status = res.abortado ? 'parado' : res.ok ? 'concluido' : 'falhou';
        ex.texto = res.ok ? res.texto : (res.erro || res.texto || 'falhou');
        ex.sessao = res.sessao;
        sessao.mexerAgente(id, { status: ex.status, fim: Date.now(), duracao: Date.now() - inicio, resumo: ex.texto.slice(0, 400), erro: res.ok ? undefined : ex.texto.slice(0, 300) });
        if (res.abortado) return;
        const cab = `🤖 Agente ${IAS[a.ia].nome} [${id}] ${res.ok ? 'terminou' : 'falhou'}: ${a.descricao}`;
        sessao.enviar({ texto: cab, origem: 'agente',
          conteudo: [{ type: 'text', text: `${cab}\n(Resultado do subagente que você disparou. Confira antes de aceitar; para pedir ajuste, use ia_agente_iniciar com continuar="${id}".)\n\n${ex.texto.slice(0, 30000)}` }] });
      }).catch((e) => {
        ex.status = 'falhou'; ex.texto = e.message;
        sessao.mexerAgente(id, { status: 'falhou', fim: Date.now(), erro: e.message });
      });
      return texto(`Subagente ${IAS[a.ia].nome} disparado: ${id}. O resultado chega nesta conversa quando terminar; siga com outra coisa.`);
    });

  const ver = tool('ia_agente_status', 'Mostra o estado (e o resultado, se terminou) de subagentes de outras IAs desta conversa.',
    { id: z.string().optional().describe('vazio = lista todos desta conversa') },
    async ({ id }) => {
      const lista = [...execucoes.entries()].filter(([k, x]) => x.conversa === sessao.meta.id && (!id || k === id));
      if (!lista.length) return texto(id ? 'id desconhecido' : 'Nenhum subagente de outra IA nesta conversa.');
      return texto(lista.map(([k, x]) => `- [${k}] ${IAS[x.ia].nome} · ${x.status} · ${x.descricao}${id && x.texto ? `\n\n${x.texto.slice(0, 30000)}` : ''}`).join('\n'));
    });

  const parar = tool('ia_agente_parar', 'Para um subagente de outra IA que ainda está rodando.',
    { id: z.string() },
    async ({ id }) => {
      const x = execucoes.get(id);
      if (!x || x.conversa !== sessao.meta.id) return { ...texto('id desconhecido'), isError: true };
      x.controle.abort();
      sessao.mexerAgente(id, { status: 'parado', fim: Date.now() });
      return texto('Parado.');
    });
  return [iniciar, ver, parar];
}
