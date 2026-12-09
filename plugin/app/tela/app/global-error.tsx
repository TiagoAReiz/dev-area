'use client';
// Erro no layout (lateral, modais, estado): substitui o "This page couldn't load" padrão do Next.
import './globals.css';
import '../styles/tema-neon.css';
import { FalhaTela } from '../components/FalhaTela';

export default function ErroGlobal({ error, reset }: { error: Error & { digest?: string }; reset(): void }) {
  return (
    <html lang="pt-BR" data-tema="neon">
      <body>
        <main className="falha-global"><FalhaTela error={error} reset={reset} global /></main>
      </body>
    </html>
  );
}
