'use client';
import { Suspense, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Conversa } from '../../../modules/conversa/components/Conversa';
import { Jarvis } from '../../../modules/jarvis/components/Jarvis';
import { useEstado } from '../../../lib/estado';

// No modo Jarvis a conversa vira a visão imersiva; um agente aberto direto vai para o painel dele na conversa principal.
function Escolha() {
  const { ui, sessoes } = useEstado();
  const id = String(useParams<{ id: string }>().id);
  const router = useRouter();
  const pai = sessoes[id]?.pai && sessoes[sessoes[id].pai] ? sessoes[id].pai : null;
  const jarvis = ui.temaPronto && ui.tema === 'jarvis';
  useEffect(() => { if (jarvis && pai) router.replace(`/conversa/${pai}?agente=${id}`); }, [jarvis, pai, id, router]);
  if (!ui.temaPronto) return null; // espera o tema salvo para não montar a voz duas vezes
  if (!jarvis) return <Conversa />;
  return pai ? null : <Jarvis key={id} id={id} />;
}

// Suspense: a Conversa e o Jarvis leem ?agente= com useSearchParams
export default function PaginaConversa() {
  return <Suspense fallback={null}><Escolha /></Suspense>;
}
