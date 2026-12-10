'use client';
import { useRef, useState } from 'react';
import { TEMAS, useAcoes, useEstado } from '../lib/estado';
import { Botao } from './Botao';
import { Popover } from './Popover';

const DICA: Record<string, string> = {
  classico: 'Claro/escuro do sistema',
  taylor: 'Visual da Taylor: conversa por voz em foco',
};

// Seletor de tema (clássico / Taylor). O dataset e o localStorage são tratados por mudarTema.
export function AlternarTema() {
  const { ui } = useEstado();
  const { mudarTema } = useAcoes();
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLSpanElement>(null);
  return (
    <span className="alternar-tema" ref={botao}>
      <Botao variante={['fantasma', 'pequeno']} id="btn-tema" title="Trocar tema" aria-label="Trocar tema"
        aria-haspopup="menu" aria-expanded={aberto} onClick={() => setAberto((a) => !a)}>◐</Botao>
      {aberto ? (
        <Popover className="menu-tema" aoFechar={() => setAberto(false)} ignorar={botao} ancora={botao}>
          <div role="menu" aria-label="Tema">
            {TEMAS.map(([t, nome]) => (
              <button key={t} type="button" role="menuitemradio" aria-checked={ui.tema === t} data-tema-opcao={t}
                className={ui.tema === t ? 'sel' : ''} onClick={() => { setAberto(false); if (ui.tema !== t) mudarTema(t); }}>
                <b>{nome}</b><small>{DICA[t]}</small>
              </button>
            ))}
          </div>
        </Popover>
      ) : null}
    </span>
  );
}
