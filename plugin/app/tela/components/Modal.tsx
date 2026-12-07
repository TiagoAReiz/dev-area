'use client';
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

type Props = {
  fechar(): void;
  titulo?: ReactNode;
  className?: string;
  rotulo?: string;
  children: ReactNode;
};

const FOCAVEIS = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Modal acessível: aria-modal, Esc fecha, clique no fundo fecha, foco preso dentro e devolvido ao fechar.
export function Modal({ fechar, titulo, className, rotulo, children }: Props) {
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    const c = caixa.current;
    if (c && !c.contains(document.activeElement)) (c.querySelector<HTMLElement>('input, textarea, select') ?? c).focus();
    return () => { anterior?.focus?.(); };
  }, []);
  const tecla = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(); return; }
    if (e.key !== 'Tab' || !caixa.current) return;
    const itens = [...caixa.current.querySelectorAll<HTMLElement>(FOCAVEIS)].filter((x) => x.offsetParent !== null);
    if (!itens.length) { e.preventDefault(); caixa.current.focus(); return; }
    const primeiro = itens[0], ultimo = itens[itens.length - 1], atual = document.activeElement;
    if (e.shiftKey && (atual === primeiro || atual === caixa.current)) { e.preventDefault(); ultimo.focus(); }
    else if (!e.shiftKey && atual === ultimo) { e.preventDefault(); primeiro.focus(); }
  };
  return (
    <div className="modal" onMouseDown={(e) => { if (e.target === e.currentTarget) fechar(); }} onKeyDown={tecla}>
      <div ref={caixa} className={`modal-caixa${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true"
        aria-label={rotulo ?? (typeof titulo === 'string' ? titulo : undefined)} tabIndex={-1}>
        {titulo ? <h3>{titulo}</h3> : null}
        {children}
      </div>
    </div>
  );
}
