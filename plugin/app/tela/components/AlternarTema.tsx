'use client';
import { useAcoes, useEstado } from '../lib/estado';
import { Botao } from './Botao';

// Tema neon / clássico (o dataset e o localStorage são tratados por mudarTema).
export function AlternarTema() {
  const { ui } = useEstado();
  const { mudarTema } = useAcoes();
  return (
    <Botao variante={['fantasma', 'pequeno']} id="btn-tema" title="Trocar tema (neon / clássico)" aria-label="Trocar tema"
      onClick={() => mudarTema(ui.tema === 'neon' ? 'classico' : 'neon')}>◐</Botao>
  );
}
