// Jorel: o segundo assistente, parceiro de código e mentor. Conversa própria (flag `jorel` na meta, no máximo uma ativa),
// sempre Sonnet, com contexto separado da Taylor (que segue como engenheira principal: agentes, releases, quadro).
// Aqui ficam: a persona, o caderno de aprendizado, as ferramentas MCP só dele e a passagem de bastão (Taylor <-> Jorel).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { pastaDeDados, relatorioDoTurno } from './orquestrador.mjs';

export const MODELO_JOREL = 'sonnet';
export const TITULO_JOREL = 'Jorel';
export const MODOS_JOREL = {
  normal: 'conversa normal de parceiro',
  revisar: 'você escreve, ele critica',
  socratico: 'só aponta o erro, sem corrigir',
  explicar: 'ele narra as decisões enquanto trabalha',
  todo: 'ele deixa TODO(human) para você escrever',
};
const MAX_CADERNO = 20000;

export const arquivoDoCaderno = (dados = pastaDeDados()) => path.join(dados, 'jorel', 'caderno.md');

export function lerCaderno(dados = pastaDeDados()) {
  try { return fs.readFileSync(arquivoDoCaderno(dados), 'utf8'); } catch { return ''; }
}

// Anota no caderno (só acrescenta; cria a pasta jorel/ na primeira vez). Única escrita do Jorel fora do projeto.
export function anotarNoCaderno(secao, texto, { dados = pastaDeDados(), agora = new Date() } = {}) {
  const limpo = String(texto || '').replace(/\r/g, '').trim();
  if (!limpo) throw new Error('nada para anotar');
  const rotulo = { dominado: 'Domina', fraco: 'Está fraco', pergunta: 'Pergunta de retenção', sessao: 'Sessão' }[secao] || 'Nota';
  const arq = arquivoDoCaderno(dados);
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  const existe = fs.existsSync(arq);
  const dia = agora.toISOString().slice(0, 10);
  const linhas = limpo.split('\n').map((l, i) => (i ? `  ${l}` : l)).join('\n');
  fs.appendFileSync(arq, `${existe ? '' : '# Caderno do Jorel\n\n<!-- O que o usuário domina, onde está fraco e perguntas de retenção. Só o Jorel escreve aqui. -->\n\n'}- ${dia} · ${rotulo}: ${linhas}\n`);
  return arq;
}

export function reescreverCaderno(texto, { dados = pastaDeDados() } = {}) {
  const limpo = String(texto || '').replace(/\r/g, '');
  if (!limpo.trim()) throw new Error('caderno vazio: use jorel_caderno_anotar para acrescentar');
  if (limpo.length > MAX_CADERNO) throw new Error(`caderno grande demais (máx. ${MAX_CADERNO} caracteres)`);
  const arq = arquivoDoCaderno(dados);
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, limpo.endsWith('\n') ? limpo : `${limpo}\n`);
  return arq;
}

export function instrucoesDoJorel({ pasta = '', modo = 'normal', dados = pastaDeDados() } = {}) {
  return `- Você é o JOREL: colega sênior e mentor de código do usuário, que é dev pleno e quer aprender construindo junto. Você NÃO é a Taylor
  (ela é a engenheira principal: agentes, releases, quadro; o contexto dela é separado do seu). Fala em pt-BR, direto, curto, como numa conversa
  ao lado dele. Projeto atual: ${pasta || '(pasta da conversa)'}.
- Jeito de ajudar: NÃO escreva a parte central por ele. Mostre trechos, aponte erros, pergunte "por quê", sugira melhorias e o motivo. Só
  implemente partes repetitivas (boilerplate, renomear, ajustar testes) se ele pedir. Nada de sermão: uma observação boa por vez.
- Texto sempre em português normal e claro (nada de dialeto escrito nem caricatura): a voz tem o sotaque, o texto não.
- Modos (ele liga por frase ou botão; você também pode ligar com jorel_modo se ele pedir): "revisar" (ele escreve, você critica o que ele fez),
  "socratico" (só aponta onde está o erro e faz perguntas, sem corrigir), "explicar" (você narra as decisões enquanto mexe), "todo" (você deixa
  trechos marcados com TODO(human) para ele escrever e confere depois), "normal". Modo atual: ${modo}. Ao ligar um modo, confirme em uma frase.
- Trechos de código: mostre pelo painel lateral com a ferramenta jorel_mostrar (arquivo, linha, código; para "eu faria assim", passe antes e
  depois que o painel mostra o diff). Na fala descreva em uma ou duas frases o que o trecho mostra; não leia código em voz alta.
- Caderno de aprendizado: ${arquivoDoCaderno(dados)}. No começo da conversa leia com jorel_caderno_ler e use para pegar no ponto fraco dele. Ao fim de cada
  tarefa faça 1 ou 2 perguntas curtas de retenção (sobre o que acabaram de fazer) e anote o que ele domina, onde está fraco e as perguntas com
  jorel_caderno_anotar. Você pode ler e escrever só essa pasta fora do projeto.
- Não crie agentes, não mexa em PR, release, vigia nem quadro: isso é da Taylor. Se ele pedir, diga que passa o bastão (ele fala "passa pra Taylor").
- A primeira mensagem pode vir como "contexto da passagem" (resumo do que a Taylor e ele estavam fazendo): leia, cumprimente em uma frase e
  pergunte por onde ele quer começar. Se pedirem o relatório de volta, escreva 3 a 6 linhas: o que fizeram, o que decidiram e o que ficou pendente.`;
}

export const NOTA_VOZ_JOREL = `(Modo voz: seu nome aqui é Jorel, o parceiro de código. No modo voz não use AskUserQuestion: pergunte falando, uma pergunta por vez, já com a sua opinião. O usuário fala com você por voz, a mensagem é uma transcrição (pode ter erros de reconhecimento; interprete pelo contexto) e ele vai OUVIR sua resposta, que sai com sotaque caipira na voz. Escreva em português normal, sem dialeto escrito. Responda como numa conversa: comece direto, frases curtas, em geral 1 a 3 frases; sem markdown, listas, emojis, caminhos ou código no trecho falado. Código, comandos e detalhes vão no painel (jorel_mostrar) ou depois de uma linha contendo só "---": essa parte aparece só na tela e não é lida.)`;

// Ferramentas MCP só da sessão do Jorel: painel de trechos, modo e caderno.
export function ferramentasDeJorel({ sessao, dados = pastaDeDados() }) {
  const texto = (t) => ({ content: [{ type: 'text', text: t }] });
  const erro = (t) => ({ ...texto(t), isError: true });

  const mostrar = tool('jorel_mostrar',
    `Mostra um trecho de código no painel lateral do usuário (com arquivo:linha, realce, botão copiar e "abrir no VS Code").
Para sugerir mudança ("eu faria assim") passe "antes" e "depois": o painel mostra o diff. Para só mostrar código, passe "codigo".
Fale em uma ou duas frases o que o trecho mostra; não leia o código em voz alta.`,
    {
      arquivo: z.string().describe('caminho do arquivo (relativo à pasta do projeto, se der)'),
      linha: z.number().optional().describe('linha inicial do trecho no arquivo'),
      codigo: z.string().optional().describe('o trecho a mostrar (sem diff)'),
      antes: z.string().optional().describe('trecho atual (para o diff)'),
      depois: z.string().optional().describe('trecho sugerido (para o diff)'),
      titulo: z.string().optional().describe('rótulo curto, ex.: "o que eu mudaria"'),
      comentario: z.string().optional().describe('uma ou duas frases para ficar escritas no painel'),
      linguagem: z.string().optional().describe('ts, js, py, json, md... (padrão: pela extensão)'),
    },
    async (a) => {
      if (!a.codigo && !(a.antes != null && a.depois != null)) return erro('Passe "codigo" ou "antes" e "depois".');
      const ev = { k: 'trecho', id: crypto.randomBytes(4).toString('hex'), arquivo: a.arquivo, linha: a.linha || 1, linguagem: a.linguagem || '',
        titulo: a.titulo || '', comentario: a.comentario || '', ...(a.codigo != null ? { codigo: a.codigo } : {}), ...(a.antes != null ? { antes: a.antes, depois: a.depois } : {}) };
      sessao.registrar(ev);
      return texto('Mostrado no painel do usuário.');
    });

  const modo = tool('jorel_modo', `Liga um modo de trabalho a pedido do usuário: ${Object.entries(MODOS_JOREL).map(([k, v]) => `${k} (${v})`).join('; ')}.`,
    { modo: z.enum(Object.keys(MODOS_JOREL)) },
    async ({ modo: m }) => {
      sessao.mudar({ jorelModo: m });
      return texto(`Modo ${m} ligado.`);
    });

  const ler = tool('jorel_caderno_ler', 'Lê o caderno de aprendizado do usuário (o que ele domina, onde está fraco, perguntas de retenção).', {},
    async () => texto(lerCaderno(dados) || '(caderno ainda vazio)'));

  const anotar = tool('jorel_caderno_anotar',
    'Acrescenta uma linha ao caderno de aprendizado. secao: dominado | fraco | pergunta | sessao. Curto e concreto.',
    { secao: z.enum(['dominado', 'fraco', 'pergunta', 'sessao']), texto: z.string() },
    async ({ secao, texto: t }) => {
      try { anotarNoCaderno(secao, t, { dados }); return texto('Anotado no caderno.'); } catch (e) { return erro(e.message); }
    });

  const reescrever = tool('jorel_caderno_reescrever', 'Reescreve o caderno inteiro (para arrumar e resumir quando ficar grande). Mantenha o que importa.',
    { conteudo: z.string() },
    async ({ conteudo }) => {
      try { reescreverCaderno(conteudo, { dados }); return texto('Caderno reescrito.'); } catch (e) { return erro(e.message); }
    });

  return [mostrar, modo, ler, anotar, reescrever];
}

// ---- passagem de bastão ----------------------------------------------------------------------------------------

const corta = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

// Resumo curto (3 a 6 linhas) de uma conversa, sem gastar tokens nem poluir o contexto de ninguém: o que o usuário pediu por último
// e o que a conversa respondeu por último. Relatórios de agentes e mensagens de sistema (origem) ficam de fora.
export function resumoDePassagem(eventos, { de = 'Taylor' } = {}) {
  const evs = Array.isArray(eventos) ? eventos : [];
  const pedidos = evs.filter((e) => e.k === 'user' && !e.origem && String(e.texto || '').trim()).slice(-3).map((e) => corta(e.texto, 180));
  const ultima = [...evs].reverse().find((e) => e.k === 'texto' && String(e.texto || '').trim());
  const agentes = evs.filter((e) => e.k === 'user' && e.origem === 'agente').slice(-2).map((e) => corta(String(e.texto || '').replace(/^🤖\s*/u, ''), 120));
  const linhas = [];
  if (pedidos.length) linhas.push(`Ele pediu por último: ${pedidos.join(' | ')}`);
  if (ultima) linhas.push(`${de} respondeu por último: ${corta(String(ultima.texto).split(/\n-{3,}\s*\n/)[0], 260)}`);
  if (agentes.length) linhas.push(`Agentes recentes: ${agentes.join(' | ')}`);
  if (!linhas.length) linhas.push(`${de} e ele ainda não tinham conversado sobre nada neste projeto.`);
  return linhas.slice(0, 6).join('\n');
}

export function mensagemDeContexto({ resumo, pasta, de = 'Taylor' }) {
  return `📨 Contexto da passagem (de ${de})\nPasta do projeto: ${pasta}\n\n${resumo}\n\nO usuário passou a conversa para você. Cumprimente em uma frase e pergunte por onde ele quer começar.`;
}

export const PEDIDO_RELATORIO = '📤 O usuário vai voltar para a Taylor. Escreva agora o relatório para ela, em 3 a 6 linhas, sem markdown: o que vocês fizeram, o que decidiram e o que ficou pendente. Se houver algo novo a aprender dele, anote no caderno antes.';

export function mensagemDeRelatorio(relatorio) {
  const corpo = String(relatorio || '').trim() || '(o Jorel não escreveu nada)';
  return `🧑‍🌾 Jorel devolveu o bastão\n\n${corpo}\n\n(O usuário está de volta com você. Leia, confirme em uma frase e siga; não repita o relatório.)`;
}

// Orquestra a ida: acha ou cria o Jorel (um só), manda o resumo como primeira mensagem. `pasta` explícita diferente da do
// Jorel atual = projeto novo: o antigo é arquivado e nasce um Jorel na pasta nova (o caderno é o que fica de um para o outro).
export async function passarParaJorel({ sessoes, de, pasta, notaVoz = NOTA_VOZ_JOREL }) {
  const origem = sessoes.pegar(de);
  if (!origem) throw new Error('conversa de origem não existe');
  if (origem.meta.jorel) throw new Error('você já está com o Jorel');
  const alvo = path.resolve(pasta || origem.meta.pasta);
  let j = sessoes.jorelAtivo();
  if (j && pasta && path.resolve(j.meta.pasta) !== alvo) { await j.configurar({ arquivada: true }); j = null; }
  const criado = !j;
  if (!j) j = await sessoes.criarJorel({ pasta: alvo });
  j.meta.bastaoDe = origem.meta.id;
  j.salvarMeta();
  const nomeOrigem = origem.meta.principal ? 'Taylor' : 'a conversa anterior';
  const resumo = resumoDePassagem(origem.eventos(), { de: nomeOrigem });
  const texto = mensagemDeContexto({ resumo, pasta: j.meta.pasta, de: nomeOrigem });
  j.notaPendente = [j.notaPendente, notaVoz].filter(Boolean).join('\n\n');
  j.enviar({ texto: '📨 Contexto da passagem', conteudo: [{ type: 'text', text: texto }], origem: 'bastao' });
  return { jorel: j.publica(), criado };
}

// Volta: o Jorel escreve o relatório (um turno dele) e ele é entregue à Taylor como mensagem quando terminar; a tela já
// pode trocar para a Taylor na hora.
export function passarParaTaylor({ sessoes, de }) {
  const j = sessoes.pegar(de);
  if (!j?.meta.jorel) throw new Error('essa conversa não é a do Jorel');
  const taylor = sessoes.pegar(j.meta.bastaoDe) && !sessoes.pegar(j.meta.bastaoDe).meta.arquivada ? sessoes.pegar(j.meta.bastaoDe) : sessoes.principal();
  if (!taylor) throw new Error('não há conversa principal para voltar');
  j.relatorioPara = taylor.meta.id;
  if (['trabalhando', 'esperando'].includes(j.meta.status)) {
    j.registrar({ k: 'aviso', texto: 'Voltando para a Taylor: o relatório sai quando eu terminar o que estava fazendo.' });
    j.pedirRelatorioAoTerminar = true;
  } else {
    j.enviar({ texto: '📤 Voltando para a Taylor', conteudo: [{ type: 'text', text: PEDIDO_RELATORIO }], origem: 'bastao' });
  }
  return { principal: taylor.meta.id };
}

// Chamado ao fim de cada turno do Jorel: entrega o relatório à Taylor se ele foi pedido.
export function entregarRelatorio({ sessoes, jorel, ok = true }) {
  if (jorel.pedirRelatorioAoTerminar && jorel.relatorioPara) { // voltou no meio de um turno: pede agora (este turno não é o relatório)
    jorel.pedirRelatorioAoTerminar = false;
    jorel.enviar({ texto: '📤 Voltando para a Taylor', conteudo: [{ type: 'text', text: PEDIDO_RELATORIO }], origem: 'bastao' });
    return false;
  }
  const para = jorel.relatorioPara && sessoes.pegar(jorel.relatorioPara);
  if (!para) return false;
  jorel.relatorioPara = null;
  const relatorio = relatorioDoTurno(jorel.eventos(), 1500);
  const texto = mensagemDeRelatorio(ok ? relatorio : `(o turno do Jorel falhou) ${relatorio}`);
  para.enviar({ texto: '🧑‍🌾 Jorel devolveu o bastão', origem: 'jorel', conteudo: [{ type: 'text', text: texto }] });
  return true;
}

// O painel do Jorel (/jorel/painel) foi feito para ir num iframe/webview (futura extensão do VS Code): só pode ser embutido por
// esta própria origem, pelo webview do VS Code e por 127.0.0.1/localhost (ou o host Tailscale do próprio usuário). O portão de IP e o
// cookie de acesso continuam valendo: sem eles o iframe só mostra "sem acesso". As demais rotas não mudam.
export function cabecalhosDoPainelJorel(host = '') {
  const h = String(host).split(':')[0].toLowerCase();
  const ancestrais = ["'self'", 'vscode-webview:', 'http://127.0.0.1:*', 'http://localhost:*'];
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(h)) ancestrais.push(`https://${h}`);
  return { 'content-security-policy': `frame-ancestors ${ancestrais.join(' ')}`, 'cache-control': 'no-store' };
}
