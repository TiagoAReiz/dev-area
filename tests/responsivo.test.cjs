'use strict';
// Responsividade da tela (celular pela rede local): checagens estáticas no HTML/CSS/JS, sem navegador.
// Pegam as regressões que já aconteceram: tema neon tirando a lateral da gaveta, campos < 16px (zoom do iOS),
// larguras fixas sem saída no celular, cabeçalho sem faixa rolável.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', 'plugin', 'app', 'web');
const ler = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
const html = ler('index.html');
const estilo = ler('estilo.css');
const neon = ler('tema-neon.css');
const app = ler('app.js');

// CSS -> [{ media: ['(max-width: 900px)', ...], seletores: ['a', 'b'], decl: 'x: y; ...' }]
function regras(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  const pilha = [];
  let buf = '';
  for (const ch of css) {
    if (ch === '{') { pilha.push(buf.trim()); buf = ''; } else if (ch === '}') {
      const cab = pilha.pop();
      if (cab !== undefined && !cab.startsWith('@') && buf.trim()) {
        out.push({ media: pilha.filter((p) => p.startsWith('@media')), seletores: cab.split(',').map((s) => s.trim()), decl: buf.trim() });
      }
      buf = '';
    } else buf += ch;
  }
  return out;
}
const todas = [...regras(estilo), ...regras(neon)];
const estreita = (r, max = 900) => r.media.some((m) => { const n = /max-width:\s*(\d+)px/.exec(m); return n && Number(n[1]) <= max; });
const larga = (r) => r.media.some((m) => /min-width:\s*(\d+)px/.test(m));
const comSeletor = (sel, filtro = () => true) => todas.filter((r) => filtro(r) && r.seletores.some((s) => s === sel || s.endsWith(` ${sel}`)));

test('meta viewport pronto para celular (largura, entalhe e teclado)', () => {
  const m = /<meta name="viewport" content="([^"]+)"/.exec(html);
  assert.ok(m, 'meta viewport presente');
  assert.match(m[1], /width=device-width/);
  assert.match(m[1], /initial-scale=1/);
  assert.match(m[1], /viewport-fit=cover/, 'safe-area só funciona com viewport-fit=cover');
  assert.match(m[1], /interactive-widget=resizes-content/, 'teclado encolhe o layout (compositor visível)');
  assert.doesNotMatch(m[1], /user-scalable=no|maximum-scale=1/, 'não travar o zoom (acessibilidade)');
});

test('altura da tela usa dvh (barra do navegador e teclado do celular)', () => {
  const app = comSeletor('#app').find((r) => /height:\s*100dvh/.test(r.decl));
  assert.ok(app, '#app com height: 100dvh');
  assert.ok(comSeletor('.gaveta-diff', estreita).some((r) => /100dvh/.test(r.decl)), 'gaveta de mudanças em tela cheia no celular');
});

test('lateral vira gaveta na janela estreita e nenhum tema a devolve para o grid', () => {
  const gaveta = comSeletor('#lateral', estreita);
  assert.ok(gaveta.some((r) => /position:\s*fixed/.test(r.decl) && /transform/.test(r.decl)), '#lateral fixed + transform até 900px');
  // bug real: o neon punha position: relative na lateral sem media query e ela voltava a ocupar metade da tela
  for (const r of comSeletor('#lateral')) {
    if (/position:\s*(relative|static|sticky)/.test(r.decl)) assert.ok(larga(r), `"${r.seletores.join(', ')}" muda position da lateral fora de @media (min-width)`);
  }
  assert.ok(comSeletor('body.lateral-aberta #lateral').length, 'estado aberto da gaveta');
  assert.match(html, /<div id="veu"/, 'véu atrás da gaveta');
});

test('campos com 16px no celular (o iOS dá zoom ao focar campo menor)', () => {
  const r = todas.find((x) => estreita(x) && x.seletores.some((s) => /^input/.test(s)) && x.seletores.includes('select') && x.seletores.includes('textarea'));
  assert.ok(r, 'regra de input/select/textarea em @media (max-width)');
  assert.match(r.decl, /font-size:\s*16px\s*!important/);
  for (const id of ['#entrada', '#paleta-busca', '#titulo']) assert.ok(r.seletores.includes(id), `${id} coberto (tem font-size próprio)`);
});

test('alvos de toque de pelo menos 40px', () => {
  const r = todas.find((x) => x.media.some((m) => /pointer:\s*coarse/.test(m)) && /min-height:\s*(4\d|[5-9]\d)px/.test(x.decl));
  assert.ok(r, 'regra de min-height >= 40px para toque');
  for (const sel of ['.pequeno', '.caixa-acoes button', '.cab-acoes select', '.menu button']) assert.ok(r.seletores.includes(sel), `${sel} com alvo de toque`);
});

test('cabeçalho da conversa: controles numa faixa rolável e ⋯ sempre visível', () => {
  assert.match(html, /class="cab-fixos"[\s\S]*id="btn-menu"/, '⋯ fora da faixa rolável');
  const faixa = comSeletor('.cab-acoes', (r) => estreita(r, 820)).find((r) => /overflow-x:\s*auto/.test(r.decl));
  assert.ok(faixa, '.cab-acoes rola de lado no celular');
  assert.ok(comSeletor('#cab', (r) => estreita(r, 820)).some((r) => /grid-template-areas/.test(r.decl)), '#cab em grade de 2 linhas');
});

test('janelas, paleta e popovers cabem no celular', () => {
  assert.ok(comSeletor('.modal-caixa', (r) => estreita(r, 640)).some((r) => /width:\s*100%/.test(r.decl) && /dvh/.test(r.decl)), 'modal vira folha de baixo');
  assert.ok(comSeletor('.paleta-caixa', (r) => estreita(r, 640)).some((r) => /width:\s*100%/.test(r.decl)), 'paleta largura toda');
  assert.ok(comSeletor('.pop-preview', (r) => estreita(r, 820)).some((r) => /left:/.test(r.decl) && /right:/.test(r.decl)), 'preview preso às bordas');
  assert.ok(comSeletor('.quadro-colunas', estreita).some((r) => /scroll-snap-type/.test(r.decl)), 'quadro com snap');
});

test('nenhuma largura fixa grande sem saída na janela estreita', () => {
  const ruins = [];
  for (const r of todas) {
    if (r.media.length) continue;
    for (const m of r.decl.matchAll(/(?:^|;)\s*((?:min-)?width):\s*(\d+)px/g)) {
      if (Number(m[2]) < 300) continue;
      const salvo = r.seletores.every((s) => todas.some((o) => estreita(o) && o.seletores.some((x) => x === s || x.endsWith(` ${s}`)) && new RegExp(`(^|;)\\s*${m[1]}:`).test(o.decl)));
      if (!salvo) ruins.push(`${r.seletores.join(', ')} { ${m[1]}: ${m[2]}px }`);
    }
  }
  assert.deepEqual(ruins, [], 'use min(Npx, 100%) ou sobrescreva numa @media (max-width)');
});

test('movimento reduzido e cenário neon mais leve no celular', () => {
  assert.match(estilo, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(neon, /@media \(prefers-reduced-motion: reduce\)[\s\S]*body::before \{ display: none; \}/, 'grade SMIL some com movimento reduzido');
  assert.ok(comSeletor('html[data-tema="neon"] body::after', (r) => estreita(r, 640)).some((r) => /display:\s*none/.test(r.decl)), 'grão desligado no celular');
  assert.ok(comSeletor('html[data-tema="neon"] #app::before', (r) => estreita(r, 640)).length, 'sol menor no celular');
});

test('não abre o teclado sozinho em tela de toque', () => {
  assert.match(app, /function focarSemTeclado/);
  assert.match(app, /pointer: coarse/);
  assert.doesNotMatch(app, /function abrirLateral\(\)[^\n]*\$\('#filtro'\)\.focus\(\)/, 'abrir a gaveta não foca a busca');
  assert.doesNotMatch(app, /if \(trocou \|\| !manterRolagem\) \$\('#entrada'\)\.focus\(\)/, 'abrir conversa não foca o compositor');
});
