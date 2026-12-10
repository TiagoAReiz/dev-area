'use client';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

type Props = {
  aoFechar(): void;
  className?: string;
  children: ReactNode;
  // elemento que não conta como "fora" (ex.: o botão que abre o popover)
  ignorar?: RefObject<HTMLElement | null>;
  // com âncora, o popover vai para um portal no <body> com position: fixed, junto da âncora.
  // Assim ele escapa de overflow e de stacking contexts (transform, backdrop-filter, z-index)
  // dos painéis onde o botão mora (ex.: lateral com backdrop-filter).
  ancora?: RefObject<HTMLElement | null>;
};

const MARGEM = 8;

// Calcula a posição fixa: abaixo da âncora (ou acima, se não couber), alinhado à esquerda
// e preso dentro da viewport.
function posicionar(ancora: HTMLElement, caixa: HTMLElement): CSSProperties {
  const a = ancora.getBoundingClientRect();
  const larg = caixa.offsetWidth;
  const alt = caixa.offsetHeight;
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  let left = a.left;
  if (left + larg > vw - MARGEM) left = a.right - larg;
  left = Math.max(MARGEM, Math.min(left, vw - MARGEM - larg));
  const abaixo = vh - a.bottom - MARGEM;
  const acima = a.top - MARGEM;
  const top = alt + 6 <= abaixo || abaixo >= acima ? a.bottom + 6 : Math.max(MARGEM, a.top - 6 - alt);
  return { left, top };
}

// Popover que fecha ao clicar fora ou com Esc. Sem âncora, é posicionado pelo CSS (.popover).
export function Popover({ aoFechar, className, children, ignorar, ancora }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  const [pos, setPos] = useState<CSSProperties | null>(null);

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

  useLayoutEffect(() => {
    if (!ancora) return;
    const atualizar = () => {
      if (ancora.current && ref.current) setPos(posicionar(ancora.current, ref.current));
    };
    atualizar();
    window.addEventListener('resize', atualizar);
    window.addEventListener('scroll', atualizar, true);
    return () => { window.removeEventListener('resize', atualizar); window.removeEventListener('scroll', atualizar, true); };
  }, [ancora]);

  const classe = `popover${ancora ? ' popover-flutuante' : ''}${className ? ` ${className}` : ''}`;
  if (!ancora) return <div ref={ref} className={classe}>{children}</div>;
  // até medir, fica invisível para não piscar fora do lugar
  const estilo: CSSProperties = pos || { left: 0, top: 0, visibility: 'hidden' };
  return createPortal(<div ref={ref} className={classe} style={estilo}>{children}</div>, document.body);
}
