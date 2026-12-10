'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { NovaConversa } from '../modules/nova-conversa/components/NovaConversa';
import { CHAVE_VER_TUDO, deveAbrirTaylor, escolherPrincipal } from '../lib/celular';
import { useEstado } from '../lib/estado';

// No celular a raiz abre o /taylor (a Taylor ouvindo), salvo "ver tudo" nesta aba.
// No tema Taylor o início abre direto a conversa principal (?nova=1 mostra a tela de nova conversa).
function Inicio() {
  const { ui, sessoes, carregado } = useEstado();
  const router = useRouter();
  const nova = useSearchParams().get('nova') === '1';
  const [celular, setCelular] = useState<boolean | null>(null);
  useEffect(() => {
    let verTudo = false;
    try { verTudo = sessionStorage.getItem(CHAVE_VER_TUDO) === '1'; } catch { /* sem storage */ }
    const ir = deveAbrirTaylor({ caminho: location.pathname, host: location.hostname, userAgent: navigator.userAgent, verTudo, nova });
    setCelular(ir);
    if (ir) router.replace('/taylor');
  }, [nova, router]);
  const taylor = ui.temaPronto && ui.tema === 'taylor' && !nova && celular === false;
  const principal = taylor && carregado ? escolherPrincipal(sessoes) : undefined;
  useEffect(() => { if (principal) router.replace(`/conversa/${principal}`); }, [principal, router]);
  if (celular !== false || (taylor && (!carregado || principal))) return null;
  return <NovaConversa />;
}

export default function Pagina() {
  return <Suspense fallback={null}><Inicio /></Suspense>;
}
