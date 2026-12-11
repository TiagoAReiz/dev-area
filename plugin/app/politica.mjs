// Política de modelo/effort por tipo de tarefa (item 3 da spec economia-de-tokens). Funções puras: a Taylor pode
// sobrescrever tudo passando `modelo`/`effort` em agente_criar; isto só escolhe o padrão quando ela não disse.
//   lookup / renomear / mensagem / resumo        -> haiku, effort low
//   implementação normal                          -> sonnet, effort padrão do modelo
//   design / arquitetura / migração / pesado      -> opus, effort padrão
// O teto (config tetoOpus): com a janela de 5 h nele ou acima, a sugestão desce de opus para sonnet.
import { opusPedeConfirmacao, TETO_OPUS_PADRAO } from './avisos.mjs';

const sem = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const PESADA = /\b(arquitetur\w*|design de sistema|projet(ar|e) (a |o )?(arquitetura|sistema)|migracao|migrar (o )?(banco|sistema)|seguranca|threat model|auditoria de seguranca|do zero|sistema inteiro|reescrever (tudo|o sistema)|refator\w* (grande|completo|amplo)|decisao de arquitetura|trade-?offs?|performance critica|concorrencia|race condition)\b/;
const LEVE = /\b(renome\w*|rename|localiz\w*|achar|ache|procur\w*|buscar|busque|levant\w*|lookup|listar|liste|mensagem|responder|resposta|resum\w*|ortografia|typo|formatar|copiar|mover (o )?arquivo|changelog|bump de versao|ler e relat\w*|conferir se|verificar se)\b/;
const IMPLEMENTA = /\b(implement\w*|cri(ar|e) (uma? )?(rota|endpoint|componente|funcao|teste)|corrig\w*|bug|feature|adicion\w*|refator\w*|teste\w*)\b/;

// -> { modelo, effort, motivo }
export function sugerirPolitica({ tarefa = '', titulo = '', tamanho = '' } = {}) {
  const t = sem(`${titulo}\n${tarefa}`);
  const tam = String(tamanho || '').toUpperCase();
  const longa = String(tarefa).length > 4000;
  if (PESADA.test(t) || tam === 'G' || tam === 'GG') return { modelo: 'opus', effort: '', motivo: 'design/arquitetura/trabalho pesado' };
  if (!IMPLEMENTA.test(t) && LEVE.test(t) && !longa && String(tarefa).length < 1200) return { modelo: 'haiku', effort: 'low', motivo: 'lookup/renomear/mensagem (tarefa leve)' };
  if (tam === 'P' && !IMPLEMENTA.test(t) && String(tarefa).length < 600) return { modelo: 'haiku', effort: 'low', motivo: 'tarefa P mecânica' };
  return { modelo: 'sonnet', effort: '', motivo: 'implementação normal' };
}

// Aplica o teto à sugestão: opus vira sonnet com a janela de 5 h no teto ou acima.
export function aplicarTeto(sugestao, { pct = null, teto = TETO_OPUS_PADRAO } = {}) {
  if (sugestao.modelo === 'opus' && opusPedeConfirmacao(pct, teto)) {
    return { ...sugestao, modelo: 'sonnet', motivo: `${sugestao.motivo}; janela de 5 h em ${Math.round(pct)}% (teto do opus ${teto}%): desci para sonnet` };
  }
  return sugestao;
}

// Escolha final de agente_criar: o que a Taylor passou manda; o resto vem da política (com teto).
export function escolherModelo({ modelo, effort, tarefa, titulo, tamanho }, { pct = null, teto = TETO_OPUS_PADRAO } = {}) {
  const sug = aplicarTeto(sugerirPolitica({ tarefa, titulo, tamanho }), { pct, teto });
  if (modelo) return { modelo, effort: effort ?? '', motivo: 'escolha da Taylor', automatico: false };
  return { modelo: sug.modelo, effort: effort ?? sug.effort, motivo: sug.motivo, automatico: true };
}

// Texto curto para a orientação do orquestrador (instrucoesDoOrquestrador)
export const ORIENTACAO_POLITICA = `Modelo/effort dos agentes (poupa a janela de 5 h): omita \`modelo\` e o agente_criar escolhe pela tarefa:
  lookup/renomear/mensagem/resumo → haiku + effort low; implementação normal → sonnet; design/arquitetura/pesado → opus.
  Você pode sobrescrever com modelo/effort. Com a janela de 5 h no teto (padrão 90%), a sugestão de opus desce para sonnet e
  opus explícito pede confirmação ao usuário (depois, confirmado=true). Veja o quanto já gastou em /uso.`;
