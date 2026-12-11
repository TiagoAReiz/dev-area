'use client';
// /jorel/painel: só o painel de trechos do Jorel, sem lateral nem chrome. Feito para ir num iframe/webview (fase 2: sidebar da extensão
// do VS Code; ver docs/jorel-vscode.md). O servidor só deixa embutir por esta origem, pelo webview do VS Code e por 127.0.0.1/localhost/ts.net,
// e a rota continua atrás do cookie de acesso.
import { useEffect } from 'react';
import { jorelAtivo } from '../../../lib/bastao';
import { useAcoes, useEstado } from '../../../lib/estado';
import { PainelTrechos } from '../../../modules/jorel/components/PainelTrechos';

export default function PainelDoJorel() {
  const { sessoes, carregado } = useEstado();
  const { carregarSessao, temaDaAba } = useAcoes();
  const j = jorelAtivo(sessoes);
  useEffect(() => { temaDaAba('taylor'); document.body.classList.add('modo-painel'); return () => document.body.classList.remove('modo-painel'); }, [temaDaAba]);
  useEffect(() => { if (j?.id) carregarSessao(j.id).catch(() => {}); }, [j?.id, carregarSessao]);
  return (
    <div className="jl-embutido" data-quem="jorel">
      <header><b>🤠 Jorel</b><span>{j ? (j.pasta || '').split(/[\/]/).filter(Boolean).pop() : ''}</span></header>
      {!carregado ? <p className="tl-dica">Conectando…</p>
        : j ? <PainelTrechos sessaoId={j.id} compacto />
          : <p className="tl-dica">O Jorel ainda não está na conversa. Chame-o pela tela (“Chamar Jorel”) ou diga “passa pro Jorel”.</p>}
    </div>
  );
}
