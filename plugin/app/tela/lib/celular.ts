// Celular e conversa principal (a Taylor): funções puras, testadas em tests/celular.test.cjs.

// "Ver tudo" no Jarvis: nesta aba o celular para de cair no /jarvis ao abrir a raiz (some ao fechar a aba).
export const CHAVE_VER_TUDO = 'devarea-ver-tudo';

// Conversa principal: a marcada como principal; sem marcada, a de agentes mais recente; sem nenhuma, a mais recente.
// Agentes (filhos de uma conversa que existe) e arquivadas ficam de fora.
export function escolherPrincipal(sessoes: Record<string, any>): string | undefined {
  const todas = Object.values<any>(sessoes || {});
  const raiz = todas.filter((s) => !(s.pai && sessoes[s.pai]) && !s.arquivada).sort((a, b) => b.atualizada - a.atualizada);
  const marcada = raiz.find((s) => s.principal);
  if (marcada) return marcada.id;
  const temFilho = new Set(todas.filter((s) => s.pai).map((s) => s.pai));
  return (raiz.find((s) => temFilho.has(s.id)) || raiz[0])?.id;
}

const LOCAIS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const MOBILE = /iPhone|iPad|iPod|Android|Mobile/i;

// Acesso de outro aparelho (Tailscale ou IP da rede: só aparelhos pareados entram) ou navegador de celular.
export function ehAcessoCelular({ host, userAgent }: { host?: string; userAgent?: string }): boolean {
  const h = String(host || '').toLowerCase(); // location.hostname (sem porta)
  return (!!h && !LOCAIS.has(h)) || MOBILE.test(String(userAgent || ''));
}

// Abrir a raiz "/" no celular leva direto ao /jarvis, salvo "?nova=1" ou "ver tudo" nesta aba.
export function deveAbrirJarvis({ caminho, host, userAgent, verTudo, nova }:
  { caminho: string; host?: string; userAgent?: string; verTudo?: boolean; nova?: boolean }): boolean {
  if (caminho !== '/' || verTudo || nova) return false;
  return ehAcessoCelular({ host, userAgent });
}
