'use client';
// Painel "Notificações" do menu ⋯ do Jarvis: ativar neste aparelho, testar, desligar e preferências.
import { useEffect, useState } from 'react';
import { api } from '../../../lib/api';
import { useAcoes } from '../../../lib/estado';
import { TEXTO_ESTADO, testar, useNotificacoes } from '../../../lib/notificacoes';

type Prefs = { ativo: boolean; turno: boolean };

export function PainelNotificacoes() {
  const { estado, ocupado, ativar, desativar } = useNotificacoes();
  const { toast } = useAcoes();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  useEffect(() => { api<{ prefs: Prefs }>('GET', '/api/push').then((r) => setPrefs(r.prefs)).catch(() => {}); }, []);
  const mudar = (p: Partial<Prefs>) => api<{ prefs: Prefs }>('PATCH', '/api/push', p).then((r) => setPrefs(r.prefs)).catch((e) => toast(e.message, 5000));
  const podeAtivar = estado === 'desativado';
  return (
    <div className="jv-notif">
      <p className="jv-notif-estado" data-estado={estado}>Notificações: <b>{TEXTO_ESTADO[estado]}</b></p>
      {podeAtivar ? <button type="button" className="jv-folha-item chama" disabled={ocupado} onClick={() => ativar().catch((e) => toast(e.message, 5000))}>
        <span className="jv-folha-ic" aria-hidden="true">◔</span><span>Ativar notificações</span></button> : null}
      {estado === 'ativado' ? (
        <>
          <button type="button" className="jv-folha-item" disabled={ocupado}
            onClick={() => testar().then((r) => toast(r.ok ? 'Mandei uma notificação de teste.' : 'O serviço de push não aceitou: desligue e ative de novo.', r.ok ? 2600 : 5000)).catch((e) => toast(e.message, 5000))}>
            <span className="jv-folha-ic" aria-hidden="true">✓</span><span>Testar notificação</span></button>
          <button type="button" className="jv-folha-item" disabled={ocupado} onClick={() => desativar()}>
            <span className="jv-folha-ic" aria-hidden="true">✕</span><span>Desligar neste aparelho</span></button>
        </>
      ) : null}
      {prefs ? (
        <div className="jv-notif-prefs">
          <label><input type="checkbox" checked={prefs.ativo} onChange={(e) => mudar({ ativo: e.target.checked })} /> Mandar notificações (todos os aparelhos)</label>
          <label><input type="checkbox" checked={prefs.turno} disabled={!prefs.ativo} onChange={(e) => mudar({ turno: e.target.checked })} /> Avisar quando a Taylor responder com o app fechado</label>
        </div>
      ) : null}
      <small className="jv-notif-nota">Avisa quando um agente termina, quando há permissão ou pergunta esperando e quando um vigia dispara. Vai só um título e uma linha, sem código nem caminhos.</small>
    </div>
  );
}
