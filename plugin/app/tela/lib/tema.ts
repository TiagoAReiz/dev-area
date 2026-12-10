// Temas da tela: "classico" (claro/escuro do sistema) e "taylor" (visual próprio da Taylor, a orquestradora).
// Valores antigos salvos no navegador migram: 'jarvis' (o tema da Taylor antes do nome) vira 'taylor';
// 'neon' (removido) e qualquer outro caem no clássico.
export type Tema = 'classico' | 'taylor';
export const TEMAS: [Tema, string][] = [['classico', 'Clássico'], ['taylor', 'Taylor']];

export function normalizarTema(valor: string | null | undefined): Tema {
  if (valor === 'taylor' || valor === 'jarvis') return 'taylor';
  return 'classico';
}
