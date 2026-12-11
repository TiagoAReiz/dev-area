// Tipos, rótulos e filtros da trilha de auditoria no navegador (o servidor é plugin/app/auditoria.mjs).
// O filtro daqui espelha listar() do servidor: decide se um item que chega ao vivo entra na lista aberta.

export type ItemTrilha = {
  id: string;
  t: number;
  cat: string;
  acao: string;
  resumo: string;
  resultado: 'ok' | 'erro' | 'negado' | 'interrompido' | 'info';
  gatilho: string;
  sozinha?: boolean;
  detalhe?: string;
  saida?: string;
  permissao?: string;
  ator?: { tipo: string; id?: string; nome: string; pai?: string };
  pasta?: string;
  ferramenta?: string;
  sensivel?: string;
  extra?: string;
  dur?: number;
  rotina?: boolean;
  sub?: boolean;
  vigia?: { id: string; titulo: string };
  custo?: number;
};

export type Modo = 'sozinha' | 'propria' | 'tudo';
export type Filtros = { modo: Modo; cats: string[]; gatilho: string; resultado: string; q: string; leituras: boolean; periodo: string; conversa: string };
export const FILTROS_PADRAO: Filtros = { modo: 'sozinha', cats: [], gatilho: '', resultado: '', q: '', leituras: false, periodo: '7d', conversa: '' };

export const MODOS: { id: Modo; rotulo: string; dica: string }[] = [
  { id: 'sozinha', rotulo: 'Sem te perguntar', dica: 'Começou sem uma mensagem sua ou rodou sem pedir sua permissão' },
  { id: 'propria', rotulo: 'Sem você pedir', dica: 'Começou sem uma mensagem sua: vigia, agente, voz, retomada, notificação' },
  { id: 'tudo', rotulo: 'Tudo', dica: 'Tudo o que foi feito, inclusive o que você pediu e aprovou' },
];
export const PERIODOS: { id: string; rotulo: string; ms: number }[] = [
  { id: '24h', rotulo: 'Últimas 24 h', ms: 24 * 3600e3 },
  { id: '7d', rotulo: 'Últimos 7 dias', ms: 7 * 24 * 3600e3 },
  { id: '30d', rotulo: 'Últimos 30 dias', ms: 30 * 24 * 3600e3 },
  { id: 'tudo', rotulo: 'Tudo (90 dias)', ms: 0 },
];
export const RESULTADOS: Record<string, { rotulo: string; forma: string }> = {
  ok: { rotulo: 'Deu certo', forma: '●' },
  erro: { rotulo: 'Erro', forma: '▲' },
  negado: { rotulo: 'Negado', forma: '■' },
  interrompido: { rotulo: 'Interrompido', forma: '◌' },
  info: { rotulo: 'Aviso', forma: '○' },
};
export const ICONES: Record<string, string> = {
  comando: '$', arquivo: '✎', navegador: '◎', web: '↗', pc: '⌘', agente: '◇', vigia: '◉', push: '◔', sessao: '◐', mcp: '⧉', leitura: '≡', outro: '·',
};
// Quem decidiu a permissão da ferramenta.
export const PERMISSOES: Record<string, string> = {
  automatica: 'sem pedir', aprovada: 'você aprovou', sempre: 'você liberou de vez', taylor: 'a Taylor aprovou',
  negada: 'você negou', 'negada-taylor': 'a Taylor negou', interrompida: 'parada',
};
export const ATORES: Record<string, string> = { taylor: 'Taylor', agente: 'agente', conversa: 'conversa', vigia: 'vigia' };

const normalizar = (s: unknown) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function desdeDo(periodo: string, agora = Date.now()): number {
  const p = PERIODOS.find((x) => x.id === periodo);
  return p?.ms ? agora - p.ms : 0;
}

export function consulta(f: Filtros, extra: Record<string, string> = {}): string {
  const p = new URLSearchParams();
  p.set('modo', f.modo);
  if (f.cats.length) p.set('cats', f.cats.join(','));
  if (f.gatilho) p.set('gatilho', f.gatilho);
  if (f.resultado) p.set('resultado', f.resultado);
  if (f.q.trim()) p.set('q', f.q.trim());
  if (f.leituras) p.set('leituras', '1');
  if (f.conversa) p.set('conversa', f.conversa);
  const desde = desdeDo(f.periodo);
  if (desde) p.set('desde', String(desde));
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  return p.toString();
}

export function passa(x: ItemTrilha, f: Filtros): boolean {
  if (!f.leituras && x.rotina) return false;
  if (f.modo === 'sozinha' && !x.sozinha) return false;
  if (f.modo === 'propria' && (x.gatilho || 'voce') === 'voce') return false;
  if (f.cats.length && !f.cats.includes(x.cat)) return false;
  if (f.gatilho && x.gatilho !== f.gatilho) return false;
  if (f.resultado && x.resultado !== f.resultado) return false;
  if (f.conversa && x.ator?.id !== f.conversa && x.ator?.pai !== f.conversa) return false;
  const desde = desdeDo(f.periodo);
  if (desde && x.t < desde) return false;
  const q = normalizar(f.q).trim();
  if (q && !normalizar([x.acao, x.resumo, x.detalhe, x.saida, x.ator?.nome, x.vigia?.titulo, x.pasta].join(' ')).includes(q)) return false;
  return true;
}

// Mais novo primeiro; o mesmo desempate do servidor (id maior antes).
export const ordem = (a: ItemTrilha, b: ItemTrilha) => b.t - a.t || (b.id < a.id ? -1 : 1);

export function hora(t: number): string {
  return new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export function dia(t: number, agora = Date.now()): string {
  const d = new Date(t);
  const hoje = new Date(agora);
  const chave = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  if (chave(d) === chave(hoje)) return 'Hoje';
  const ontem = new Date(agora - 864e5);
  if (chave(d) === chave(ontem)) return 'Ontem';
  const txt = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== hoje.getFullYear() ? { year: 'numeric' } : {}) });
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

export function duracao(ms?: number): string {
  if (ms == null) return '';
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0).replace('.', ',')} s`;
  const min = Math.floor(ms / 60_000);
  return min < 60 ? `${min} min ${Math.round((ms % 60_000) / 1000)} s` : `${Math.floor(min / 60)} h ${min % 60} min`;
}
