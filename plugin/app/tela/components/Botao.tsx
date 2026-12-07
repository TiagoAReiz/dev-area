import type { ButtonHTMLAttributes } from 'react';

export type VarianteBotao = 'primario' | 'fantasma' | 'perigo' | 'pequeno';
type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variante?: VarianteBotao | VarianteBotao[] };

// Botão com as variantes do estilo.css (classes globais: primario, fantasma, perigo, pequeno).
export function Botao({ variante, className, type = 'button', ...resto }: Props) {
  const v = variante === undefined ? [] : Array.isArray(variante) ? variante : [variante];
  const classes = [...v, className].filter(Boolean).join(' ');
  return <button type={type} className={classes || undefined} {...resto} />;
}
