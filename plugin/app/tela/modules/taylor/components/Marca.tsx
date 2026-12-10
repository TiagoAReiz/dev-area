// Monograma da Taylor: um "t" claro sobre a esfera coral → ameixa (o mesmo desenho de public/taylor.svg e dos ícones
// do PWA, gerados por scripts/gerar-icones-taylor.mjs). MarcaTaylor junta o monograma com o nome.
import { useId } from 'react';

export function Monograma({ tam = 28, className }: { tam?: number; className?: string }) {
  const id = `tl-mono-${useId().replace(/:/g, '')}`;
  return (
    <svg className={`tl-monograma${className ? ` ${className}` : ''}`} width={tam} height={tam} viewBox="14 14 72 72" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={id} cx="42%" cy="36%" r="70%">
          <stop offset="0" stopColor="#ffd2a8" />
          <stop offset=".45" stopColor="#ff8a76" />
          <stop offset="1" stopColor="#b44a8c" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="34" fill={`url(#${id})`} />
      <path d="M37 42H63M50 30V59Q50 69 60 69" fill="none" stroke="#fff8f4" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MarcaTaylor({ tam = 26 }: { tam?: number }) {
  return (
    <span className="tl-marca-nome">
      <Monograma tam={tam} />
      <b>Taylor</b>
    </span>
  );
}
