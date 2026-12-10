'use client';
// Núcleo do modo Jarvis: anéis em SVG que reagem ao estado (ouvindo, pensando, falando, precisa de você, ocioso).
// A animação é toda em CSS (styles/tema-jarvis.css), por estado em data-estado; prefers-reduced-motion desliga o giro.
export type EstadoNucleo = 'ouvindo' | 'pensando' | 'falando' | 'esperando' | 'ocioso' | 'offline';

export const ROTULO_NUCLEO: Record<EstadoNucleo, string> = {
  ouvindo: 'Ouvindo', pensando: 'Pensando', falando: 'Falando', esperando: 'Precisa de você', ocioso: 'Pronta', offline: 'Sem conexão',
};

// marcas do anel externo (60 traços, um maior a cada 5)
const TRACOS = Array.from({ length: 60 }, (_, i) => i);

export function Nucleo({ estado, aoClicar, dica }: { estado: EstadoNucleo; aoClicar(): void; dica: string }) {
  return (
    <button type="button" className="jv-nucleo" data-estado={estado} onClick={aoClicar} title={dica} aria-label={`${ROTULO_NUCLEO[estado]}. ${dica}`}>
      <svg viewBox="0 0 400 400" aria-hidden="true" focusable="false">
        <defs>
          <radialGradient id="jv-brilho" cx="50%" cy="50%" r="50%">
            <stop offset="0%" style={{ stopColor: 'var(--jv-cor-forte)', stopOpacity: 0.95 }} />
            <stop offset="35%" style={{ stopColor: 'var(--jv-cor)', stopOpacity: 0.55 }} />
            <stop offset="70%" style={{ stopColor: 'var(--jv-cor)', stopOpacity: 0.12 }} />
            <stop offset="100%" style={{ stopColor: 'var(--jv-cor)', stopOpacity: 0 }} />
          </radialGradient>
        </defs>
        <circle className="jv-halo" cx="200" cy="200" r="196" fill="url(#jv-brilho)" />
        <g className="jv-anel jv-anel-tracos">
          {TRACOS.map((i) => (
            <line key={i} x1="200" y1={i % 5 ? 14 : 8} x2="200" y2="24" transform={`rotate(${i * 6} 200 200)`} />
          ))}
        </g>
        <g className="jv-anel jv-anel-arcos">
          <circle cx="200" cy="200" r="150" pathLength="100" strokeDasharray="18 7 4 7 30 9 6 19" />
        </g>
        <g className="jv-anel jv-anel-fino">
          <circle cx="200" cy="200" r="128" pathLength="100" strokeDasharray="1 2" />
        </g>
        <g className="jv-anel jv-anel-varredura">
          <circle cx="200" cy="200" r="112" pathLength="100" strokeDasharray="22 78" />
        </g>
        <g className="jv-ondas">
          <circle cx="200" cy="200" r="92" />
          <circle cx="200" cy="200" r="92" />
          <circle cx="200" cy="200" r="92" />
        </g>
        <circle className="jv-miolo" cx="200" cy="200" r="70" />
        <circle className="jv-miolo-borda" cx="200" cy="200" r="70" />
        <g className="jv-barras">
          {Array.from({ length: 24 }, (_, i) => (
            <rect key={i} x="198" y="142" width="4" height="16" rx="2" transform={`rotate(${i * 15} 200 200)`} style={{ animationDelay: `${(i % 6) * -0.13}s` }} />
          ))}
        </g>
      </svg>
      <span className="jv-nucleo-rotulo">{ROTULO_NUCLEO[estado]}</span>
    </button>
  );
}
