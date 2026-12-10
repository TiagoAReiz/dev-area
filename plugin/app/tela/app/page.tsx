'use client';
import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { NovaConversa } from '../modules/nova-conversa/components/NovaConversa';
import { escolherPrincipal } from '../modules/jarvis/components/Jarvis';
import { useEstado } from '../lib/estado';

// No modo Jarvis o início abre direto a conversa principal (?nova=1 mostra a tela de nova conversa).
function Inicio() {
  const { ui, sessoes, carregado } = useEstado();
  const router = useRouter();
  const nova = useSearchParams().get('nova') === '1';
  const jarvis = ui.temaPronto && ui.tema === 'jarvis' && !nova;
  const principal = jarvis && carregado ? escolherPrincipal(sessoes) : undefined;
  useEffect(() => { if (principal) router.replace(`/conversa/${principal}`); }, [principal, router]);
  if (jarvis && (!carregado || principal)) return null;
  return <NovaConversa />;
}

export default function Pagina() {
  return <Suspense fallback={null}><Inicio /></Suspense>;
}
