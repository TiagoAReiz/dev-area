'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAcoes, useEstado } from '../../../lib/estado';
import { api } from '../../../lib/api';
import { STATUS } from '../../../lib/tipos';
import { nomePasta, quando } from '../../../lib/formatacao';

// Sessão aberta no terminal (só leitura): dá para trazê-la para a tela e continuar por aqui.
export function Terminal({ sid }: { sid: string }) {
  const e = useEstado();
  const { toast, recarregar } = useAcoes();
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const s = e.terminal.find((x: any) => x.sid === sid);

  if (!s) {
    return (
      <section className="visao">
        <div className="barra-mini"><button className="fantasma pequeno btn-lateral" title="Mostrar conversas" aria-label="Mostrar conversas">☰</button></div>
        <div className="inicio-centro">
          <p className="sobre">No terminal</p>
          <p className="sub">{e.carregado ? 'Esta sessão do terminal não está mais aberta.' : 'Carregando…'}</p>
        </div>
      </section>
    );
  }

  const continuar = async () => {
    if (ocupado) return;
    setOcupado(true);
    try {
      const { sessao } = await api<any>('POST', '/api/sessoes', { pasta: s.pasta, retomar: s.sid, titulo: s.pedido?.slice(0, 70) });
      await recarregar();
      router.push(`/conversa/${sessao.id}`);
      toast('Sessão trazida para a tela. Mande uma mensagem para continuar.');
    } catch (x: any) {
      toast(x.message);
      setOcupado(false);
    }
  };

  return (
    <section className="visao">
      <div className="barra-mini"><button className="fantasma pequeno btn-lateral" title="Mostrar conversas" aria-label="Mostrar conversas">☰</button></div>
      <div className="inicio-centro">
        <p className="sobre">No terminal</p>
        <h2>{nomePasta(s.pasta)}</h2>
        <p className="sub mono">{`${s.pasta} · ${STATUS[s.status]}${s.padrao ? ` · padrão ${s.padrao}` : ''}${s.agentes ? ` · ${s.agentes} agente(s)` : ''} · ${quando(s.t)}`}</p>
        <blockquote>{s.pedido || '(sem pedido registrado)'}</blockquote>
        <p className="sub">Esta sessão está aberta no terminal. Para continuar por aqui, feche-a no terminal e clique abaixo.</p>
        <button className="primario" onClick={continuar} disabled={ocupado}>Continuar esta sessão aqui</button>
      </div>
    </section>
  );
}
