'use client';
import { useCallback, useEffect, useState } from 'react';
import { Botao } from '../../../components/Botao';
import { Modal } from '../../../components/Modal';
import { api } from '../../../lib/api';
import { useAcoes, useEstado } from '../../../lib/estado';
import { quando } from '../../../lib/formatacao';
import { Tailscale } from './Tailscale';

// Celular (acesso pela rede local): liga/desliga, QR de uso único, escolha de IP, aparelhos e Tailscale.
export function ModalCelular({ fechar }: { args?: any; fechar(): void }) {
  const { rede: redeEvento } = useEstado() as any;
  const { toast } = useAcoes();
  const [rede, setRede] = useState<any>(null);
  const [ts, setTs] = useState<any>(null);
  const [ip, setIp] = useState('');
  const [qrTailscale, setQrTailscale] = useState(false);
  const [qr, setQr] = useState<{ svg: string; url: string } | null>(null);
  const [gerar, setGerar] = useState(0);

  useEffect(() => {
    let vivo = true;
    api('GET', '/api/rede').then((r) => { if (vivo) { setTs(r.tailscale); setRede(r.rede); } }).catch((e) => toast(e.message, 5000));
    return () => { vivo = false; };
  }, [toast]);
  useEffect(() => { if (redeEvento) setRede(redeEvento); }, [redeEvento]);

  const ips: any[] = rede?.ips ?? [];
  const ipAtual = ip || ips[0]?.ip || '';
  const ativo = !!rede?.ativo;

  // gera o QR (uso único) ao ligar, trocar de IP/modo ou pedir outro código
  useEffect(() => {
    if (!ativo) { setQr(null); return; }
    let vivo = true;
    api('POST', '/api/rede/parear', qrTailscale ? { tailscale: true } : { ip: ipAtual || undefined })
      .then((r) => { if (vivo) setQr({ svg: r.svg, url: r.url }); })
      .catch((e) => toast(e.message, 5000));
    return () => { vivo = false; };
  }, [ativo, qrTailscale, ipAtual, gerar, toast]);

  const ligarAcesso = useCallback(async () => {
    const r = await api('POST', '/api/rede', { ativo: true });
    setRede(r.rede);
  }, []);

  async function alternar(ligar: boolean) {
    const r = await api('POST', '/api/rede', { ativo: ligar }).catch((e) => { toast(e.message, 5000); return null; });
    if (!r) return;
    setRede(r.rede);
    if (ligar && !r.escutando.length) toast('Não consegui abrir na rede. O firewall bloqueou? Veja o log do servidor.', 6000);
    if (!ligar) toast('Acesso pela rede desligado');
  }

  async function revogar(a: any) {
    try {
      await api('DELETE', `/api/rede/aparelhos/${a.id}`);
      toast(`${a.nome}: acesso revogado`);
    } catch (e: any) { toast(e.message, 5000); }
  }

  return (
    <Modal fechar={fechar} rotulo="Celular na rede local" titulo={<><span aria-hidden="true">📱</span> Celular na rede local</>}>
      <p className="sub">Converse e acompanhe tudo pelo celular, conectado no mesmo Wi-Fi que este computador.</p>
      <label className="check">
        <input type="checkbox" id="cel-ativo" checked={ativo} disabled={!rede} onChange={(e) => alternar(e.target.checked)} /> Permitir acesso pela rede local
      </label>
      {ativo ? (
        <div id="cel-corpo">
          <div className="cel-qr">
            <div id="cel-qr-img" aria-label="QR code para parear o celular" dangerouslySetInnerHTML={{ __html: qr?.svg ?? '' }} />
            <div className="cel-qr-txt">
              <b>Aponte a câmera do celular</b>
              <span className="sub">O código vale 5 minutos e só uma vez. Cada aparelho ganha uma chave própria.</span>
              <code id="cel-url" className="mono">{qr?.url ?? ''}</code>
              {ips.length >= 2 ? (
                <label id="cel-ip-l"><span>Rede</span>
                  <select id="cel-ip" value={ipAtual} onChange={(e) => setIp(e.target.value)}>
                    {ips.map((x) => <option key={x.ip} value={x.ip}>{`${x.ip} (${x.interface})`}</option>)}
                  </select>
                </label>
              ) : null}
              <Botao variante="pequeno" onClick={() => setGerar((n) => n + 1)}>Gerar outro código</Botao>
            </div>
          </div>
          <h4>Aparelhos com acesso</h4>
          <div id="cel-aparelhos">
            {rede.aparelhos?.length ? rede.aparelhos.map((a: any) => (
              <div className="cel-aparelho" key={a.id}>
                <span className="mono">📱</span>
                <span><b>{a.nome}</b><small className="sub">{` · pareado ${quando(a.criado)}${a.ultimoUso ? ` · visto ${quando(a.ultimoUso)}` : ''}`}</small></span>
                <Botao variante={['perigo', 'pequeno']} onClick={() => revogar(a)}>Revogar</Botao>
              </div>
            )) : <p className="sub">Nenhum aparelho ainda.</p>}
          </div>
        </div>
      ) : null}
      <Tailscale ts={ts} mudarTs={setTs} redeAtiva={ativo} ligarAcesso={ligarAcesso} qrTailscale={qrTailscale} mudarQr={setQrTailscale} />
      <ul className="cel-avisos sub">
        <li>Só funciona com o celular na mesma rede; conexões de fora são recusadas.</li>
        <li>Não ligue em Wi-Fi público: a conexão na rede local não é criptografada.</li>
        <li>Na primeira vez o Windows pode perguntar se libera o Node no firewall: permita em <b>redes privadas</b>.</li>
        <li>No celular as notificações do navegador não funcionam (exigem HTTPS); o título e o contador da tela continuam avisando.</li>
      </ul>
      <div className="botoes"><Botao variante="primario" onClick={fechar}>Fechar</Botao></div>
    </Modal>
  );
}
