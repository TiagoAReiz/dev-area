// Trechos de código do Jorel para o painel lateral: extração dos eventos, diff antes/depois e realce de sintaxe leve.
// Funções puras (tests/trechos.test.cjs). Duas fontes: a ferramenta jorel_mostrar (evento "trecho") e blocos markdown com
// metadados na linha da cerca (```ts src/a.ts:12) ou ```diff com o arquivo.
export type Trecho = {
  id: string; arquivo: string; linha: number; linguagem: string; titulo: string; comentario: string;
  codigo?: string; antes?: string; depois?: string; fonte: 'ferramenta' | 'texto';
};
export type LinhaDiff = { t: ' ' | '+' | '-'; s: string };

const LINGUAGENS: Record<string, string> = {
  ts: 'ts', tsx: 'ts', mts: 'ts', cts: 'ts', js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', json: 'json', py: 'py', sh: 'sh', bash: 'sh', ps1: 'sh',
  yml: 'yaml', yaml: 'yaml', md: 'md', css: 'css', html: 'html', go: 'go', rs: 'rs', java: 'java', cs: 'cs', sql: 'sql', rb: 'rb', php: 'php',
};
export function linguagemDe(arquivo: string, dada?: string): string {
  const d = String(dada || '').toLowerCase();
  if (d && LINGUAGENS[d]) return LINGUAGENS[d];
  if (d && d !== 'diff') return d;
  const ext = /\.([a-z0-9]+)$/i.exec(String(arquivo || ''))?.[1]?.toLowerCase() || '';
  return LINGUAGENS[ext] || ext;
}

// "src/a.ts:12" | "src/a.ts" | "arquivo=src/a.ts:12" -> { arquivo, linha }
function lerCaminho(token: string): { arquivo: string; linha: number } | null {
  const t = token.replace(/^(arquivo|file|path)=/i, '').replace(/^["']|["']$/g, '');
  const m = /^([^\s:]+\.[A-Za-z0-9]+)(?::(\d+)(?:-\d+)?)?$/.exec(t);
  return m ? { arquivo: m[1], linha: m[2] ? Number(m[2]) : 1 } : null;
}

// blocos ```lang arquivo:linha ... ``` do texto; só entram os que dizem de qual arquivo são
export function trechosDoTexto(texto: string, prefixo: string): Trecho[] {
  const saida: Trecho[] = [];
  const re = /```([^\n`]*)\n([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(String(texto || '')))) {
    const tokens = m[1].trim().split(/\s+/).filter(Boolean);
    const caminho = tokens.map(lerCaminho).find(Boolean);
    if (!caminho) continue;
    const lang = tokens.find((t) => !lerCaminho(t) && !t.includes('=')) || '';
    const corpo = m[2].replace(/\n$/, '');
    const t: Trecho = { id: `${prefixo}:${n++}`, arquivo: caminho.arquivo, linha: caminho.linha, linguagem: linguagemDe(caminho.arquivo, lang), titulo: '', comentario: '', fonte: 'texto' };
    if (lang.toLowerCase() === 'diff') {
      const ls = corpo.split('\n');
      t.antes = ls.filter((l) => !l.startsWith('+')).map((l) => l.replace(/^[- ]/, '')).join('\n');
      t.depois = ls.filter((l) => !l.startsWith('-')).map((l) => l.replace(/^[+ ]/, '')).join('\n');
    } else t.codigo = corpo;
    saida.push(t);
  }
  return saida;
}

// todos os trechos da conversa do Jorel, do mais antigo ao mais novo
export function trechosDosEventos(eventos: any[] | undefined): Trecho[] {
  const saida: Trecho[] = [];
  (eventos || []).forEach((e, i) => {
    if (e?.k === 'trecho') {
      saida.push({ id: String(e.id || `t${i}`), arquivo: String(e.arquivo || ''), linha: Number(e.linha) || 1, linguagem: linguagemDe(e.arquivo, e.linguagem),
        titulo: String(e.titulo || ''), comentario: String(e.comentario || ''), codigo: e.codigo, antes: e.antes, depois: e.depois, fonte: 'ferramenta' });
    } else if (e?.k === 'texto' && typeof e.texto === 'string' && e.texto.includes('```')) {
      saida.push(...trechosDoTexto(e.texto, `x${i}`));
    }
  });
  return saida;
}

const MAX_DIFF = 400;
// diff por linha (LCS); trechos grandes demais viram "tudo saiu, tudo entrou"
export function diffLinhas(antes: string, depois: string): LinhaDiff[] {
  const a = String(antes ?? '').split('\n');
  const b = String(depois ?? '').split('\n');
  if (a.length > MAX_DIFF || b.length > MAX_DIFF) return [...a.map((s) => ({ t: '-' as const, s })), ...b.map((s) => ({ t: '+' as const, s }))];
  const n = a.length; const m = b.length;
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const saida: LinhaDiff[] = [];
  let i = 0; let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { saida.push({ t: ' ', s: a[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) saida.push({ t: '-', s: a[i++] });
    else saida.push({ t: '+', s: b[j++] });
  }
  while (i < n) saida.push({ t: '-', s: a[i++] });
  while (j < m) saida.push({ t: '+', s: b[j++] });
  return saida;
}

// ---- realce leve: comentários, strings, números e palavras-chave (um só passe, sem dependência) ----------------------
const PALAVRAS = new Set(('const let var function return if else for while do switch case break continue new class extends import export from default async await try catch finally throw '
  + 'typeof instanceof in of this super static public private protected readonly interface type enum implements void null undefined true false '
  + 'def lambda None True False pass raise with as yield global del elif except is not and or '
  + 'func package struct go defer chan range fn pub use mod impl match mut crate self trait where select from where join group order by insert update delete create table').split(' '));
const escapar = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const COM_HASH = new Set(['py', 'sh', 'yaml', 'rb']);

export function realcarLinha(linha: string, linguagem = ''): string {
  const hash = COM_HASH.has(linguagem);
  const re = new RegExp(`(${hash ? '#.*$' : '\\/\\/.*$|\\/\\*.*?\\*\\/|--.*$'})|("(?:[^"\\\\]|\\\\.)*"?|'(?:[^'\\\\]|\\\\.)*'?|\`(?:[^\`\\\\]|\\\\.)*\`?)|(\\b\\d+(?:\\.\\d+)?\\b)|([A-Za-z_$][\\w$]*)`, 'g');
  let saida = ''; let ultimo = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(linha))) {
    saida += escapar(linha.slice(ultimo, m.index));
    const [tudo, com, str, num, id] = m;
    if (com) saida += `<span class="tk-c">${escapar(tudo)}</span>`;
    else if (str) saida += `<span class="tk-s">${escapar(tudo)}</span>`;
    else if (num) saida += `<span class="tk-n">${escapar(tudo)}</span>`;
    else if (id && PALAVRAS.has(id)) saida += `<span class="tk-k">${escapar(tudo)}</span>`;
    else saida += escapar(tudo);
    ultimo = m.index + tudo.length;
    if (tudo.length === 0) re.lastIndex++;
  }
  return saida + escapar(linha.slice(ultimo));
}
