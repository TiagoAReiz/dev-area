'use strict';
// Mensagens que a extensão manda ao Jorel (só o que o usuário pediu) e a localização do trecho para "aplicar sugestão". Funções puras.
const path = require('node:path');

const LIMITE_PADRAO = 6000;

// caminho como o Jorel entende: relativo à pasta dele se estiver dentro, senão o absoluto (com / para ficar legível)
function caminhoParaJorel(arquivo, pastaJorel) {
  const abs = path.resolve(arquivo);
  if (pastaJorel) {
    const rel = path.relative(path.resolve(pastaJorel), abs);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return rel.split(path.sep).join('/');
  }
  return abs.split(path.sep).join('/');
}

function cercaPara(texto) {
  let cerca = '```';
  while (texto.includes(cerca)) cerca += '`';
  return cerca;
}

// { arquivo, linhaIni, linhaFim, texto, linguagem, pergunta, pastaJorel, limite }
function mensagemSelecao(o) {
  const limite = Math.max(200, Number(o.limite) || LIMITE_PADRAO);
  let texto = String(o.texto ?? '');
  let cortado = false;
  if (texto.length > limite) { texto = texto.slice(0, limite); cortado = true; }
  const caminho = caminhoParaJorel(o.arquivo, o.pastaJorel);
  const ini = Number(o.linhaIni) || 1;
  const fim = Math.max(ini, Number(o.linhaFim) || ini);
  const pergunta = String(o.pergunta || '').trim() || 'O que você acha deste trecho?';
  const cerca = cercaPara(texto);
  return [
    `${pergunta}`,
    '',
    `(Do editor do VS Code: ${caminho}, linhas ${ini}-${fim}${cortado ? `; seleção cortada em ${limite} caracteres` : ''})`,
    `${cerca}${o.linguagem || ''} ${caminho}:${ini}`,
    texto,
    cerca,
  ].join('\n');
}

// só o caminho: o Jorel lê o arquivo com as ferramentas dele
function mensagemRevisao(o) {
  const caminho = caminhoParaJorel(o.arquivo, o.pastaJorel);
  return `Revisa o arquivo ${caminho} pra mim (abri ele no VS Code). Mostra no painel o que você mudaria.`;
}

const semFimDeLinha = (s) => String(s).replace(/\r$/, '');

// Acha onde o trecho "antes" está no arquivo (linhas inteiras, ignorando espaço no fim e CRLF). Várias ocorrências: a mais perto de `linhaDica` (1-based).
// -> { ini, fim } (0-based, inclusive) ou null
function localizarTrecho(textoArquivo, antes, linhaDica = 1) {
  const linhas = String(textoArquivo).split('\n').map((l) => semFimDeLinha(l).trimEnd());
  const alvo = String(antes).replace(/\n+$/, '').split('\n').map((l) => semFimDeLinha(l).trimEnd());
  if (!alvo.length || (alvo.length === 1 && alvo[0] === '')) return null;
  let melhor = null;
  for (let i = 0; i + alvo.length <= linhas.length; i++) {
    let ok = true;
    for (let j = 0; j < alvo.length; j++) if (linhas[i + j] !== alvo[j]) { ok = false; break; }
    if (!ok) continue;
    if (!melhor || Math.abs(i + 1 - linhaDica) < Math.abs(melhor.ini + 1 - linhaDica)) melhor = { ini: i, fim: i + alvo.length - 1 };
  }
  return melhor;
}

// resolve o arquivo do trecho dentro da pasta do Jorel; nunca sai dela
function resolverArquivo(arquivo, pastaJorel) {
  if (!arquivo) return null;
  const abs = path.isAbsolute(arquivo) ? path.resolve(arquivo) : path.resolve(pastaJorel || '', arquivo);
  if (!pastaJorel) return path.isAbsolute(arquivo) ? abs : null;
  const rel = path.relative(path.resolve(pastaJorel), abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return abs;
}

module.exports = { LIMITE_PADRAO, caminhoParaJorel, mensagemSelecao, mensagemRevisao, localizarTrecho, resolverArquivo };
