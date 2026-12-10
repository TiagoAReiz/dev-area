'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { NovaConversa } from '../modules/nova-conversa/components/NovaConversa';
import { CHAVE_VER_TUDO, deveAbrirJarvis, escolherPrincipal } from '../lib/celular';
import { useEstado } from '../lib/estado';

// No celular a raiz abre o /jarvis (a Taylor ouvindo), salvo "ver tudo" nesta aba.
// No modo Jarvis o início abre direto a conversa principal (?nova=1 mostra a tela de nova conversa).
function Inicio() {
  const { ui, sessoes, carregado } = useEstado();
  const router = useRouter();
  const nova = useSearchParams().get('nova') === '1';
  const [celular, setCelular] = useState<boolean | null>(null);
  useEffect(() => {
    let verTudo = false;
    try { verTudo = sessionStorage.getItem(CHAVE_VER_TUDO) === '1'; } catch { /* sem storage */ }
    const ir = deveAbrirJarvis({ caminho: location.pathname, host: location.hostname, userAgent: navigator.userAgent, verTudo, nova });
    setCelular(ir);
    if (ir) router.replace('/jarvis');
  }, [nova, router]);
  const jarvis = ui.temaPronto && ui.tema === 'jarvis' && !nova && celular === false;
  const principal = jarvis && carregado ? escolherPrincipal(sessoes) : undefined;
  useEffect(() => { if (principal) router.replace(`/conversa/${principal}`); }, [principal, router]);
  if (celular !== false || (jarvis && (!carregado || principal))) return null;
  return <NovaConversa />;
}

export default function Pagina() {
  return <Suspense fallback={null}><Inicio /></Suspense>;
}
