'use client';
// Erro numa página: a lateral continua de pé e só o conteúdo mostra a falha.
import { FalhaTela } from '../components/FalhaTela';

export default function Erro({ error, reset }: { error: Error & { digest?: string }; reset(): void }) {
  return <FalhaTela error={error} reset={reset} />;
}
