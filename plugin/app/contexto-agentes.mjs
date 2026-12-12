// Contexto fixo das sessões filhas (agentes e Jorel). Medido com scripts/medir-contexto.mjs (primeiro turno, haiku):
//   completo  ~42,8 mil tokens  (como a conversa principal: ~15 conectores claude.ai/plugins, ~70 skills, Chrome)
//   enxuto    ~32,6 mil (-24%)  só os MCPs da própria tela (+ Chrome se o agente for de QA/navegador) e sem skills
//   minimo    ~30,1 mil (-30%)  enxuto + sem a configuração de usuário (hooks/perfil/atribuição desligada)
// A Taylor e as conversas comuns do usuário nunca são afetadas. Nível em config.json: contextoAgentes.
export const NIVEIS_CONTEXTO = ['completo', 'enxuto', 'minimo'];
export const NIVEL_PADRAO = 'enxuto';

export function nivelDeContexto(cfg) {
  const n = cfg?.contextoAgentes;
  return NIVEIS_CONTEXTO.includes(n) ? n : NIVEL_PADRAO;
}

// agentes que precisam do navegador (QA, Slack/Teams/Jira pelo Chrome, prints): o padrão erra para o lado de incluir
const PRECISA_CHROME = /\b(qa|chrome|navegador|browser|screenshot|print da tela|playwright|slack|teams|jira|gmud|localhost|interface|ui)\b/i;
export const precisaDeChrome = (titulo, tarefa) => PRECISA_CHROME.test(`${titulo || ''}\n${tarefa || ''}`);

// -> { aplica, strictMcp, chrome, semSkills, fontes, extraSettings }
export function opcoesDeContexto(meta, nivel = NIVEL_PADRAO) {
  const filha = !!(meta?.pai || meta?.jorel);
  const cheio = { aplica: false, strictMcp: false, chrome: true, semSkills: false, fontes: ['user', 'project', 'local'], extraSettings: {} };
  if (!filha || nivel === 'completo') return cheio;
  const chrome = meta.jorel ? meta.chrome === true : meta.chrome !== false; // agente sem marca (adotado) mantém o Chrome
  const r = { aplica: true, strictMcp: true, chrome, semSkills: true, fontes: ['user', 'project', 'local'], extraSettings: {} };
  if (nivel === 'minimo') {
    r.fontes = ['project', 'local'];
    r.extraSettings = { attribution: { commit: '', pr: '' }, includeCoAuthoredBy: false }; // sem o usuário, não volta o "Co-Authored-By"
  }
  return r;
}

// ---- MCPs do registro (~/.dev-area/mcp.json): quem recebe cada servidor -------------------------------------
// Destino da sessão: Jorel, agente (filha com pai) ou Taylor (principal e conversas comuns). O nível de contexto
// (enxuto/mínimo) já corta os conectores do claude.ai/plugins; os do registro entram só onde o escopo libera.
export function destinoDaSessao(meta) {
  if (meta?.jorel) return 'jorel';
  if (meta?.pai) return 'agentes';
  return 'taylor';
}

// escopo.agentes pode ser true (todos) ou uma lista de tipos ('qa', 'codigo', 'banco'...); o tipo vem de meta.tipo do agente
export function entradaNoEscopo(entrada, meta) {
  const esc = entrada?.escopo || {};
  const d = destinoDaSessao(meta);
  const v = esc[d];
  if (d !== 'agentes') return v === true;
  if (v === true) return true;
  if (Array.isArray(v)) return !!meta?.tipo && v.includes(String(meta.tipo).toLowerCase());
  return false;
}
