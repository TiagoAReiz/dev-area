'use client';
// A presença da Taylor: uma forma orgânica (três camadas de "blob" com gradiente vivo) desenhada num canvas.
// Respira parada, pulsa ouvindo, gira e brilha pensando, ondula com o áudio falando (nivelVoz de lib/voz.ts; sem medida,
// uma onda estilizada) e fica âmbar quando precisa de você. Cor e ritmo mudam suaves entre os estados.
// Leve: ~100 pontos por camada, densidade de pixel no máximo 2, para quando a aba some (rAF) e, com
// prefers-reduced-motion, desenha só um quadro parado por estado. Aura e ondas em volta são CSS (styles/tema-taylor.css).
import { useEffect, useRef } from 'react';
import { nivelVoz } from '../../../lib/voz';

export type EstadoPresenca = 'ouvindo' | 'pensando' | 'falando' | 'esperando' | 'ocioso' | 'offline';

export const ROTULO_PRESENCA: Record<EstadoPresenca, string> = {
  ouvindo: 'Ouvindo', pensando: 'Pensando', falando: 'Falando', esperando: 'Precisa de você', ocioso: 'Pronta', offline: 'Sem conexão',
};
export const ROTULO_PRESENCA_JOREL: Record<EstadoPresenca, string> = { ...ROTULO_PRESENCA, ocioso: 'Pronto', pensando: 'Matutando' };
export type QuemPresenca = 'taylor' | 'jorel';

type Cor = [number, number, number];
const hex = (h: string): Cor => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Cor;
// [clara, meio, funda] por estado: coral é a assinatura; lilás só no pensar; âmbar só quando precisa de você
const PALETAS: Record<EstadoPresenca, [Cor, Cor, Cor]> = {
  ocioso: [hex('#ffc9a3'), hex('#ff8a76'), hex('#c2527f')],
  ouvindo: [hex('#ffe1c2'), hex('#ff9d7e'), hex('#e0577f')],
  pensando: [hex('#e3d6ff'), hex('#a98bff'), hex('#d0609a')],
  falando: [hex('#fff0d9'), hex('#ff8466'), hex('#e8467a')],
  esperando: [hex('#ffefc4'), hex('#ffbe5c'), hex('#e0704a')],
  offline: [hex('#a89ca8'), hex('#6e6470'), hex('#3f3743')],
};
// o Jorel é verde-sálvia com toques de ocre (campo), para nunca confundir com a Taylor (coral)
const PALETAS_JOREL: Record<EstadoPresenca, [Cor, Cor, Cor]> = {
  ...PALETAS,
  ocioso: [hex('#e6f2c8'), hex('#9cc66f'), hex('#4f7f3f')],
  ouvindo: [hex('#f1f7d6'), hex('#b4d878'), hex('#5e9444')],
  pensando: [hex('#fbe9b8'), hex('#e0b455'), hex('#a8742f')],
  falando: [hex('#f5f9dc'), hex('#a2d06a'), hex('#4f8f3a')],
};
// def: quanto a forma se deforma; vel: velocidade das ondas; resp: período da respiração (s); amp: tamanho dela;
// giro: velocidade do brilho interno; escala: tamanho base
type Ritmo = { def: number; vel: number; resp: number; amp: number; giro: number; escala: number };
const RITMOS: Record<EstadoPresenca, Ritmo> = {
  ocioso: { def: 0.035, vel: 0.35, resp: 5.5, amp: 0.025, giro: 0.12, escala: 0.94 },
  ouvindo: { def: 0.05, vel: 0.6, resp: 1.9, amp: 0.045, giro: 0.25, escala: 1 },
  pensando: { def: 0.075, vel: 1.25, resp: 3.2, amp: 0.02, giro: 1.4, escala: 0.96 },
  falando: { def: 0.045, vel: 0.9, resp: 2.6, amp: 0.02, giro: 0.5, escala: 1.02 },
  esperando: { def: 0.04, vel: 0.5, resp: 1.4, amp: 0.05, giro: 0.3, escala: 0.98 },
  offline: { def: 0.015, vel: 0.12, resp: 8, amp: 0.01, giro: 0.05, escala: 0.9 },
};
// harmônicos de cada camada: [k, peso, fase inicial, sentido]
const CAMADAS = [
  { tam: 1, alfa: 1, ondas: [[2, 1, 0.3, 1], [3, 0.8, 1.7, -1], [5, 0.45, 4.1, 1]] },
  { tam: 0.86, alfa: 0.78, ondas: [[2, 0.9, 2.2, -1], [4, 0.7, 0.9, 1], [3, 0.5, 5.3, 1]] },
  { tam: 0.58, alfa: 0.62, ondas: [[3, 1, 3.4, 1], [2, 0.6, 1.1, -1], [5, 0.4, 2.6, -1]] },
] as const;
const PONTOS = 96;

const mistura = (a: number, b: number, t: number) => a + (b - a) * t;
const rgba = (c: number[], a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

export function Presenca({ estado, aoClicar, dica, quem = 'taylor' }: { estado: EstadoPresenca; aoClicar(): void; dica: string; quem?: QuemPresenca }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const alvo = useRef(estado);
  alvo.current = estado;
  const paletas = useRef(quem === 'jorel' ? PALETAS_JOREL : PALETAS);
  paletas.current = quem === 'jorel' ? PALETAS_JOREL : PALETAS;
  const rotulos = quem === 'jorel' ? ROTULO_PRESENCA_JOREL : ROTULO_PRESENCA;
  const redesenhar = useRef<(() => void) | null>(null);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const parado = window.matchMedia('(prefers-reduced-motion: reduce)');
    // estado corrente (interpolado em direção ao alvo a cada quadro)
    const atual = { cores: paletas.current[alvo.current].map((c) => [...c]), ritmo: { ...RITMOS[alvo.current] }, nivel: 0, fase: 0 };
    let lado = 0;
    const medir = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const css = cv.clientWidth;
      lado = Math.max(1, Math.round(css * dpr));
      if (cv.width !== lado) { cv.width = lado; cv.height = lado; }
    };
    medir();
    const ro = new ResizeObserver(() => { medir(); if (parado.matches) desenhar(0, true); });
    ro.observe(cv);

    let quadro = 0;
    let antes = performance.now();
    let t = 0;

    function desenhar(dt: number, instantaneo = false) {
      const est = alvo.current;
      const k = instantaneo ? 1 : 1 - Math.exp(-dt * 3.2);
      const pal = paletas.current[est];
      atual.cores.forEach((c, i) => { for (let j = 0; j < 3; j++) c[j] = mistura(c[j], pal[i][j], k); });
      const r = RITMOS[est];
      for (const ch of Object.keys(r) as (keyof Ritmo)[]) atual.ritmo[ch] = mistura(atual.ritmo[ch], r[ch], k);
      // nível da fala: medido quando dá; senão uma onda estilizada (duas senoides fora de fase)
      let n = 0;
      if (est === 'falando' && !instantaneo) {
        const medido = nivelVoz();
        n = medido != null && medido > 0.02 ? medido : 0.32 + 0.22 * Math.sin(t * 8.3) * Math.sin(t * 3.1 + 1);
      }
      atual.nivel = mistura(atual.nivel, n, n > atual.nivel ? 0.45 : 0.12);
      const { def, vel, resp, amp, giro, escala } = atual.ritmo;
      atual.fase += dt * vel;

      const c = lado / 2;
      const R = lado * 0.33 * escala * (1 + amp * Math.sin((t / resp) * Math.PI * 2)) * (1 + atual.nivel * 0.08);
      ctx!.clearRect(0, 0, lado, lado);
      CAMADAS.forEach((cam, i) => {
        const raio = R * cam.tam;
        ctx!.beginPath();
        for (let p = 0; p <= PONTOS; p++) {
          const th = (p / PONTOS) * Math.PI * 2;
          let d = 0;
          for (const [kk, peso, f0, sent] of cam.ondas) d += peso * Math.sin(kk * th + f0 + atual.fase * sent * (1 + kk * 0.15));
          d *= def;
          d += atual.nivel * 0.09 * Math.sin(6 * th + t * 7 + i * 2);
          const rr = raio * (1 + d);
          const x = c + Math.cos(th) * rr; const y = c + Math.sin(th) * rr;
          if (p) ctx!.lineTo(x, y); else ctx!.moveTo(x, y);
        }
        ctx!.closePath();
        // brilho interno que gira: o centro do gradiente passeia em volta do meio
        const ang = t * giro + i * 2.1;
        const gx = c + Math.cos(ang) * raio * 0.38; const gy = c + Math.sin(ang) * raio * 0.38 - raio * 0.12;
        const g = ctx!.createRadialGradient(gx, gy, raio * 0.05, c, c, raio * 1.12);
        const [clara, meio, funda] = atual.cores;
        if (i === 0) { g.addColorStop(0, rgba(meio, 1)); g.addColorStop(0.7, rgba(funda, 0.95)); g.addColorStop(1, rgba(funda, 0.75)); }
        else if (i === 1) { g.addColorStop(0, rgba(clara, 0.95)); g.addColorStop(0.6, rgba(meio, 0.55)); g.addColorStop(1, rgba(meio, 0)); }
        else { g.addColorStop(0, 'rgba(255,250,245,.95)'); g.addColorStop(0.5, rgba(clara, 0.5)); g.addColorStop(1, rgba(clara, 0)); }
        ctx!.globalCompositeOperation = i ? 'screen' : 'source-over';
        ctx!.globalAlpha = cam.alfa;
        ctx!.fillStyle = g;
        ctx!.fill();
      });
      ctx!.globalCompositeOperation = 'source-over';
      ctx!.globalAlpha = 1;
    }

    function laco(agora: number) {
      const dt = Math.min(0.05, (agora - antes) / 1000);
      antes = agora;
      t += dt;
      desenhar(dt);
      quadro = requestAnimationFrame(laco);
    }
    function ligar() {
      cancelAnimationFrame(quadro);
      if (parado.matches) { redesenhar.current = () => desenhar(0, true); desenhar(0, true); return; }
      redesenhar.current = null;
      antes = performance.now();
      quadro = requestAnimationFrame(laco);
    }
    ligar();
    parado.addEventListener('change', ligar);
    return () => { cancelAnimationFrame(quadro); ro.disconnect(); parado.removeEventListener('change', ligar); };
  }, []);

  // movimento reduzido: um quadro novo só quando o estado muda
  useEffect(() => { redesenhar.current?.(); }, [estado]);

  return (
    <button type="button" className="tl-presenca" data-estado={estado} onClick={aoClicar} title={dica} aria-label={`${rotulos[estado]}. ${dica}`}>
      <span className="tl-presenca-visual" aria-hidden="true">
        <span className="tl-aura" />
        <span className="tl-ondas"><i /><i /><i /></span>
        <canvas ref={canvas} className="tl-forma" />
      </span>
      <span className="tl-estado"><i aria-hidden="true" />{rotulos[estado]}</span>
    </button>
  );
}
