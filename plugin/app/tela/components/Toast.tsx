'use client';
import { useEstado } from '../lib/estado';

// Mostra os avisos de ui.toasts (quem cria e remove é useAcoes().toast).
export function Toast() {
  const { ui } = useEstado();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {ui.toasts.map((t) => <div key={t.id} className="toast">{t.texto}</div>)}
    </div>
  );
}
