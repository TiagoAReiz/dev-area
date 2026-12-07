// Tipos e constantes compartilhados do front (portados de web/app.js).
export const IAS_OPCOES: [string, string][] = [['claude', 'Claude'], ['codex', 'Codex'], ['gemini', 'Gemini']];
export const NOME_IA: Record<string, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini' };
export const MODELOS: [string, string][] = [['', 'Modelo padrão'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
export const MODOS: [string, string][] = [['default', 'Pede permissão'], ['acceptEdits', 'Aceita edições'], ['plan', 'Só planeja'], ['bypassPermissions', 'Liberado (sem perguntar)']];
export const EFFORTS: [string, string][] = [['', 'Effort padrão'], ['low', 'Effort low'], ['medium', 'Effort medium'], ['high', 'Effort high'], ['xhigh', 'Effort xhigh'], ['max', 'Effort max']];
export const STATUS: Record<string, string> = { nova: 'nova', trabalhando: 'trabalhando', esperando: 'precisa de você', pronta: 'pronta', parada: 'parada', erro: 'erro', limite: 'esperando o limite' };
export const STATUS_AG: Record<string, string> = { rodando: 'rodando', pausado: 'pausado', concluido: 'concluído', falhou: 'falhou', parado: 'parado', interrompido: 'interrompido' };
export const CHIPS: [string, string][] = [
  ['Implementar', 'Implementa '],
  ['Abrir PR', 'Abre um PR com as mudanças atuais.'],
  ['Meus PRs', 'Como estão meus PRs abertos? CI, reviews e o que falta pra cada um.'],
  ['Revisar', 'Revisa as mudanças atuais procurando bugs e o que dá pra simplificar.'],
  ['GMUD', 'Abre a GMUD para '],
  ['Entender o projeto', 'Me explica a arquitetura deste projeto: módulos, fluxos e onde fica cada coisa.'],
  ['Brainstorm', 'Quero pensar junto sobre '],
  ['Responder mensagem', 'Responde no Slack '],
  ['Vídeo / link', 'Assiste e me explica o passo a passo: '],
  ['Ficar de olho', 'Fica de olho em '],
];
export const QUANDO: Record<string, string> = {
  aprovado: 'for aprovado', 'ci-verde': 'o CI passar', 'ci-falhou': 'o CI falhar', 'ci-terminou': 'o CI terminar (qualquer resultado)',
  comentario: 'tiver comentário/review novo', mergeado: 'for mergeado', fechado: 'for fechado ou mergeado', mudou: 'qualquer coisa mudar',
  terminou: 'terminar (qualquer resultado)', sucesso: 'der certo', falhou: 'falhar', falha: 'falhar', contem: 'a saída mostrar o texto',
  condicao: 'a condição acontecer',
  linha: 'imprimir uma linha (que bata o filtro)', saiu: 'o script terminar',
};
