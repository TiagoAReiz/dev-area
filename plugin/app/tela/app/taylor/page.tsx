'use client';
// Deep link da Taylor no celular: /taylor abre a conversa principal no tema Taylor e já tenta ouvir (?ouvir=1).
// O tema vale só nesta aba (sessionStorage): o tema salvo deste navegador e o do PC não mudam.
// /jarvis e /jarvis/ajuda (atalhos e PWA antigos) redirecionam para cá pelo next.config.mjs.
import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { escolherPrincipal } from '../../lib/celular';
import { useAcoes, useEstado } from '../../lib/estado';

export default function PaginaTaylor() {
  const { sessoes, carregado } = useEstado();
  const { temaDaAba } = useAcoes();
  const router = useRouter();
  useEffect(() => { temaDaAba('taylor'); }, [temaDaAba]);
  const principal = carregado ? escolherPrincipal(sessoes) : undefined;
  useEffect(() => { if (principal) router.replace(`/conversa/${principal}?ouvir=1`); }, [principal, router]);
  if (!carregado || principal) return <p className="tl-dica" style={{ margin: 'auto' }}>Conectando…</p>;
  return (
    <div style={{ margin: 'auto', padding: 24, textAlign: 'center' }}>
      <p>Nenhuma conversa ainda para abrir na Taylor.</p>
      <p><Link href="/?nova=1">Começar uma conversa</Link> · <Link href="/taylor/ajuda">Como usar no iPhone</Link></p>
    </div>
  );
}
