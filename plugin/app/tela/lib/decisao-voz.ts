// Decidir pendências por voz: frases curtas faladas viram aprovação/negação de permissão ou escolha de opção de pergunta.
// Funções puras (sem React nem navegador), testadas em tests/decisao-voz.test.cjs. Quem chama a API é components/compositor/Voz.tsx.
//
// Regras:
// - Só frase curta que bate exatamente com uma das formas abaixo (depois de normalizar acento/caixa/pontuação e tirar o
//   chamado "Taylor," do começo ou do fim). Qualquer outra coisa continua indo como mensagem normal.
// - Várias pendências: "aprova todas"/"nega todas" decide todas as permissões; "aprova" sozinho decide a mais antiga e o
//   aviso diz quantas faltam (decidir às cegas várias coisas com uma palavra curta é arriscado; o "todas" é explícito).
// - Pergunta (uma pergunta, escolha única): o número ("a primeira", "opção 2", "dois") ou o texto do rótulo escolhe.

export type Pendencia = { sid: string; ev: any };
export type AcaoDecisao = { sid: string; id: string; corpo: Record<string, unknown> };
export type PlanoDecisao = { acoes: AcaoDecisao[]; aviso: string };
export type Intencao = { tipo: 'aprovar' | 'negar'; todas: boolean };

export const normalizarFala = (s: unknown): string => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

// jeitos que o reconhecimento escreve "Taylor" (e "escuta", que também a chama) + interjeições de chamada
const CHAMADAS = new Set(['taylor', 'taylo', 'teilor', 'tailor', 'tayler', 'teylor', 'tailer', 'escuta', 'ei', 'ok', 'okay']);

// tira chamados do começo/fim e repetições seguidas ("sim sim" -> "sim")
function nucleo(texto: unknown): string[] {
  const p = normalizarFala(texto).split(' ').filter(Boolean);
  while (p.length && CHAMADAS.has(p[0])) p.shift();
  while (p.length && CHAMADAS.has(p[p.length - 1])) p.pop();
  return p.filter((w, i) => w !== p[i - 1]);
}

// formas aceitas (já normalizadas), incluindo erros comuns de transcrição
const APROVAR = new Set([
  'aprova', 'aprovo', 'aprovar', 'aprovado', 'aprovada', 'a prova', 'aprove', 'aprova ai', 'aprova sim',
  'pode', 'pode sim', 'podi', 'pode ir', 'pode fazer', 'pode mandar', 'sim', 'sim pode', 'isso sim',
  'libera', 'liberar', 'liberado', 'liberada', 'libere', 'manda ver', 'mandar ver', 'manda bala', 'permite', 'permitido',
]);
const NEGAR = new Set([
  'nega', 'nego', 'negar', 'negado', 'negada', 'negue', 'nao', 'nao pode', 'pode nao', 'nao deixa',
  'cancela', 'cancelar', 'cancelado', 'cancelada', 'cancele', 'recusa', 'recusado',
]);
const TODAS = new Set(['todas', 'todos', 'tudo']);

export function reconhecerDecisao(texto: unknown): Intencao | null {
  const p = nucleo(texto);
  if (!p.length || p.length > 4) return null;
  let todas = false;
  // "aprova todas", "aprova tudo", "todas aprovadas", "nega as duas"... (o "todas" só no começo ou no fim)
  if (p.length > 1 && TODAS.has(p[p.length - 1])) { todas = true; p.pop(); if (p[p.length - 1] === 'as' || p[p.length - 1] === 'os') p.pop(); }
  else if (p.length > 1 && TODAS.has(p[0])) { todas = true; p.shift(); }
  const frase = p.join(' ');
  if (APROVAR.has(frase)) return { tipo: 'aprovar', todas };
  if (NEGAR.has(frase)) return { tipo: 'negar', todas };
  return null;
}

const ORDINAIS: Record<string, number> = { primeira: 1, primeiro: 1, segunda: 2, segundo: 2, terceira: 3, terceiro: 3, quarta: 4, quarto: 4, quinta: 5, quinto: 5 };
const CARDINAIS: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5 };
const ULTIMA = new Set(['ultima', 'ultimo']);
const numero = (w: string): number | null => (/^\d$/.test(w) ? Number(w) : CARDINAIS[w] ?? null);
const semSufixo = (rotulo: unknown) => normalizarFala(String(rotulo || '').replace(/\((recommended|recomendad[oa])\)/gi, ''));

// índice (0..n-1) da opção falada, ou null
export function reconhecerOpcao(texto: unknown, rotulos: string[]): number | null {
  if (!rotulos.length) return null;
  const p = nucleo(texto);
  if (!p.length || p.length > 8) return null;
  const frase = p.join(' ');
  // o texto do rótulo (com ou sem "a opção"/"opção" na frente)
  const alvos = [frase, frase.replace(/^(a |o )?opcao /, '')];
  const porRotulo = rotulos.findIndex((r) => alvos.includes(semSufixo(r)));
  if (porRotulo >= 0) return porRotulo;
  // número: "a primeira", "primeira opção", "opção 2", "a opção dois", "número 3", "a última", "2"
  const resto = p.filter((w) => !['a', 'o', 'opcao', 'numero', 'n', 'alternativa'].includes(w));
  if (resto.length !== 1) return null;
  const w = resto[0];
  const temMarca = p.length > 1; // "um"/"uma" sozinho é ambíguo demais; com "opção"/"a" vale
  let n: number | null = ORDINAIS[w] ?? null;
  if (n == null && ULTIMA.has(w)) n = rotulos.length;
  if (n == null) { const c = numero(w); if (c != null && (temMarca || /^\d$/.test(w) || c > 1)) n = c; }
  return n != null && n >= 1 && n <= rotulos.length ? n - 1 : null;
}

// pergunta que dá para responder por voz: uma pergunta só, escolha única, com opções
const perguntaSimples = (ev: any) => Array.isArray(ev?.perguntas) && ev.perguntas.length === 1 && !ev.perguntas[0].multiSelect
  && Array.isArray(ev.perguntas[0].options) && ev.perguntas[0].options.length > 0;

const faltam = (n: number) => (n <= 0 ? '' : n === 1 ? ' Falta mais uma.' : ` Faltam ${n}.`);

// Plano para a frase dita, dadas as pendências abertas (qualquer ordem; a mais antiga vem primeiro). null: não é decisão.
export function planejarDecisao(texto: unknown, pendencias: Pendencia[]): PlanoDecisao | null {
  const lista = [...pendencias].filter((p) => p?.ev && (p.ev.k === 'permissao' || p.ev.k === 'pergunta'))
    .sort((a, b) => (a.ev.t || 0) - (b.ev.t || 0));
  if (!lista.length) return null;
  const intencao = reconhecerDecisao(texto);
  if (intencao?.todas) {
    const perms = lista.filter((p) => p.ev.k === 'permissao');
    if (!perms.length) return null;
    const decisao = intencao.tipo === 'aprovar' ? 'permitir' : 'negar';
    const acoes = perms.map((p) => ({ sid: p.sid, id: p.ev.id, corpo: { decisao } }));
    const base = intencao.tipo === 'aprovar' ? (perms.length > 1 ? 'Aprovadas.' : 'Aprovado.') : (perms.length > 1 ? 'Negadas.' : 'Negado.');
    return { acoes, aviso: `${base}${faltam(lista.length - perms.length)}` };
  }
  // a mais antiga que aceita a frase: permissão com aprovar/negar, pergunta com a opção falada
  for (const p of lista) {
    if (p.ev.k === 'permissao' && intencao) {
      const decisao = intencao.tipo === 'aprovar' ? 'permitir' : 'negar';
      return { acoes: [{ sid: p.sid, id: p.ev.id, corpo: { decisao } }], aviso: `${intencao.tipo === 'aprovar' ? 'Aprovado.' : 'Negado.'}${faltam(lista.length - 1)}` };
    }
    if (p.ev.k === 'pergunta' && perguntaSimples(p.ev)) {
      const q = p.ev.perguntas[0];
      const i = reconhecerOpcao(texto, q.options.map((o: any) => String(o?.label || '')));
      if (i != null) {
        return { acoes: [{ sid: p.sid, id: p.ev.id, corpo: { respostas: { [q.question]: q.options[i].label } } }], aviso: `Respondido.${faltam(lista.length - 1)}` };
      }
    }
  }
  return null;
}
