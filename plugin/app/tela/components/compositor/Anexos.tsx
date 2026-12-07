'use client';
// Anexos pendentes do compositor (adicionarArquivos/desenharAnexos de web/app.js).
import { useCallback, useState } from 'react';
import { iconeTipo } from '../../lib/formatacao';

export const LIMITE_ANEXO = 300 * 1024 * 1024;

export type AnexoPendente = { arquivo: File; url: string | null };

export function useAnexos(toast: (texto: string, ms?: number) => void) {
  const [lista, setLista] = useState<AnexoPendente[]>([]);

  const adicionar = useCallback((arquivos: Iterable<File>) => {
    const novos: AnexoPendente[] = [];
    for (const f of arquivos) {
      if (f.size > LIMITE_ANEXO) { toast(`${f.name}: grande demais (máx. 300 MB)`); continue; }
      novos.push({ arquivo: f, url: f.type.startsWith('image/') ? URL.createObjectURL(f) : null });
    }
    if (novos.length) setLista((l) => [...l, ...novos]);
  }, [toast]);

  const remover = useCallback((i: number) => {
    setLista((l) => {
      const a = l[i];
      if (a?.url) URL.revokeObjectURL(a.url);
      return l.filter((_, j) => j !== i);
    });
  }, []);

  const limpar = useCallback(() => {
    setLista((l) => { for (const a of l) if (a.url) URL.revokeObjectURL(a.url); return []; });
  }, []);

  return { lista, adicionar, remover, limpar };
}

export function Anexos({ lista, aoRemover }: { lista: AnexoPendente[]; aoRemover(i: number): void }) {
  return (
    <div id="anexos-pendentes">
      {lista.map((a, i) => (
        <div className="pend" title={a.arquivo.name} key={`${a.arquivo.name}-${i}`}>
          {a.url ? <img src={a.url} alt="" /> : <span className="ic">{iconeTipo(a.arquivo.type || '')}</span>}
          <span>{a.arquivo.name}</span>
          <button type="button" title="remover" aria-label={`Remover ${a.arquivo.name}`} onClick={() => aoRemover(i)}>×</button>
        </div>
      ))}
    </div>
  );
}
