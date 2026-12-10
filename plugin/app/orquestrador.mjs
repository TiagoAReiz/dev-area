// Orquestrador: regras de worktree dos agentes, relatório do turno e as ferramentas agente_* da conversa principal.
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { resumoParaPassagem } from './sessoes.mjs';
import { listarConversasPc, acharConversaPc, lerConversaPc } from './conversas-pc.mjs';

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
  branch do agente (o nome está em agente_listar).
  Você também enxerga todas as conversas do Claude neste PC (tela e terminal): conversas_listar, conversa_ler (resumo) e
  agente_adotar (assume a conversa como agente e continua dali, com o histórico dela). Conversa do terminal ativa agora:
  pergunte ao usuário antes de adotar.`;
}

export function instrucoesDoAgente(pasta, modo = 'bypassPermissions') {
  const acesso = modo !== 'bypassPermissions'
    ? `Você trabalha em ${pasta}; seus pedidos de permissão vão para o orquestrador.`
    : `Você roda liberado dentro de ${pasta}.`;
  return `# Agente do orquestrador
Você é um agente disparado pela conversa principal da tela (o orquestrador); não fala direto com o usuário.
Trabalhe sozinho até terminar, sem AskUserQuestion: se faltar informação, termine e diga o que falta.
${acesso} Escrever fora dela, git push e ações no GitHub passam pelo orquestrador (pode demorar).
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

  const quando = (ms) => {
    const min = Math.max(0, Math.round((Date.now() - ms) / 60000));
    if (min < 60) return `há ${min} min`;
    if (min < 1440) return `há ${Math.round(min / 60)} h`;
    return `há ${Math.round(min / 1440)} d`;
  };

  const conversasListar = tool('conversas_listar',
    'Lista as conversas do Claude neste PC (da tela e do terminal), mais recentes primeiro. Use o id em conversa_ler e agente_adotar.',
    { busca: z.string().optional(), limite: z.number().optional().describe('padrão 20') },
    async ({ busca, limite }) => {
      const lim = limite || 20;
      const tela = sessao.g.lista().filter((s) => s.id !== meu && !s.arquivada);
      const termo = String(busca || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const casa = (s) => !termo || String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(termo);
      const sids = new Set(sessao.g.lista().map((s) => s.claudeSid).filter(Boolean));
      const itens = [];
      for (const s of tela) {
        if (!casa(`${s.titulo} ${s.pasta}`)) continue;
        itens.push({ atualizada: s.atualizada, linha: `- [${s.id}] ${s.titulo} · ${s.pasta} · tela · ${ESTADOS[s.status] || s.status} · ${quando(s.atualizada)}${s.pai === meu ? ' · já é seu agente' : ''}` });
      }
      for (const c of listarConversasPc({ busca, limite: lim })) {
        if (sids.has(c.sid)) continue;
        itens.push({ atualizada: c.atualizada, linha: `- [${c.sid}] ${c.titulo} · ${c.pasta} · terminal · ${c.ativa ? 'ativa agora' : 'parada'} · ${quando(c.atualizada)}` });
      }
      if (!itens.length) return texto('Nenhuma conversa.');
      return texto(itens.sort((a, b) => b.atualizada - a.atualizada).slice(0, lim).map((i) => i.linha).join('\n'));
    });

  const conversaLer = tool('conversa_ler', 'Lê o resumo de uma conversa do PC (da tela ou do terminal) pelo id de conversas_listar.',
    { id: z.string(), max_caracteres: z.number().optional().describe('padrão 6000') },
    async ({ id, max_caracteres }) => {
      const max = max_caracteres || 6000;
      const s = sessao.g.pegar(id);
      const t = s ? resumoParaPassagem(s.eventos(), max) : lerConversaPc(id, { max });
      return t ? texto(t) : desconhecido();
    });

  const adotar = tool('agente_adotar',
    'Assume uma conversa do PC (da tela ou do terminal) como agente seu e continua dali, com o histórico dela. Conversa do terminal ativa agora: confirme com o usuário antes.',
    { id: z.string(), instrucao: z.string().optional(), confirmado_ativa: z.boolean().optional() },
    async ({ id, instrucao, confirmado_ativa }) => {
      if (id === meu) return erro('não dá para adotar a própria conversa');
      let ag = sessao.g.pegar(id) || sessao.g.lista().map((s) => sessao.g.pegar(s.id)).find((s) => s && s.meta.claudeSid === id);
      let origem = 'tela';
      if (ag) {
        if (ag.meta.id === meu) return erro('não dá para adotar a própria conversa');
        if (ag.meta.pai === meu) return erro('já é seu agente');
        if (ag.meta.pai) return erro('já é agente de outra conversa');
        if (['trabalhando', 'esperando'].includes(ag.meta.status)) return erro('está rodando agora; espere terminar ou pare antes');
        ag.mudar({ pai: meu, agente: { tarefa: instrucao || '', relatorio: '', fim: null, adotada: true } });
        if (ag.q) ag.encerrar();
      } else {
        const c = acharConversaPc(id);
        if (!c) return desconhecido();
        if (c.ativa && !confirmado_ativa) return erro('essa conversa do terminal teve atividade há menos de 2 min; confirme com o usuário e chame de novo com confirmado_ativa=true');
        const pasta = c.pasta && fs.existsSync(c.pasta) ? c.pasta : (sessao.meta.worktree?.raiz || sessao.meta.pasta);
        try {
          ag = await sessao.g.criar({ pasta, retomar: id, titulo: `🤖 ${c.titulo}`, modo: 'acceptEdits', pai: meu, tarefa: instrucao || '' });
        } catch (e) {
          return erro(`Não adotei: ${e.message}`);
        }
        ag.mudar({ agente: { ...ag.meta.agente, adotada: true } });
        origem = 'terminal';
      }
      let fim = 'Sem instrução: use agente_mensagem quando quiser continuar';
      if (instrucao) {
        if (sessao.g.ativosDe(meu) >= MAX_AGENTES) { ag.mudar({ status: 'fila' }); fim = 'Na fila'; }
        else { ag.enviar({ texto: instrucao, conteudo: instrucao, origem: 'principal' }); fim = 'Mandei a instrução'; }
      }
      return texto(`Adotei [${ag.meta.id}] ${ag.meta.titulo} (${origem}, modo ${ag.meta.modo}). ${fim}.`);
    });

  return [criar, listar, mensagem, detalhes, responder, parar, conversasListar, conversaLer, adotar];
}
