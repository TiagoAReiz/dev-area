'use client';
// Modo Jarvis: visão imersiva da conversa principal (a Taylor). No centro o núcleo que reage à voz, a transcrição ao vivo
// e a última resposta; em volta, painéis HUD com agentes filhos, vigias, pendências e relatórios. O histórico fica recolhido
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
import { ATIVOS, PainelAgentes, PainelPendentes, PainelRelatorios, PainelVigias } from './Hud';
import { Nucleo, type EstadoNucleo } from './Nucleo';
import { CHAVE_VER_TUDO } from '../../../lib/celular';
import { audioJaLiberado, BotaoCamera, CamadaFalar, ligarMicrofone, reduzirImagem, useTelaAcordada } from './Celular';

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

export function Jarvis({ id }: { id: string }) {
  const estado = useEstado();
  const { carregarSessao, toast, temaDaAba } = useAcoes();
  const router = useRouter();
  const params = useSearchParams();
  const pedidoAgente = params.get('agente');
  const pedidoOuvir = params.get('ouvir') === '1';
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

  // deep link /jarvis (?ouvir=1): começa a ouvir já. Com o microfone já permitido para o site, liga sem toque;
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
  // "ver tudo": a tela normal nesta aba (o celular para de cair no Jarvis até fechar a aba)
  const verTudo = useCallback(() => {
    let salvo: string | null = null;
    try { sessionStorage.setItem(CHAVE_VER_TUDO, '1'); salvo = localStorage.getItem('devarea-tema'); } catch { /* sem storage */ }
    temaDaAba(salvo === 'classico' ? 'classico' : 'neon');
    router.push('/');
  }, [router, temaDaAba]);
  const aoFotografar = useCallback(async (arquivos: File[]) => {
    controle.current?.adicionar(await Promise.all(arquivos.map((f) => reduzirImagem(f))));
  }, []);

  useEffect(() => { carregarSessao(id).catch((e) => toast(e.message)); }, [id, carregarSessao, toast]);

  // sem lateral fixa: ela vira gaveta (☰) enquanto o modo Jarvis está na tela
  useEffect(() => {
    document.body.classList.add('modo-jarvis');
    return () => document.body.classList.remove('modo-jarvis');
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

  const status = sessao?.status;
  const ocupada = status === 'trabalhando' || status === 'esperando';
  const estadoNucleo: EstadoNucleo = !estado.conectado && estado.carregado ? 'offline'
    : voz?.falando ? 'falando'
    : voz?.ouvindo ? 'ouvindo'
    : status === 'esperando' ? 'esperando'
    : status === 'trabalhando' || delta ? 'pensando'
    : 'ocioso';

  // o núcleo é o botão da voz: falando, cala; senão liga/desliga a conversa por voz (o clique libera o áudio no navegador)
  const aoClicarNucleo = useCallback(() => {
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

  const respostaTexto = delta || ultimaResposta?.texto || '';
  const { falado, tela } = partirResposta(respostaTexto);
  const mostrarTranscricao = !!voz?.ouvindo && !!transcricao.trim();
  const sids = useMemo(() => [id, ...filhos.map((s) => s.id)], [id, filhos]);
  const nAtivos = filhos.filter((s) => ATIVOS.includes(s.status)).length;

  return (
    <section id="jarvis" className={`jv${historico ? ' com-historico' : ''}`} data-estado={estadoNucleo}>
      <div className="jv-grade" aria-hidden="true" />
      <header className="jv-topo">
        <button type="button" className="jv-icone btn-lateral jv-menu" title="Conversas" aria-label="Abrir conversas">☰</button>
        <div className="jv-marca">
          <b>TAYLOR</b>
          <span>{sessao?.titulo && sessao.titulo !== 'Taylor' ? sessao.titulo : 'orquestradora'}</span>
        </div>
        <div className="jv-telemetria" aria-hidden="true">
          <span>{`AG ${String(nAtivos).padStart(2, '0')}`}</span>
          <span>{`CTX ${sessao?.contexto?.pct != null ? `${Math.round(sessao.contexto.pct)}%` : '--'}`}</span>
          <span className={estado.conectado ? 'on' : 'off'}>{estado.conectado ? 'LINK OK' : 'SEM LINK'}</span>
          <span>{relogio}</span>
        </div>
        <div className="jv-topo-acoes">
          {ocupada ? <button type="button" className="jv-botao perigo" onClick={parar} title="Parar a Taylor">■ Parar</button> : null}
          <button type="button" className={`jv-botao${historico ? ' ativo' : ''}`} aria-expanded={historico} onClick={() => setHistorico((h) => !h)}
            title="Histórico da conversa">Histórico</button>
          <Link href="/?nova=1" className="jv-botao" title="Nova conversa">+ Nova</Link>
          <button type="button" className="jv-botao" onClick={verTudo} title="Sair do Jarvis e ver a tela normal (só nesta aba)">Ver tudo</button>
          <AlternarTema />
        </div>
      </header>

      <div className="jv-palco">
        <aside className="jv-coluna jv-esq">
          <PainelAgentes filhos={filhos} aoAbrir={abrirAgente} />
          <PainelVigias />
        </aside>

        <div className="jv-centro">
          <Nucleo estado={estadoNucleo} aoClicar={aoClicarNucleo} dica={dica} />
          <div className="jv-falas" aria-live="polite">
            {mostrarTranscricao ? (
              <p className="jv-transcricao"><span className="jv-rot">Você</span>{transcricao}</p>
            ) : ultimaFala?.texto ? (
              <p className="jv-voce"><span className="jv-rot">Você</span>{String(ultimaFala.texto).slice(0, 280)}</p>
            ) : null}
            {falado ? (
              <div className={`jv-resposta${delta ? ' ao-vivo' : ''}`}>
                <div className="jv-resposta-fala md" dangerouslySetInnerHTML={{ __html: md(falado) }} />
                {tela ? (
                  <details className="jv-resposta-tela" open={detalhe} onToggle={(e) => setDetalhe((e.target as HTMLDetailsElement).open)}>
                    <summary>Detalhes na tela</summary>
                    <div className="md" dangerouslySetInnerHTML={{ __html: md(tela) }} />
                  </details>
                ) : null}
              </div>
            ) : !eventos ? <p className="jv-dica">Conectando…</p>
              : estadoNucleo === 'pensando' ? <p className="jv-dica">Trabalhando nisso…</p>
              : <p className="jv-dica">{voz?.conversa ? 'Pode falar.' : 'Toque no núcleo para falar, ou escreva abaixo.'}</p>}
          </div>
        </div>

        <aside className="jv-coluna jv-dir">
          <PainelPendentes sids={sids} />
          <PainelRelatorios filhos={filhos} aoAbrir={abrirAgente} />
        </aside>
      </div>

      <div className="jv-entrada">
        {nAnexos ? (
          <div className="jv-anexo-pendente" role="status">
            <span>{`📎 ${nAnexos === 1 ? '1 anexo vai' : `${nAnexos} anexos vão`} junto com a próxima fala`}</span>
            <button type="button" className="jv-botao" onClick={() => controle.current?.enviar()}>Enviar agora</button>
            <button type="button" className="jv-icone" aria-label="Descartar anexos" onClick={() => controle.current?.limparAnexos()}>✕</button>
          </div>
        ) : null}
        <div className="jv-entrada-linha">
          <BotaoCamera aoEscolher={aoFotografar} />
          <Compositor sessaoId={id} aoEnviar={aoEnviar} controle={controle} aoMudarAnexos={setNAnexos} />
        </div>
      </div>
      {camada ? <CamadaFalar aoTocar={aoTocarCamada} semVoz={controle.current?.voz()?.temReconhecimento === false} /> : null}

      {historico ? (
        <aside className="jv-gaveta" aria-label="Histórico da conversa">
          <header><b>Histórico</b><button type="button" className="jv-icone" onClick={() => setHistorico(false)} aria-label="Fechar histórico">✕</button></header>
          <LinhaDoTempo sid={id} eventos={eventos || []} pendentes={estado.pendentes[id] || []} delta={delta} sessao={sessao} />
        </aside>
      ) : null}
      {agenteAberto ? (
        <div className="jv-sobreposto" onClick={(e) => { if (e.target === e.currentTarget) router.replace(`/conversa/${id}`); }}>
          <PainelAgente id={agenteAberto} paiId={id} />
        </div>
      ) : null}
    </section>
  );
}
