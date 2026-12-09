'use client';
// Tela de erro das rotas (error.tsx / global-error.tsx). Sem isso, qualquer exceção no cliente vira o
// "This page couldn't load" do Next e derruba a tela inteira.
// - Falha de carregamento (chunk de uma versão anterior depois da atualização, servidor reiniciando):
//   recarrega sozinho uma vez a cada 30 s.
// - Outro erro: mostra a mensagem, manda para o servidor.log (/api/erro-cliente) e oferece tentar de novo.
import { useEffect } from 'react';

const CHAVE = 'devarea-recarregou-erro';

function ehFalhaDeCarga(erro: Error): boolean {
  return /ChunkLoadError|Loading (CSS )?chunk|Failed to fetch|NetworkError|Load failed|fetch failed|server components? render/i
    .test(`${erro?.name} ${erro?.message}`);
}

export function FalhaTela({ error, reset, global = false }: { error: Error & { digest?: string }; reset(): void; global?: boolean }) {
  const deCarga = ehFalhaDeCarga(error);

  useEffect(() => {
    const corpo = JSON.stringify({
      rota: location.pathname, global, nome: error?.name, mensagem: error?.message,
      digest: error?.digest, pilha: String(error?.stack || '').slice(0, 4000),
    });
    fetch('/api/erro-cliente', { method: 'POST', headers: { 'content-type': 'application/json' }, body: corpo, keepalive: true }).catch(() => {});
    if (!deCarga) return;
    const ultimo = Number(sessionStorage.getItem(CHAVE) || 0);
    if (Date.now() - ultimo > 30_000) {
      sessionStorage.setItem(CHAVE, String(Date.now()));
      setTimeout(() => location.reload(), 800);
    }
  }, [error, deCarga, global]);

  return (
    <section className="falha-tela" role="alert">
      <h2>{deCarga ? 'Recarregando a tela…' : 'Algo quebrou nesta parte da tela'}</h2>
      <p className="sub">
        {deCarga
          ? 'O servidor da tela reiniciou ou foi atualizado. Se não voltar sozinho, recarregue.'
          : 'As conversas e os agentes continuam rodando no servidor. O erro foi gravado no log da tela.'}
      </p>
      {!deCarga && error?.message ? <pre>{error.message}</pre> : null}
      <div className="botoes">
        {!deCarga ? <button type="button" className="primario" onClick={() => reset()}>Tentar de novo</button> : null}
        <button type="button" onClick={() => location.reload()}>Recarregar</button>
      </div>
    </section>
  );
}
