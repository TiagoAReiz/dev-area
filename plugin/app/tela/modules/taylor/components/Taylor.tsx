'use client';
// Tema Taylor: visão imersiva da conversa principal (a Taylor). No centro a presença que reage à voz, a transcrição ao vivo
// e a última resposta; em volta, painéis discretos com agentes filhos, vigias, pendências e relatórios. O histórico fica recolhido
// numa gaveta e o texto é secundário (o mesmo Compositor, que também carrega a voz de lib/voz.ts).
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlternarTema } from '../../../components/AlternarTema';
import { Compositor, type ControleCompositor } from '../../../components/compositor/Compositor';
import { api } from '../../../lib/api';
import { useAcoes, useEstado } from '../../../lib/estado';
import { md } from '../../../lib/markdown';
import { estadoVozAtual, type EstadoVozPublico } from '../../../lib/voz';
import { LinhaDoTempo } from '../../conversa/components/LinhaDoTempo';
import { PainelAgente } from '../../conversa/components/PainelAgente';
import { ATIVOS, PainelAgentes, PainelPendentes, PainelRelatorios, PainelVigias, usePendencias } from './Paineis';
import { Presenca, type EstadoPresenca } from './Presenca';
import { MarcaTaylor } from './Marca';
import { CHAVE_VER_TUDO } from '../../../lib/celular';
import {
  audioJaLiberado, BotaoCamera, BotaoMenuCelular, CamadaFalar, EntradaCamera, FolhaMenu, ligarMicrofone, reduzirImagem, resumoLegenda,
  useEstreito, useTelaAcordada, type AbaMenu,
} from './Celular';
import { flushSync } from 'react-dom';
import { PainelNotificacoes } from './Notificacoes';
import { useVisibilidadePush } from '../../../lib/notificacoes';
import { PainelTrilha } from '../../trilha/components/PainelTrilha';
import { CartaoJorel } from '../../jorel/components/CartaoJorel';
import { useBastao } from '../../../lib/bastao';

export { escolherPrincipal } from '../../../lib/celular';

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

// o que a voz está escrevendo no compositor enquanto ouve (lib/voz.ts dispara 'input' sem borbulhar)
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

function useRelogio() {
  const [agora, setAgora] = useState<Date | null>(null);
  useEffect(() => {
    setAgora(new Date());
    const t = setInterval(() => setAgora(new Date()), 15000);
    return () => clearInterval(t);
  }, []);
  return agora ? agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
}

// resposta de voz: antes do "---" é o que ela fala; depois, o que só aparece na tela
function partirResposta(texto: string) {
  const m = texto.match(/^([\s\S]*?)\n-{3,}\s*\n([\s\S]*)$/);
  return m ? { falado: m[1].trim(), tela: m[2].trim() } : { falado: texto.trim(), tela: '' };
}

export function Taylor({ id }: { id: string }) {
  const estado = useEstado();
  const { carregarSessao, toast, temaDaAba } = useAcoes();
  const router = useRouter();
  const params = useSearchParams();
  const pedidoAgente = params.get('agente');
  const pedidoOuvir = params.get('ouvir') === '1';
  const { paraJorel, jorel } = useBastao();
  const sessao = estado.sessoes[id];
  const eventos = estado.eventos[id];
  const delta = estado.delta[id] || '';
  const voz = useVoz();
  const transcricao = useTranscricao();
  const relogio = useRelogio();
  const [historico, setHistorico] = useState(false);
  const [detalhe, setDetalhe] = useState(false);
  const controle = useRef<ControleCompositor | null>(null);
  const [nAnexos, setNAnexos] = useState(0);
  const [camada, setCamada] = useState(false);
  useTelaAcordada(!!voz?.conversa);
  useVisibilidadePush();
  // celular: tela limpa (presença + menu ⋯); o resto abre pela folha do menu
  const estreito = useEstreito();
  const [menu, setMenu] = useState(false);
  const [abaMenu, setAbaMenu] = useState<AbaMenu | null>(null);
  const [escrever, setEscrever] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const fecharMenu = useCallback(() => { setMenu(false); setAbaMenu(null); }, []);

  // deep link /taylor (?ouvir=1): começa a ouvir já. Com o microfone já permitido para o site, liga sem toque;
  // o som (iOS) fica para o primeiro toque em qualquer lugar. Só se o microfone falhar aparece "toque para falar".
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
  // "escuta"/"Taylor" no iOS sem o áudio liberado: mostra o "toque para falar"
  useEffect(() => {
    const aoToque = () => setCamada(true);
    window.addEventListener('devarea:toque', aoToque);
    return () => window.removeEventListener('devarea:toque', aoToque);
  }, []);
  // de volta à aba com a conversa por voz ligada: o iOS derrubou o microfone ao esconder, religa
  useEffect(() => {
    const aoVoltar = () => {
      if (document.visibilityState !== 'visible') return;
      const v = controle.current?.voz();
      if (!v?.emConversa() || v.estado.ouvindo || v.estado.falando || v.estado.travada) return;
      tentarOuvir();
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, [tentarOuvir]);
  const aoTocarCamada = useCallback(() => {
    const v = controle.current?.voz();
    setCamada(false);
    if (!v) return;
    v.liberarAudio();
    if (v.temReconhecimento) v.taylor('despertar');
  }, []);
  // "ver tudo": a tela normal (tema clássico) nesta aba; o celular para de cair na Taylor até fechar a aba
  const verTudo = useCallback(() => {
    try { sessionStorage.setItem(CHAVE_VER_TUDO, '1'); } catch { /* sem storage */ }
    temaDaAba('classico');
    router.push('/');
  }, [router, temaDaAba]);
  const aoFotografar = useCallback(async (arquivos: File[]) => {
    controle.current?.adicionar(await Promise.all(arquivos.map((f) => reduzirImagem(f))));
  }, []);

  useEffect(() => { carregarSessao(id).catch((e) => toast(e.message)); }, [id, carregarSessao, toast]);

  // sem lateral fixa: ela vira gaveta (☰) enquanto a Taylor está na tela
  useEffect(() => {
    document.body.classList.add('modo-taylor');
    return () => document.body.classList.remove('modo-taylor');
  }, []);

  const filhos = useMemo(() => Object.values<any>(estado.sessoes).filter((s) => s.pai === id)
    .sort((a, b) => (ATIVOS.includes(b.status) ? 1 : 0) - (ATIVOS.includes(a.status) ? 1 : 0) || b.atualizada - a.atualizada),
  [estado.sessoes, id]);
  const agenteAberto = pedidoAgente && estado.sessoes[pedidoAgente]?.pai === id ? pedidoAgente : null;

  // carrega os eventos dos agentes ativos (progresso e último passo) e de quem tem pendência (cartões de permissão)
  const carregados = useRef(new Set<string>());
  useEffect(() => {
    for (const s of filhos) {
      const precisa = ATIVOS.includes(s.status) || (s.pendentes || 0) > 0;
      if (!precisa || carregados.current.has(s.id) || estado.eventos[s.id]) continue;
      carregados.current.add(s.id);
      carregarSessao(s.id).catch(() => carregados.current.delete(s.id));
    }
  }, [filhos, estado.eventos, carregarSessao]);

  // última fala do usuário e última resposta da Taylor (relatórios de agentes chegam como 'user' com origem 'agente')
  const { ultimaFala, ultimaResposta } = useMemo(() => {
    let fala: any = null;
    let resp: any = null;
    const evs = eventos || [];
    for (let i = evs.length - 1; i >= 0 && (!fala || !resp); i--) {
      const ev = evs[i];
      if (!resp && ev.k === 'texto') resp = ev;
      // resposta mais velha que a última fala é do turno anterior: não mostra enquanto ela pensa na nova
      if (!fala && ev.k === 'user' && ev.origem !== 'agente') { fala = ev; if (!resp) break; }
    }
    return { ultimaFala: fala, ultimaResposta: resp };
  }, [eventos]);

  const sids = useMemo(() => [id, ...filhos.map((s) => s.id)], [id, filhos]);
  const nPendencias = usePendencias(sids).total;
  const status = sessao?.status;
  const ocupada = status === 'trabalhando' || status === 'esperando';
  const estadoPresenca: EstadoPresenca = !estado.conectado && estado.carregado ? 'offline'
    : voz?.falando ? 'falando'
    : voz?.ouvindo ? 'ouvindo'
    : status === 'esperando' || (estreito && nPendencias > 0) ? 'esperando'
    : status === 'trabalhando' || delta ? 'pensando'
    : 'ocioso';

  // a presença é o botão da voz: falando, cala; senão liga/desliga a conversa por voz (o clique libera o áudio no navegador)
  const aoClicarPresenca = useCallback(() => {
    controle.current?.voz()?.liberarAudio();
    if (voz?.falando) { document.getElementById('btn-ler')?.click(); return; }
    document.getElementById('btn-conversa-voz')?.click();
  }, [voz?.falando]);
  const dica = voz?.falando ? 'Clique para ela parar de falar' : voz?.conversa ? 'Clique para sair da conversa por voz' : 'Clique para conversar por voz';

  const parar = useCallback(() => { api('POST', `/api/sessoes/${id}/parar`).catch((x) => toast(x.message)); }, [id, toast]);
  const aoEnviar = useCallback(async (texto: string, anexos: string[], comVoz: boolean) => {
    await api('POST', `/api/sessoes/${id}/mensagens`, { texto, anexos, voz: comVoz || undefined });
  }, [id]);
  const abrirAgente = useCallback((ag: string) => router.push(`/conversa/${id}?agente=${ag}`), [id, router]);
  const chamarJorel = useCallback(() => { paraJorel(id, { ouvir: !!voz?.conversa }).catch((e) => toast(e.message, 5000)); }, [id, paraJorel, voz?.conversa, toast]);

  const respostaTexto = delta || ultimaResposta?.texto || '';
  const { falado, tela } = partirResposta(respostaTexto);
  const mostrarTranscricao = !!voz?.ouvindo && !!transcricao.trim();
  const nAtivos = filhos.filter((s) => ATIVOS.includes(s.status)).length;

  // legenda do celular: a resposta nova aparece curta enquanto ela fala e some sozinha uns segundos depois
  const chaveResp = ultimaResposta ? `${ultimaResposta.t || ''}:${String(ultimaResposta.texto || '').length}` : '';
  const respInicial = useRef<string | null>(null);
  const [legendaViva, setLegendaViva] = useState(false);
  useEffect(() => {
    if (!eventos) return;
    if (respInicial.current === null) { respInicial.current = chaveResp; return; } // a da carga inicial não aparece
    if (!chaveResp || chaveResp === respInicial.current) return;
    setLegendaViva(true);
    const t = setTimeout(() => setLegendaViva(false), 9000);
    return () => clearTimeout(t);
  }, [eventos, chaveResp]);
  const legenda = estreito && !delta && (legendaViva || voz?.falando) ? resumoLegenda(falado) : '';

  const abrirEscrever = useCallback(() => {
    // flushSync: o foco precisa acontecer ainda dentro do toque, senão o iOS não abre o teclado
    flushSync(() => { setEscrever(true); setMenu(false); setAbaMenu(null); });
    document.getElementById('entrada')?.focus();
  }, []);
  const itensMenu = [
    ...(ocupada ? [{ chave: 'parar', icone: '■', rotulo: 'Parar a Taylor', perigo: true, acao: () => { parar(); fecharMenu(); } }] : []),
    ...(nPendencias ? [{ chave: 'pendencias', icone: '!', rotulo: 'Pendências', conta: nPendencias, chama: true, acao: () => setAbaMenu('pendencias' as const) }] : []),
    { chave: 'jorel', icone: '🤠', rotulo: jorel ? 'Passar pro Jorel' : 'Chamar o Jorel', acao: () => { fecharMenu(); chamarJorel(); } },
    { chave: 'camera', icone: '◉', rotulo: 'Câmera', acao: () => { camera.current?.click(); fecharMenu(); } },
    { chave: 'escrever', icone: '✎', rotulo: 'Escrever', acao: abrirEscrever },
    { chave: 'historico', icone: '☰', rotulo: 'Histórico', acao: () => { setHistorico(true); fecharMenu(); } },
    { chave: 'agentes', icone: '◇', rotulo: 'Agentes', conta: nAtivos, acao: () => setAbaMenu('agentes' as const) },
    { chave: 'vigias', icone: '◎', rotulo: 'Vigias', acao: () => setAbaMenu('vigias' as const) },
    ...(!nPendencias ? [{ chave: 'pendencias', icone: '!', rotulo: 'Pendências', acao: () => setAbaMenu('pendencias' as const) }] : []),
    { chave: 'notificacoes', icone: '◔', rotulo: 'Notificações', acao: () => setAbaMenu('notificacoes' as const) },
    { chave: 'trilha', icone: '≋', rotulo: 'Trilha de auditoria', acao: () => { fecharMenu(); router.push('/trilha'); } },
    { chave: 'uso', icone: '◔', rotulo: 'Gasto de tokens', acao: () => { fecharMenu(); router.push('/uso'); } },
    { chave: 'mcp', icone: '⌘', rotulo: 'MCPs', acao: () => { fecharMenu(); router.push('/mcp'); } },
    { chave: 'ver-tudo', icone: '▦', rotulo: 'Ver tudo', acao: () => { fecharMenu(); verTudo(); } },
    { chave: 'ajuda', icone: '?', rotulo: 'Ajuda', acao: () => { fecharMenu(); router.push('/taylor/ajuda'); } },
    ...(voz?.conversa ? [{ chave: 'voz', icone: '⏻', rotulo: 'Desligar voz', acao: () => { document.getElementById('btn-conversa-voz')?.click(); fecharMenu(); } }] : []),
  ];

  return (
    <section id="taylor" className={`tl${historico ? ' com-historico' : ''}${estreito ? ' celular' : ''}${escrever ? ' com-texto' : ''}${nAnexos ? ' com-anexo' : ''}`}
      data-estado={estadoPresenca}>
      {estreito ? <span className="quem quem-taylor quem-flutuante" aria-label="Você está falando com a Taylor"><i aria-hidden="true" />Taylor</span> : null}
      {estreito ? <BotaoMenuCelular aberto={menu} alerta={nPendencias > 0} aoClicar={() => (menu ? fecharMenu() : setMenu(true))} /> : (
      <header className="tl-topo">
        <button type="button" className="tl-icone btn-lateral tl-menu" title="Conversas" aria-label="Abrir conversas">☰</button>
        <div className="tl-marca">
          <MarcaTaylor />
          <span>{sessao?.titulo && sessao.titulo !== 'Taylor' ? sessao.titulo : 'orquestradora'}</span>
        </div>
        <div className="tl-situacao" aria-hidden="true">
          <span className={nAtivos ? 'vivo' : ''}>{nAtivos ? `${nAtivos} ${nAtivos === 1 ? 'agente' : 'agentes'}` : 'sem agentes'}</span>
          {sessao?.contexto?.pct != null ? <span>{`contexto ${Math.round(sessao.contexto.pct)}%`}</span> : null}
          <span className={estado.conectado ? 'on' : 'off'}>{estado.conectado ? 'conectada' : 'sem conexão'}</span>
          <span>{relogio}</span>
        </div>
        <div className="tl-topo-acoes">
          {ocupada ? <button type="button" className="tl-botao perigo" onClick={parar} title="Parar a Taylor">■ Parar</button> : null}
          <button type="button" className="tl-botao quem-jorel-botao" onClick={chamarJorel} title="Passa o bastão para o Jorel, o parceiro de código (ou diga “passa pro Jorel”)">🤠 Chamar Jorel</button>
          <button type="button" className={`tl-botao${historico ? ' ativo' : ''}`} aria-expanded={historico} onClick={() => setHistorico((h) => !h)}
            title="Histórico da conversa">Histórico</button>
          <Link href="/?nova=1" className="tl-botao" title="Nova conversa">+ Nova</Link>
          <button type="button" className="tl-botao" onClick={verTudo} title="Ver a tela normal, com todas as conversas (só nesta aba)">Ver tudo</button>
          <AlternarTema />
        </div>
      </header>
      )}

      <div className="tl-palco">
        {estreito ? null : (
          <aside className="tl-coluna tl-esq">
            <PainelAgentes filhos={filhos} aoAbrir={abrirAgente} />
            <PainelVigias />
            <CartaoJorel de={id} />
            <PainelTrilha />
          </aside>
        )}

        <div className="tl-centro">
          <Presenca estado={estadoPresenca} aoClicar={aoClicarPresenca} dica={dica} />
          {estreito ? (
            <div className="tl-falas" aria-live="polite">
              {mostrarTranscricao ? <p className="tl-transcricao">{transcricao}</p>
                : legenda ? <p key={chaveResp} className="tl-legenda">{legenda}</p>
                : !voz?.conversa && eventos ? <p className="tl-dica">Toque na Taylor para falar.</p> : null}
            </div>
          ) : (
          <div className="tl-falas" aria-live="polite">
            {mostrarTranscricao ? (
              <p className="tl-transcricao"><span className="tl-rot">Você</span>{transcricao}</p>
            ) : ultimaFala?.texto ? (
              <p className="tl-voce"><span className="tl-rot">Você</span>{String(ultimaFala.texto).slice(0, 280)}</p>
            ) : null}
            {falado ? (
              <div className={`tl-resposta${delta ? ' ao-vivo' : ''}`}>
                <div className="tl-resposta-fala md" dangerouslySetInnerHTML={{ __html: md(falado) }} />
                {tela ? (
                  <details className="tl-resposta-tela" open={detalhe} onToggle={(e) => setDetalhe((e.target as HTMLDetailsElement).open)}>
                    <summary>Detalhes na tela</summary>
                    <div className="md" dangerouslySetInnerHTML={{ __html: md(tela) }} />
                  </details>
                ) : null}
              </div>
            ) : !eventos ? <p className="tl-dica">Conectando…</p>
              : estadoPresenca === 'pensando' ? <p className="tl-dica">Trabalhando nisso…</p>
              : <p className="tl-dica">{voz?.conversa ? 'Pode falar.' : 'Clique na Taylor para falar, ou escreva abaixo.'}</p>}
          </div>
          )}
        </div>

        {estreito ? null : (
          <aside className="tl-coluna tl-dir">
            <PainelPendentes sids={sids} />
            <PainelRelatorios filhos={filhos} aoAbrir={abrirAgente} />
          </aside>
        )}
      </div>

      <div className="tl-entrada">
        {nAnexos ? (
          <div className="tl-anexo-pendente" role="status">
            <span>{`📎 ${nAnexos === 1 ? '1 anexo vai' : `${nAnexos} anexos vão`} junto com a próxima fala`}</span>
            <button type="button" className="tl-botao" onClick={() => controle.current?.enviar()}>Enviar agora</button>
            <button type="button" className="tl-icone" aria-label="Descartar anexos" onClick={() => controle.current?.limparAnexos()}>✕</button>
          </div>
        ) : null}
        <div className="tl-entrada-linha">
          {estreito ? null : <BotaoCamera aoEscolher={aoFotografar} />}
          <Compositor sessaoId={id} aoEnviar={aoEnviar} controle={controle} aoMudarAnexos={setNAnexos} />
          {estreito ? <button type="button" className="tl-icone tl-fechar-texto" onClick={() => setEscrever(false)} aria-label="Esconder o campo de texto">✕</button> : null}
        </div>
      </div>
      {estreito ? <EntradaCamera entrada={camera} aoEscolher={aoFotografar} /> : null}
      {estreito && menu ? (
        <FolhaMenu itens={itensMenu} aba={abaMenu} aoVoltar={() => setAbaMenu(null)} aoFechar={fecharMenu}
          titulos={{ agentes: 'Agentes', vigias: 'Vigias', pendencias: 'Pendências', notificacoes: 'Notificações' }}>
          {abaMenu === 'agentes' ? (
            <>
              <PainelAgentes filhos={filhos} aoAbrir={(ag) => { fecharMenu(); abrirAgente(ag); }} />
              <PainelRelatorios filhos={filhos} aoAbrir={(ag) => { fecharMenu(); abrirAgente(ag); }} />
            </>
          ) : abaMenu === 'vigias' ? <PainelVigias /> : abaMenu === 'pendencias' ? <PainelPendentes sids={sids} />
            : abaMenu === 'notificacoes' ? <PainelNotificacoes /> : null}
        </FolhaMenu>
      ) : null}
      {camada ? <CamadaFalar aoTocar={aoTocarCamada} semVoz={controle.current?.voz()?.temReconhecimento === false} /> : null}

      {historico ? (
        <aside className="tl-gaveta" aria-label="Histórico da conversa">
          <header><b>Histórico</b><button type="button" className="tl-icone" onClick={() => setHistorico(false)} aria-label="Fechar histórico">✕</button></header>
          <LinhaDoTempo sid={id} eventos={eventos || []} pendentes={estado.pendentes[id] || []} delta={delta} sessao={sessao} />
        </aside>
      ) : null}
      {agenteAberto ? (
        <div className="tl-sobreposto" onClick={(e) => { if (e.target === e.currentTarget) router.replace(`/conversa/${id}`); }}>
          <PainelAgente id={agenteAberto} paiId={id} />
        </div>
      ) : null}
    </section>
  );
}
