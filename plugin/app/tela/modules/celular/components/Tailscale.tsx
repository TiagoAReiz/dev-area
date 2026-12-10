'use client';
import { useEffect, useRef, useState } from 'react';
import { Botao } from '../../../components/Botao';
import { api } from '../../../lib/api';
import { useAcoes } from '../../../lib/estado';

type Props = {
  ts: any;
  mudarTs(ts: any): void;
  redeAtiva: boolean;
  ligarAcesso(): Promise<void>;
  qrTailscale: boolean;
  mudarQr(ligado: boolean): void;
};

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Tailscale: de qualquer lugar, com HTTPS (o microfone funciona), sem expor nada na internet
export function Tailscale({ ts, mudarTs, redeAtiva, ligarAcesso, qrTailscale, mudarQr }: Props) {
  const { toast } = useAcoes();
  const [passo, setPasso] = useState<string | null>(null);
  const [login, setLogin] = useState<string | null>(null);
  const aberto = useRef(true);
  const ativa = useRef(redeAtiva);
  ativa.current = redeAtiva;
  useEffect(() => { aberto.current = true; return () => { aberto.current = false; }; }, []);

  // Ativar do zero: instala se faltar, abre o login no navegador e espera, depois liga o tailscale serve
  async function ativar() {
    const mudar = (t: string) => setPasso(t);
    const status = async () => { const t = (await api('GET', '/api/rede')).tailscale; mudarTs(t); return t; };
    try {
      let t = ts || {};
      if (!t.instalado) {
        mudar('Instalando o Tailscale… pode levar alguns minutos (se o Windows pedir permissão, aceite).');
        t = (await api('POST', '/api/rede/tailscale/instalar')).tailscale;
        mudarTs(t);
        for (let i = 0; i < 300 && !t.instalado && !t.erroInstalacao && aberto.current; i++) { await esperar(3000); t = await status(); }
        if (t.erroInstalacao) throw new Error(t.erroInstalacao);
        if (!t.instalado) return;
      }
      for (let i = 0; i < 10 && t.instalado && !t.logado && t.erro; i++) { await esperar(1500); t = await status(); } // serviço subindo
      if (!t.logado) {
        mudar('Abrindo o login do Tailscale no navegador…');
        const r = await api('POST', '/api/rede/tailscale/login');
        setLogin(r.url); t = r.tailscale; mudarTs(t);
        mudar('Entre na sua conta na aba que abriu e autorize este PC. Fico esperando…');
        for (let i = 0; i < 200 && !t.logado && aberto.current; i++) { await esperar(3000); t = await status(); }
        if (!t.logado) return;
      }
      if (!ativa.current) { // o repasse do Tailscale só é aceito com o acesso pelo celular ligado
        mudar('Ligando o acesso pelo celular…');
        await ligarAcesso();
      }
      mudar('Ligando o HTTPS…');
      mudarTs((await api('POST', '/api/rede/tailscale', { ligar: true })).tailscale);
      mudarQr(true);
      toast('HTTPS do Tailscale ligado');
    } catch (x: any) { toast(x.message, 8000); }
    finally { if (aberto.current) { setPasso(null); setLogin(null); } }
  }

  async function desligar() {
    try {
      mudarTs((await api('POST', '/api/rede/tailscale', { ligar: false })).tailscale);
      mudarQr(false);
    } catch (x: any) { toast(x.message, 7000); }
  }

  const t = ts || {};
  if (!t.servindo) {
    const txt = passo || (!t.instalado ? (t.erroInstalacao ? `Não deu para instalar: ${t.erroInstalacao}` : 'O Tailscale não está instalado neste PC. O botão instala, abre o login e liga o HTTPS.')
      : !t.logado ? 'O Tailscale está instalado mas não conectado. O botão abre o login no navegador e depois liga o HTTPS.'
        : `Conectado como ${t.dns}. Ligue o HTTPS para usar a tela de qualquer lugar (inclusive o microfone).`);
    return (
      <div id="cel-ts" className="cel-ts">
        <b>🌐 De qualquer lugar (Tailscale)</b>
        <p className="sub">{txt}</p>
        {login ? <p className="sub">Não abriu? <a href={login} target="_blank" rel="noopener noreferrer">entrar no Tailscale</a></p> : null}
        <p className="sub">Instale o Tailscale também no celular e entre com a mesma conta. Nada fica exposto na internet: só os seus aparelhos enxergam a tela.</p>
        <Botao variante={['primario', 'pequeno']} disabled={!!passo} onClick={ativar}>{passo ? 'Ativando…' : 'Ativar HTTPS do Tailscale'}</Botao>
      </div>
    );
  }
  return (
    <div id="cel-ts" className="cel-ts">
      <b>🌐 De qualquer lugar (Tailscale)</b>
      <p className="sub">Ligado: <code className="mono">{t.url}</code></p>
      <p className="sub">Jarvis no iPhone (Toque Atrás/Siri): <code className="mono">{`${t.url}/jarvis`}</code> · <a href="/jarvis/ajuda" target="_blank" rel="noopener">passo a passo</a></p>
      <div className="cel-ts-acoes">
        <Botao variante={qrTailscale ? ['primario', 'pequeno'] : 'pequeno'} onClick={() => mudarQr(true)}>QR pelo Tailscale</Botao>
        <Botao variante={!qrTailscale ? ['primario', 'pequeno'] : 'pequeno'} onClick={() => mudarQr(false)}>QR da rede local</Botao>
        <Botao variante={['perigo', 'pequeno']} onClick={desligar}>Desligar HTTPS</Botao>
      </div>
    </div>
  );
}
