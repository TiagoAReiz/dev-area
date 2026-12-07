'use client';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';

type Props = {
  aoFechar(): void;
  className?: string;
  children: ReactNode;
  // elemento que não conta como "fora" (ex.: o botão que abre o popover)
  ignorar?: RefObject<HTMLElement | null>;
};

// Popover posicionado pelo CSS (.popover); fecha ao clicar fora ou com Esc.
export function Popover({ aoFechar, className, children, ignorar }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  useEffect(() => {
    const fora = (e: MouseEvent) => {
      const alvo = e.target as Node;
      if (ref.current?.contains(alvo) || ignorar?.current?.contains(alvo)) return;
      fechar.current();
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); fechar.current(); } };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', tecla); };
  }, [ignorar]);
  return <div ref={ref} className={`popover${className ? ` ${className}` : ''}`}>{children}</div>;
}
