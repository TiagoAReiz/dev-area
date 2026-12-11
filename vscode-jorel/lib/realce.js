'use strict';
// Diff por linha e realce de sintaxe leve para o webview. Porte de plugin/app/tela/lib/trechos.ts (diffLinhas, realcarLinha);
// tests/vscode-jorel.test.cjs confere que os dois continuam iguais.
const MAX_DIFF = 400;

function diffLinhas(antes, depois) {
  const a = String(antes ?? '').split('\n');
  const b = String(depois ?? '').split('\n');
  if (a.length > MAX_DIFF || b.length > MAX_DIFF) return [...a.map((s) => ({ t: '-', s })), ...b.map((s) => ({ t: '+', s }))];
  const n = a.length; const m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const saida = [];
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

const PALAVRAS = new Set(('const let var function return if else for while do switch case break continue new class extends import export from default async await try catch finally throw '
  + 'typeof instanceof in of this super static public private protected readonly interface type enum implements void null undefined true false '
  + 'def lambda None True False pass raise with as yield global del elif except is not and or '
  + 'func package struct go defer chan range fn pub use mod impl match mut crate self trait where select from where join group order by insert update delete create table').split(' '));
const escapar = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const COM_HASH = new Set(['py', 'sh', 'yaml', 'rb']);

function realcarLinha(linha, linguagem = '') {
  const hash = COM_HASH.has(linguagem);
  const re = new RegExp(`(${hash ? '#.*$' : '\\/\\/.*$|\\/\\*.*?\\*\\/|--.*$'})|("(?:[^"\\\\]|\\\\.)*"?|'(?:[^'\\\\]|\\\\.)*'?|\`(?:[^\`\\\\]|\\\\.)*\`?)|(\\b\\d+(?:\\.\\d+)?\\b)|([A-Za-z_$][\\w$]*)`, 'g');
  let saida = ''; let ultimo = 0; let m;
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

// Trecho do servidor -> o que o webview desenha (linhas já com HTML do realce, número de cada linha no arquivo novo)
function prepararTrecho(t) {
  const sugestao = t.antes != null && t.depois != null;
  const base = sugestao ? diffLinhas(t.antes, t.depois) : String(t.codigo ?? '').split('\n').map((s) => ({ t: ' ', s }));
  let n = (Number(t.linha) || 1) - 1;
  const linhas = base.map((l) => {
    if (l.t !== '-') n++;
    return { t: l.t, n: l.t === '-' ? '' : n, html: realcarLinha(l.s, t.linguagem) || ' ' };
  });
  return {
    id: String(t.id), arquivo: String(t.arquivo || ''), linha: Number(t.linha) || 1, linguagem: t.linguagem || '',
    titulo: t.titulo || '', comentario: t.comentario || '', sugestao, linhas,
    textoCopia: sugestao ? String(t.depois) : String(t.codigo ?? ''),
  };
}

module.exports = { diffLinhas, realcarLinha, prepararTrecho };
