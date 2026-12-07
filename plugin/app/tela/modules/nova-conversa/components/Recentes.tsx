'use client';
// Projetos recentes (porta desenharRecentes de web/app.js): as pastas das últimas conversas.
import { useEstado } from '../../../lib/estado';
import { nomePasta } from '../../../lib/formatacao';

export function Recentes({ aoEscolher }: { aoEscolher(pasta: string): void }) {
  const e = useEstado();
  const pastas = [...new Set(Object.values(e.sessoes).sort((a: any, b: any) => b.atualizada - a.atualizada).map((s: any) => s.pasta as string))].slice(0, 8);
  if (!pastas.length) return <div id="recentes" />;
  return (
    <div id="recentes">
      <h3>Projetos recentes</h3>
      <div className="pastas-rec">
        {pastas.map((p) => <button key={p} type="button" title={p} onClick={() => aoEscolher(p)}>{nomePasta(p)}</button>)}
      </div>
    </div>
  );
}
