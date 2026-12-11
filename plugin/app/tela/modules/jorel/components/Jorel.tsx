'use client';
// Visão da conversa com o Jorel (parceiro de código/mentor): a mesma presença por voz da Taylor, só que verde, com o painel dos
// trechos de código ao lado (gaveta em tela estreita), os modos de trabalho e o atalho de volta para a Taylor. O contexto dele é
// separado do da Taylor; a passagem de bastão (lib/bastao.ts) leva um resumo na ida e um relatório na volta.
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compositor, type ControleCompositor } from '../../../components/compositor/Compositor';
import { SeletorProjeto } from '../../../components/SeletorProjeto';
import { api } from '../../../lib/api';
import { useBastao } from '../../../lib/bastao';
import { escolherPrincipal } from '../../../lib/celular';
import { useAcoes, useEstado } from '../../../lib/estado';
import { nomePasta } from '../../../lib/formatacao';
import { md } from '../../../lib/markdown';
import { trechosDosEventos } from '../../../lib/trechos';
import { estadoVozAtual, type EstadoVozPublico } from '../../../lib/voz';
import { audioJaLiberado, CamadaFalar, ligarMicrofone, resumoLegenda, useEstreito, useTelaAcordada } from '../../taylor/components/Celular';
import { PainelPendentes, usePendencias } from '../../taylor/components/Paineis';
import { Presenca, type EstadoPresenca } from '../../taylor/components/Presenca';
import { PainelTrechos } from './PainelTrechos';

export const MODOS: [string, string, string][] = [
  ['normal', 'Normal', 'Conversa de parceiro'],
  ['revisar', 'Revisar', 'Você escreve, ele critica'],
  ['socratico', 'Socrático', 'Só aponta o erro, sem corrigir'],
  ['explicar', 'Explicar', 'Ele narra as decisões'],
  ['todo', 'TODO(human)', 'Ele deixa trechos para você escrever'],
];

function useVoz() {
  const [voz, setVoz] = useState<EstadoVozPublico | null>(null);
  useEffect(() => {
    setVoz(estadoVozAtual());
    const aoMudar = (e: Event) => setVoz({ ...(e as CustomEvent<EstadoVozPublico>).detail });
    window.addEventListener('devarea:voz', aoMudar);
    return () => window.removeEventListener('devarea:voz', aoMudar);
  }, []);
  return voz?.vivo ? voz : null;
}
function useTranscricao() {
  const [texto, setTexto] = useState('');
  useEffect(() => {
    const el = document.getElementById('entrada') as HTMLTextAreaElement | null;
    if (!el) return;
    const ler = () => setTexto(el.value);
    el.addEventListener('input', ler);
    return () => el.removeEventListener('input', ler);
  }, []);
  return texto;
}
function useLargura(consulta: string) {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(consulta);
    const ler = () => setOk(mq.matches);
    ler();
    mq.addEventListener('change', ler);
    return () => mq.removeEventListener('change', ler);
  }, [consulta]);
  return ok;
}
const partirResposta = (texto: string) => {
  const m = texto.match(/^([\s\S]*?)\n-{3,}\s*\n([\s\S]*)$/);
  return m ? { falado: m[1].trim(), tela: m[2].trim() } : { falado: texto.trim(), tela: '' };
};

// Preferência: mostrar o painel de trechos aqui na tela (padrão: não; os trechos vão para a extensão do VS Code, vscode-jorel/).
const CHAVE_PAINEL = 'devarea-jorel-painel-na-tela';
function usePainelNaTela(): [boolean, (v: boolean) => void] {
  const [ligado, setLigado] = useState(false);
  useEffect(() => { try { setLigado(localStorage.getItem(CHAVE_PAINEL) === '1'); } catch { /* sem storage */ } }, []);
  const mudar = useCallback((v: boolean) => { setLigado(v); try { localStorage.setItem(CHAVE_PAINEL, v ? '1' : '0'); } catch { /* sem storage */ } }, []);
  return [ligado, mudar];
}

export function Jorel({ id }: { id: string }) {
  const estado = useEstado();
  const local = estado.local;
  const { carregarSessao, toast } = useAcoes();
  const router = useRouter();
  const params = useSearchParams();
  const pedidoOuvir = params.get('ouvir') === '1';
  const { paraJorel, paraTaylor } = useBastao();
  const sessao = estado.sessoes[id];
  const eventos = estado.eventos[id];
  const delta = estado.delta[id] || '';
  const voz = useVoz();
  const transcricao = useTranscricao();
  const celular = useEstreito();
  const [painelNaTela, setPainelNaTela] = usePainelNaTela();
  const estreito = useLargura('(max-width: 1100px)') || celular; // gaveta no lugar do painel lateral
  const comPainel = painelNaTela;
  const controle = useRef<ControleCompositor | null>(null);
  const [gaveta, setGaveta] = useState(false);
  const [escrever, setEscrever] = useState(false);
  const [trocando, setTrocando] = useState(false);
  const [camada, setCamada] = useState(false);
  useTelaAcordada(!!voz?.conversa);

  useEffect(() => { carregarSessao(id).catch((e) => toast(e.message)); }, [id, carregarSessao, toast]);
  useEffect(() => {
    document.body.classList.add('modo-taylor');
    return () => document.body.classList.remove('modo-taylor');
  }, []);

  // voz: a passagem de bastão abre aqui com ?ouvir=1 e o microfone já ligado (mesmo caminho do deep link /taylor)
  const tentarOuvir = useCallback(async () => {
    const v = controle.current?.voz();
    if (!v || !v.temReconhecimento) { setCamada(true); return; }
    if (!(await ligarMicrofone(v))) { setCamada(true); return; }
    v.taylor('despertar');
    if (!audioJaLiberado()) {
      const liberar = () => { controle.current?.voz()?.liberarAudio(); };
      document.addEventListener('pointerdown', liberar, { once: true, capture: true });
    }
  }, []);
  const ouvirFeito = useRef(false);
  useEffect(() => {
    if (!pedidoOuvir || ouvirFeito.current) return;
    ouvirFeito.current = true;
    router.replace(`/conversa/${id}`);
    tentarOuvir();
  }, [pedidoOuvir, id, router, tentarOuvir]);
  useEffect(() => {
    const aoToque = () => setCamada(true);
    window.addEventListener('devarea:toque', aoToque);
    return () => window.removeEventListener('devarea:toque', aoToque);
  }, []);
  const aoTocarCamada = useCallback(() => {
    const v = controle.current?.voz();
    setCamada(false);
    if (!v) return;
    v.liberarAudio();
    if (v.temReconhecimento) v.taylor('despertar');
  }, []);

  const trechos = useMemo(() => trechosDosEventos(eventos), [eventos]);
  const vistos = useRef(0);
  const [lidos, setLidos] = useState(0);
  useEffect(() => { if (gaveta || !estreito) { vistos.current = trechos.length; setLidos(trechos.length); } }, [gaveta, estreito, trechos.length]);
  const novos = estreito ? Math.max(0, trechos.length - lidos) : 0;
  const nPendencias = usePendencias([id]).total;

  const { ultimaFala, ultimaResposta } = useMemo(() => {
    let fala: any = null; let resp: any = null;
    const evs = eventos || [];
    for (let i = evs.length - 1; i >= 0 && (!fala || !resp); i--) {
      const ev = evs[i];
      if (!resp && ev.k === 'texto') resp = ev;
      if (!fala && ev.k === 'user' && !ev.origem) { fala = ev; if (!resp) break; }
    }
    return { ultimaFala: fala, ultimaResposta: resp };
  }, [eventos]);

  const status = sessao?.status;
  const ocupada = status === 'trabalhando' || status === 'esperando';
  const estadoPresenca: EstadoPresenca = !estado.conectado && estado.carregado ? 'offline'
    : voz?.falando ? 'falando' : voz?.ouvindo ? 'ouvindo'
    : status === 'esperando' || nPendencias > 0 ? 'esperando'
    : status === 'trabalhando' || delta ? 'pensando' : 'ocioso';

  const aoClicarPresenca = useCallback(() => {
    controle.current?.voz()?.liberarAudio();
    if (voz?.falando) { document.getElementById('btn-ler')?.click(); return; }
    document.getElementById('btn-conversa-voz')?.click();
  }, [voz?.falando]);
  const dica = voz?.falando ? 'Clique para ele parar de falar' : voz?.conversa ? 'Clique para sair da conversa por voz' : 'Clique para conversar por voz';
  const aoEnviar = useCallback(async (texto: string, anexos: string[], comVoz: boolean) => {
    await api('POST', `/api/sessoes/${id}/mensagens`, { texto, anexos, voz: comVoz || undefined });
  }, [id]);
  const parar = useCallback(() => { api('POST', `/api/sessoes/${id}/parar`).catch((x) => toast(x.message)); }, [id, toast]);

  const origem = sessao?.bastaoDe && estado.sessoes[sessao.bastaoDe] ? sessao.bastaoDe : escolherPrincipal(estado.sessoes);
  const voltar = () => paraTaylor(id, { ouvir: !!voz?.conversa }).catch((e) => toast(e.message, 5000));
  const trocarProjeto = (pasta: string) => {
    setTrocando(false);
    if (!origem || pasta === sessao?.pasta) return;
    paraJorel(origem, { pasta, ouvir: !!voz?.conversa }).catch((e) => toast(e.message, 5000));
  };
  const modo = (m: string) => api('POST', '/api/jorel', { acao: 'modo', de: id, modo: m }).catch((e) => toast(e.message));

  const respostaTexto = delta || ultimaResposta?.texto || '';
  const { falado, tela } = partirResposta(respostaTexto);
  const mostrarTranscricao = !!voz?.ouvindo && !!transcricao.trim();
  const chaveResp = ultimaResposta ? `${ultimaResposta.t || ''}:${String(ultimaResposta.texto || '').length}` : '';
  const modoAtual = sessao?.jorelModo || 'normal';

  return (
    <section id="taylor" data-quem="jorel" data-estado={estadoPresenca}
      className={`tl jorel${comPainel ? '' : ' sem-painel'}${celular ? ' celular' : ''}${estreito ? ' estreito' : ''}${escrever ? ' com-texto' : ''}`}>
      <header className="tl-topo">
        <button type="button" className="tl-icone btn-lateral tl-menu" title="Conversas" aria-label="Abrir conversas">☰</button>
        <div className="tl-marca">
          <span className="quem quem-jorel" aria-label="Você está falando com o Jorel"><i aria-hidden="true">🤠</i>Jorel</span>
          <span title={sessao?.pasta}>{sessao?.pasta ? nomePasta(sessao.pasta) : ''}</span>
        </div>
        <div className="tl-situacao" aria-hidden={estreito || undefined}>
          {estreito ? null : (
            <>
              <span className={ocupada ? 'vivo' : ''}>{ocupada ? 'trabalhando' : 'parceiro de código'}</span>
              <span className={estado.conectado ? 'on' : 'off'}>{estado.conectado ? 'conectado' : 'sem conexão'}</span>
            </>
          )}
        </div>
        <div className="tl-topo-acoes">
          {local ? <a className="tl-botao" href="vscode://dev-area.jorel/painel" title="Abre o painel de trechos do Jorel no VS Code (extensão vscode-jorel)">🧩 Abrir no VS Code</a> : null}
          <button type="button" className={`tl-botao${comPainel ? ' ativo' : ''}`} aria-pressed={comPainel} onClick={() => setPainelNaTela(!comPainel)} title="Mostra os trechos do Jorel aqui na tela também (por padrão eles ficam só no VS Code)">Painel na tela</button>
          {ocupada ? <button type="button" className="tl-botao perigo" onClick={parar} title="Parar o Jorel">■ Parar</button> : null}
          <button type="button" className={`tl-botao${trocando ? ' ativo' : ''}`} onClick={() => setTrocando((t) => !t)} title="Trocar o projeto (começa um Jorel novo na outra pasta; o caderno continua)">Projeto</button>
          <button type="button" className="tl-botao quem-taylor-botao" onClick={voltar} title="Passa o bastão de volta: o Jorel manda um relatório para a Taylor">↩ Voltar pra Taylor</button>
        </div>
      </header>
      {trocando ? (
        <div className="jl-trocar" role="dialog" aria-label="Trocar o projeto do Jorel">
          <SeletorProjeto valor={sessao?.pasta || ''} aoEscolher={(p) => trocarProjeto(p.pasta)} />
        </div>
      ) : null}

      <div className="tl-palco">
        {estreito ? null : (
          <aside className="tl-coluna tl-esq">
            <section className="tl-painel" aria-label="Modo de trabalho">
              <header><span className="tl-painel-t">Modo</span></header>
              <div className="tl-painel-corpo jl-modos" role="group" aria-label="Modo do Jorel">
                {MODOS.map(([k, rot, dicaModo]) => (
                  <button key={k} type="button" className={`jl-modo${modoAtual === k ? ' sel' : ''}`} aria-pressed={modoAtual === k} title={dicaModo} onClick={() => modo(k)}>{rot}</button>
                ))}
              </div>
            </section>
            <PainelPendentes sids={[id]} />
          </aside>
        )}

        <div className="tl-centro">
          <Presenca quem="jorel" estado={estadoPresenca} aoClicar={aoClicarPresenca} dica={dica} />
          <div className="tl-falas" aria-live="polite">
            {mostrarTranscricao ? <p className="tl-transcricao">{estreito ? '' : <span className="tl-rot">Você</span>}{transcricao}</p>
              : !estreito && ultimaFala?.texto ? <p className="tl-voce"><span className="tl-rot">Você</span>{String(ultimaFala.texto).slice(0, 280)}</p> : null}
            {falado && !(celular && mostrarTranscricao) ? (
              celular ? <p key={chaveResp} className="tl-legenda">{resumoLegenda(falado)}</p> : (
                <div className={`tl-resposta${delta ? ' ao-vivo' : ''}`}>
                  <div className="tl-resposta-fala md" dangerouslySetInnerHTML={{ __html: md(falado) }} />
                  {tela ? (
                    <details className="tl-resposta-tela"><summary>Detalhes na tela</summary><div className="md" dangerouslySetInnerHTML={{ __html: md(tela) }} /></details>
                  ) : null}
                </div>
              )
            ) : !eventos ? <p className="tl-dica">Conectando…</p>
              : estadoPresenca === 'pensando' ? <p className="tl-dica">Matutando aqui…</p>
              : <p className="tl-dica">{voz?.conversa ? 'Pode falar.' : 'Clique no Jorel para falar, ou escreva abaixo.'}</p>}
          </div>
          {estreito ? (
            <div className="jl-modos jl-modos-linha" role="group" aria-label="Modo do Jorel">
              {MODOS.map(([k, rot]) => <button key={k} type="button" className={`jl-modo${modoAtual === k ? ' sel' : ''}`} aria-pressed={modoAtual === k} onClick={() => modo(k)}>{rot}</button>)}
            </div>
          ) : null}
        </div>

        {estreito || !comPainel ? null : (
          <aside className="tl-coluna tl-dir jl-dir"><PainelTrechos sessaoId={id} /></aside>
        )}
      </div>

      {estreito && (comPainel || nPendencias || celular) ? (
        <div className="jl-barra">
          {comPainel ? (
            <button type="button" className={`tl-botao${gaveta ? ' ativo' : ''}`} onClick={() => setGaveta((g) => !g)} aria-expanded={gaveta}>
              {`📎 Trechos${trechos.length ? ` (${trechos.length})` : ''}`}{novos ? <i className="jl-novo" aria-label={`${novos} novos`} /> : null}
            </button>
          ) : null}
          {nPendencias ? <button type="button" className="tl-botao chama" onClick={() => setGaveta(true)}>{`! Pendências (${nPendencias})`}</button> : null}
          {celular ? <button type="button" className="tl-botao" onClick={() => { setEscrever((e) => !e); setTimeout(() => document.getElementById('entrada')?.focus(), 0); }}>✎ Escrever</button> : null}
        </div>
      ) : null}
      {estreito && gaveta && (comPainel || nPendencias) ? (
        <aside className="jl-gaveta" aria-label="Trechos e pendências do Jorel">
          <header><b>Trechos</b><button type="button" className="tl-icone" onClick={() => setGaveta(false)} aria-label="Fechar">✕</button></header>
          <div className="jl-gaveta-corpo">
            {nPendencias ? <PainelPendentes sids={[id]} /> : null}
            {comPainel ? <PainelTrechos sessaoId={id} compacto /> : null}
          </div>
        </aside>
      ) : null}

      <div className="tl-entrada">
        <div className="tl-entrada-linha">
          <Compositor sessaoId={id} aoEnviar={aoEnviar} controle={controle} />
          {celular ? <button type="button" className="tl-icone tl-fechar-texto" onClick={() => setEscrever(false)} aria-label="Esconder o campo de texto">✕</button> : null}
        </div>
      </div>
      {camada ? <CamadaFalar aoTocar={aoTocarCamada} semVoz={controle.current?.voz()?.temReconhecimento === false} /> : null}
    </section>
  );
}
