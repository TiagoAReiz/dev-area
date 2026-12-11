'use client';
// Na lateral da Taylor: o Jorel como agente-irmão especial (contexto separado, não é filho dela). Chama, abre e mostra o que ele faz.
import Link from 'next/link';
import { useBastao } from '../../../lib/bastao';
import { useAcoes, useEstado } from '../../../lib/estado';
import { nomePasta } from '../../../lib/formatacao';
import { STATUS } from '../../../lib/tipos';
import { Painel } from '../../taylor/components/Paineis';

export function CartaoJorel({ de, aoPassar }: { de: string; aoPassar?: () => void }) {
  const { jorel, paraJorel } = useBastao();
  const { toast } = useAcoes();
  const { local } = useEstado();
  const chamar = () => { aoPassar?.(); paraJorel(de, { ouvir: false }).catch((e) => toast(e.message, 5000)); };
  return (
    <Painel titulo="Jorel · parceiro de código" className="jl-cartao">
      {jorel ? (
        <div className={`tl-agente st-${jorel.status}`}>
          <Link href={`/conversa/${jorel.id}`} className="jl-irmao" title="Abrir a conversa com o Jorel">
            <span aria-hidden="true">🤠</span> <b>Jorel</b>
            <span className="tl-agente-st">{STATUS[jorel.status] || jorel.status}{jorel.pasta ? ` · ${nomePasta(jorel.pasta)}` : ''}</span>
          </Link>
        </div>
      ) : <p className="tl-vazio">Sem Jorel por perto. Ele olha e comenta código ao seu lado, sem encher o meu contexto.</p>}
      {jorel && local ? <a className="tl-mais" href="vscode://dev-area.jorel/painel" title="Os trechos de código do Jorel ficam na extensão do VS Code">🧩 Trechos no VS Code</a> : null}
      <button type="button" className="tl-mais" onClick={chamar}>{jorel ? '→ Passar pro Jorel' : '＋ Chamar o Jorel'}</button>
    </Painel>
  );
}
