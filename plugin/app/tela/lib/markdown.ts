// Markdown seguro (portado de web/app.js): tudo do conteúdo é escapado antes de virar HTML.
export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
export function inline(s: string): string {
  const codigos: string[] = [];
  s = s.replace(/`([^`\n]+)`/g, (_, c) => { codigos.push(c); return `\u0000${codigos.length - 1}\u0000`; });
  s = esc(s)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)"]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)"]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<i>$2</i>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codigos[Number(i)])}</code>`);
}
const ITEM = /^\s*([-*+]|\d+[.)])\s+/;
export function md(texto: unknown): string {
  const linhas = String(texto || '').replace(/\r/g, '').split('\n');
  const out: string[] = [];
  let i = 0;
  while (i < linhas.length) {
    const l = linhas[i];
    const cerca = l.match(/^\s*(```|~~~)(.*)$/);
    if (cerca) {
      const corpo: string[] = [];
      i++;
      while (i < linhas.length && !linhas[i].trim().startsWith(cerca[1])) corpo.push(linhas[i++]);
      i++;
      out.push(`<pre><button class="copiar" type="button">copiar</button><code>${esc(corpo.join('\n'))}</code></pre>`);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?\s*:?-{2,}/.test(linhas[i + 1] || '')) {
      const cel = (x: string) => x.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
      const cab = cel(l);
      i += 2;
      const corpo: string[][] = [];
      while (i < linhas.length && /^\s*\|.*\|\s*$/.test(linhas[i])) corpo.push(cel(linhas[i++]));
      out.push(`<table><thead><tr>${cab.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${corpo.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    const h = l.match(/^(#{1,4})\s+(.*)$/);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (ITEM.test(l)) {
      const ordenada = /^\s*\d/.test(l);
      const itens: string[] = [];
      while (i < linhas.length && ITEM.test(linhas[i])) {
        let item = linhas[i].replace(ITEM, '');
        i++;
        while (i < linhas.length && /^\s{2,}\S/.test(linhas[i]) && !ITEM.test(linhas[i])) item += ` ${linhas[i++].trim()}`;
        const caixa = item.match(/^\[( |x)\]\s+(.*)$/i);
        itens.push(caixa ? `${caixa[1] === ' ' ? '☐' : '☑'} ${inline(caixa[2])}` : inline(item));
      }
      const tag = ordenada ? 'ol' : 'ul';
      out.push(`<${tag}>${itens.map((x) => `<li>${x}</li>`).join('')}</${tag}>`);
      continue;
    }
    if (/^>\s?/.test(l)) {
      const q: string[] = [];
      while (i < linhas.length && /^>\s?/.test(linhas[i])) q.push(linhas[i++].replace(/^>\s?/, ''));
      out.push(`<blockquote>${inline(q.join(' '))}</blockquote>`);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (!l.trim()) { i++; continue; }
    const p: string[] = [];
    while (i < linhas.length && linhas[i].trim() && !/^(#{1,4}\s|\s*```|\s*~~~|\s*([-*+]|\d+[.)])\s+|>)/.test(linhas[i]) && !/^\s*\|.*\|\s*$/.test(linhas[i])) p.push(linhas[i++]);
    if (!p.length) { out.push(`<p>${inline(l)}</p>`); i++; continue; }
    out.push(`<p>${p.map(inline).join('<br>')}</p>`);
  }
  return out.join('');
}
