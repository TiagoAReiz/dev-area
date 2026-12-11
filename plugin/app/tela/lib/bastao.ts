'use client';
// Passagem de bastão no cliente (Taylor <-> Jorel): chama /api/jorel e leva a tela para a outra conversa.
// Com `ouvir` o destino já abre o microfone (?ouvir=1, o mesmo deep link do /taylor); a voz do destino é quem cumprimenta.
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { api } from './api';
import { useEstado } from './estado';

export type Sessoes = Record<string, any>;
export const jorelAtivo = (sessoes: Sessoes): any | null =>
  Object.values<any>(sessoes || {}).filter((s) => s.jorel && !s.arquivada).sort((a, b) => b.atualizada - a.atualizada)[0] || null;

export function useBastao() {
  const router = useRouter();
  const { sessoes } = useEstado();
  const paraJorel = useCallback(async (de: string, op: { ouvir?: boolean; pasta?: string } = {}) => {
    const r = await api<{ jorel: { id: string } }>('POST', '/api/jorel', { acao: 'chamar', de, pasta: op.pasta });
    router.push(`/conversa/${r.jorel.id}${op.ouvir ? '?ouvir=1' : ''}`);
  }, [router]);
  const paraTaylor = useCallback(async (de: string, op: { ouvir?: boolean } = {}) => {
    const r = await api<{ principal: string }>('POST', '/api/jorel', { acao: 'voltar', de });
    router.push(`/conversa/${r.principal}${op.ouvir ? '?ouvir=1' : ''}`);
  }, [router]);
  return { paraJorel, paraTaylor, jorel: jorelAtivo(sessoes) };
}
