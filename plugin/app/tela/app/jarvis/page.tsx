'use client';
// Deep link do Jarvis no celular: /jarvis abre a conversa principal no modo Jarvis e já tenta ouvir (?ouvir=1).
// O tema vale só nesta aba (sessionStorage): o tema salvo deste navegador e o do PC não mudam.
import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { escolherPrincipal } from '../../modules/jarvis/components/Jarvis';
import { useAcoes, useEstado } from '../../lib/estado';

export default function PaginaJarvis() {
  const { sessoes, carregado } = useEstado();
  const { temaDaAba } = useAcoes();
  const router = useRouter();
  useEffect(() => { temaDaAba('jarvis'); }, [temaDaAba]);
  const principal = carregado ? escolherPrincipal(sessoes) : undefined;
  useEffect(() => { if (principal) router.replace(`/conversa/${principal}?ouvir=1`); }, [principal, router]);
  if (!carregado || principal) return <p className="jv-dica" style={{ margin: 'auto' }}>Conectando…</p>;
  return (
    <div style={{ margin: 'auto', padding: 24, textAlign: 'center' }}>
      <p>Nenhuma conversa ainda para abrir no Jarvis.</p>
      <p><Link href="/?nova=1">Começar uma conversa</Link> · <Link href="/jarvis/ajuda">Como usar no iPhone</Link></p>
    </div>
  );
}
