'use client';
import { Suspense, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Conversa } from '../../../modules/conversa/components/Conversa';
import { Taylor } from '../../../modules/taylor/components/Taylor';
import { Jorel } from '../../../modules/jorel/components/Jorel';
import { useAcoes, useEstado } from '../../../lib/estado';

// No tema Taylor a conversa vira a visão imersiva; um agente aberto direto vai para o painel dele na conversa principal.
function Escolha() {
  const { ui, sessoes } = useEstado();
  const { temaDaAba } = useAcoes();
  const id = String(useParams<{ id: string }>().id);
  const router = useRouter();
  const pai = sessoes[id]?.pai && sessoes[sessoes[id].pai] ? sessoes[id].pai : null;
  const taylor = ui.temaPronto && ui.tema === 'taylor';
  const ehJorel = !!sessoes[id]?.jorel;
  // o Jorel usa o visual do tema Taylor (variáveis e painéis): nesta aba o tema vira o dela
  useEffect(() => { if (ehJorel && ui.temaPronto && ui.tema !== 'taylor') temaDaAba('taylor'); }, [ehJorel, ui.temaPronto, ui.tema, temaDaAba]);
  useEffect(() => { if (taylor && pai) router.replace(`/conversa/${pai}?agente=${id}`); }, [taylor, pai, id, router]);
  if (!ui.temaPronto) return null; // espera o tema salvo para não montar a voz duas vezes
  if (ehJorel) return taylor ? <Jorel key={id} id={id} /> : null;
  if (!taylor) return <Conversa />;
  return pai ? null : <Taylor key={id} id={id} />;
}

// Suspense: a Conversa e a Taylor leem ?agente= com useSearchParams
export default function PaginaConversa() {
  return <Suspense fallback={null}><Escolha /></Suspense>;
}
