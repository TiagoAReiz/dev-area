'use client';
// Overlay do Jorel (/jorel/overlay): a página que a app de desktop overlay-jorel/ mostra numa janela transparente por cima das
// outras, sem roubar o foco. Fundo 100% transparente; só aparecem o indicador discreto (ouvindo/pensando/falando) e o cartão do
// que o Jorel quer mostrar (trecho, diff "eu faria assim" lado a lado, ou a parte "só na tela" da resposta), que some sozinho.
// A voz do Jorel mora aqui (Compositor escondido + lib/voz.ts); no Electron o reconhecimento é o de reconhecedor-overlay.ts.
// A ponte com o Electron é window.jorelOverlay (preload com IPC estreito); num navegador comum a página funciona sem ela.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compositor, type ControleCompositor } from '../../../components/compositor/Compositor';
import { api } from '../../../lib/api';
import { jorelAtivo } from '../../../lib/bastao';
import { useAcoes, useEstado } from '../../../lib/estado';
import { md } from '../../../lib/markdown';
import { ligarModoOverlay } from '../../../lib/modo-overlay';
import {
  aoConteudoNovo, aoDispensar, aoFixar, aoMostrar, aoMouse, chaveDoConteudo, conteudoInicial, deveSumir, estadoDoIndicador,
  indicadorVisivel, janelaVisivel, lerConfigOverlay, linhasLadoALado, CONFIG_OVERLAY_PADRAO, type ConfigOverlay,
} from '../../../lib/overlay';
import { instalarReconhecedorOverlay, soltarMicrofone } from '../../../lib/reconhecedor-overlay';
import { diffLinhas, realcarLinha, trechosDosEventos, type Trecho } from '../../../lib/trechos';
import { estadoVozAtual, type EstadoVozPublico } from '../../../lib/voz';
import { CorpoCodigo } from './PainelTrechos';

type Resultado = { ok: boolean; erro?: string; cancelado?: boolean };
type Ponte = {
  areas(rects: { x: number; y: number; width: number; height: number }[]): void; // retângulos clicáveis (o resto é click-through)
  visibilidade(visivel: boolean): void;
  estado(e: Record<string, unknown>): void;
  copiar(texto: string): Promise<Resultado>;
  abrirNoVsCode(a: { arquivo: string; linha: number }): Promise<Resultado>;
  aplicar(a: { arquivo: string; linha: number; antes: string; depois: string }): Promise<Resultado>;
  aoComando(cb: (c: { cmd: string; valor?: unknown }) => void): () => void;
  config(): Promise<Partial<ConfigOverlay> & { opacidade?: number }>;
};
const ponte = (): Ponte | undefined => (typeof window === 'undefined' ? undefined : (window as any).jorelOverlay);

// Antes de a voz nascer: modo overlay (sem ouvinte da Taylor nem navegação) e, no Electron, o reconhecimento substituto.
if (typeof window !== 'undefined') {
  ligarModoOverlay();
  if (ponte()) {
    instalarReconhecedorOverlay({ pausado: () => !!estadoVozAtual()?.falando && localStorage.getItem('vozInterromper') !== '1' });
    try { localStorage.setItem('vozTranscricaoNavegador', '1'); } catch { /* o substituto já transcreve pelo servidor */ }
  }
}

const partirResposta = (texto: string) => {
  const m = String(texto || '').match(/^([\s\S]*?)\n-{3,}\s*\n([\s\S]*)$/);
  return m ? m[2].trim() : '';
};

function DiffLadoALado({ t }: { t: Trecho }) {
  const linhas = useMemo(() => linhasLadoALado(diffLinhas(String(t.antes), String(t.depois)), t.linha), [t]);
  const lado = (l: { n: number; s: string } | null, cls: string) => (
    <span className={`ov-lado ${l ? cls : 'vazio'}`}>
      <i className="jl-n" aria-hidden="true">{l ? l.n : ''}</i>
      <code dangerouslySetInnerHTML={{ __html: l ? realcarLinha(l.s, t.linguagem) || ' ' : ' ' }} />
    </span>
  );
  return (
    <div className="ov-diff" tabIndex={0} aria-label="Diff lado a lado: antes à esquerda, depois à direita">
      <div className="ov-diff-cab"><span>antes</span><span>eu faria assim</span></div>
      {linhas.map((l, i) => (
        <div key={i} className={`ov-diff-l ${l.t}`}>
          {lado(l.esq, l.t === 'igual' ? '' : 'menos')}
          {lado(l.dir, l.t === 'igual' ? '' : 'mais')}
        </div>
      ))}
    </div>
  );
}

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

export function Overlay() {
  const estado = useEstado();
  const { carregarSessao, temaDaAba, toast } = useAcoes();
  const j = jorelAtivo(estado.sessoes);
  const id: string | undefined = j?.id;
  const eventos = id ? estado.eventos[id] : undefined;
  const delta = id ? estado.delta[id] || '' : '';
  const voz = useVoz();
  const controle = useRef<ControleCompositor | null>(null);
  const [cfg, setCfg] = useState<ConfigOverlay>(CONFIG_OVERLAY_PADRAO);
  const [conteudo, setConteudo] = useState(conteudoInicial);
  const [sel, setSel] = useState<number | null>(null); // null = o mais novo
  const [mover, setMover] = useState(false);
  const [unificado, setUnificado] = useState(false);

  useEffect(() => {
    temaDaAba('taylor');
    document.documentElement.classList.add('modo-overlay');
    document.body.classList.add('modo-overlay');
    return () => { document.documentElement.classList.remove('modo-overlay'); document.body.classList.remove('modo-overlay'); };
  }, [temaDaAba]);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search); // num navegador comum (teste): ?sumir=10&indicador=sempre
    const p = ponte();
    if (p) p.config().then((c) => setCfg(lerConfigOverlay(c))).catch(() => {});
    else setCfg(lerConfigOverlay({ sumirSeg: q.get('sumir') ?? undefined, indicador: q.get('indicador') ?? undefined }));
  }, []);
  useEffect(() => { if (id) carregarSessao(id).catch(() => {}); }, [id, carregarSessao]);

  // ---- conteúdo: trechos e a parte "só na tela" da última resposta
  const trechos = useMemo(() => trechosDosEventos(eventos), [eventos]);
  const telaResposta = useMemo(() => {
    const evs = eventos || [];
    for (let i = evs.length - 1; i >= 0; i--) {
      const ev = evs[i];
      if (ev.k === 'user' && !ev.origem) return null; // a resposta à fala mais nova ainda não chegou
      if (ev.k === 'texto') { const texto = partirResposta(ev.texto); return texto ? { chave: `${ev.t || i}:${texto.length}`, texto } : null; }
    }
    return null;
  }, [eventos]);
  const ultimoTrecho = trechos.length ? trechos[trechos.length - 1] : null;
  const chave = chaveDoConteudo(ultimoTrecho?.id || null, telaResposta);
  const chaveVista = useRef<string | null>(null);
  const [mostrarLista, setMostrarLista] = useState(false); // o conteúdo mais novo é a lista (resposta) e não um trecho
  useEffect(() => {
    if (!eventos) return;
    if (chaveVista.current === null) { chaveVista.current = chave; return; } // o histórico carregado não aparece sozinho
    if (chave === chaveVista.current) return;
    const [trAntes, respAntes] = chaveVista.current.split('|');
    const [trAgora, respAgora] = chave.split('|');
    chaveVista.current = chave;
    if (trAgora && trAgora !== trAntes) { setSel(null); setMostrarLista(false); }
    else if (respAgora && respAgora !== respAntes) setMostrarLista(true);
    else return;
    setConteudo((c) => aoConteudoNovo(c, Date.now()));
  }, [chave, eventos]);
  useEffect(() => {
    const t = setInterval(() => setConteudo((c) => (deveSumir(c, Date.now(), cfg.sumirSeg) ? { ...c, visivel: false } : c)), 1000);
    return () => clearInterval(t);
  }, [cfg.sumirSeg]);

  // ---- estado do Jorel, indicador e janela
  const status = j?.status;
  const trabalhando = status === 'trabalhando' || status === 'esperando' || !!delta;
  const vj = { conversa: !!voz?.conversa, ouvindo: !!voz?.ouvindo, falando: !!voz?.falando, trabalhando };
  const ind = estadoDoIndicador(vj);
  const comIndicador = indicadorVisivel(cfg.indicador, vj) || mover;
  const temAlgo = conteudo.visivel && (mostrarLista ? !!telaResposta : trechos.length > 0);
  const visivel = janelaVisivel(temAlgo || mover, comIndicador);
  useEffect(() => { ponte()?.visibilidade(visivel); }, [visivel]);
  useEffect(() => {
    ponte()?.estado({ jorel: !!id, pasta: j?.pasta || '', conversa: vj.conversa, ouvindo: vj.ouvindo, falando: vj.falando, indicador: ind, conectado: estado.conectado, conteudo: temAlgo });
  }, [id, j?.pasta, vj.conversa, vj.ouvindo, vj.falando, ind, estado.conectado, temAlgo]);

  // o mouse em cima do cartão segura o "sumir sozinho" (no Electron quem diz é o main, que vigia o cursor; num navegador, o DOM)
  const mouse = useCallback((dentro: boolean) => { setConteudo((c) => aoMouse(c, dentro, Date.now())); }, []);
  const mouseDom = useCallback((dentro: boolean) => { if (!ponte()) mouse(dentro); }, [mouse]);
  const dispensar = useCallback(() => { setConteudo(aoDispensar); }, []);
  // áreas clicáveis para o main ligar/desligar o click-through (cartão visível, indicador, alça de mover)
  useEffect(() => {
    const p = ponte();
    if (!p) return;
    let antes = '';
    const t = setInterval(() => {
      const rects = [...document.querySelectorAll('.ov-cartao.visivel, .ov-indicador, .ov-alca')].map((el) => {
        const r = el.getBoundingClientRect();
        return { x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height) };
      }).filter((r) => r.width > 0 && r.height > 0);
      const k = JSON.stringify(rects);
      if (k !== antes) { antes = k; p.areas(rects); }
    }, 200);
    return () => clearInterval(t);
  }, []);

  // ---- comandos da bandeja/atalhos
  const alternarEscuta = useCallback((ligar?: boolean) => {
    const v = controle.current?.voz();
    if (!v) { toast('O Jorel ainda não está na conversa.'); return; }
    const em = v.emConversa();
    if (ligar === undefined ? em : !ligar) {
      if (em) document.getElementById('btn-conversa-voz')?.click(); // desliga a conversa por voz
      soltarMicrofone();
      return;
    }
    v.liberarAudio();
    v.taylor('despertar'); // liga a conversa, destrava, bip e passa a ouvir (mesmo caminho do "escuta")
  }, [toast]);
  useEffect(() => {
    const p = ponte();
    if (!p) return;
    return p.aoComando(({ cmd, valor }) => {
      if (cmd === 'escuta') alternarEscuta(typeof valor === 'boolean' ? valor : undefined);
      else if (cmd === 'dispensar') dispensar();
      else if (cmd === 'mostrar') setConteudo((c) => aoMostrar(c, Date.now()));
      else if (cmd === 'fixar') setConteudo((c) => aoFixar({ ...c, visivel: true }, typeof valor === 'boolean' ? valor : !c.fixado, Date.now()));
      else if (cmd === 'mover') setMover(!!valor);
      else if (cmd === 'mouse') mouse(valor === true);
      else if (cmd === 'config') setCfg(lerConfigOverlay(valor));
      else if (cmd === 'calar') controle.current?.voz()?.calar();
    });
  }, [alternarEscuta, dispensar, mouse]);

  // ---- ações do cartão
  const idx = sel === null ? trechos.length - 1 : Math.max(0, Math.min(sel, trechos.length - 1));
  const t = !mostrarLista && trechos.length ? trechos[idx] : null;
  const sugestao = !!t && t.antes != null && t.depois != null;
  const tocar = () => setConteudo((c) => ({ ...c, ultimaAtividade: Date.now() }));
  const resultado = (r: Resultado, ok: string) => { if (r.cancelado) return; toast(r.ok ? ok : r.erro || 'Não deu.', r.ok ? 2500 : 6000); };
  const copiar = async () => {
    tocar();
    const texto = t ? (sugestao ? String(t.depois) : String(t.codigo ?? '')) : telaResposta?.texto || '';
    const p = ponte();
    if (p) resultado(await p.copiar(texto), 'Copiado');
    else navigator.clipboard.writeText(texto).then(() => toast('Copiado')).catch(() => toast('Não consegui copiar'));
  };
  const abrir = async () => {
    if (!t) return;
    tocar();
    const p = ponte();
    if (p) resultado(await p.abrirNoVsCode({ arquivo: t.arquivo, linha: t.linha }), 'Abrindo no VS Code…');
    else if (id) api('POST', '/api/vscode', { sessao: id, arquivo: t.arquivo, linha: t.linha }).then(() => toast('Abrindo no VS Code…')).catch((e) => toast(e.message, 5000));
  };
  const aplicar = async () => {
    if (!t || !sugestao) return;
    tocar();
    const p = ponte();
    if (!p) { toast('Aplicar só pela app de desktop do Jorel.'); return; }
    resultado(await p.aplicar({ arquivo: t.arquivo, linha: t.linha, antes: String(t.antes), depois: String(t.depois) }), 'Sugestão aplicada no arquivo.');
  };

  const aoEnviar = useCallback(async (texto: string, anexos: string[], comVoz: boolean) => {
    if (!id) throw new Error('o Jorel não está na conversa');
    await api('POST', `/api/sessoes/${id}/mensagens`, { texto, anexos, voz: comVoz || undefined });
  }, [id]);

  const nomePasta = (j?.pasta || '').split(/[\\/]/).filter(Boolean).pop() || '';
  return (
    <div className={`ov${mover ? ' movendo' : ''}`} data-quem="jorel">
      {mover ? (
        <div className="ov-alca" onMouseEnter={() => mouseDom(true)} onMouseLeave={() => mouseDom(false)}>
          Arraste por aqui para mover · clique em “Mover janela” na bandeja de novo para fixar
        </div>
      ) : null}
      <div className={`ov-cartao${temAlgo ? ' visivel' : ''}${conteudo.fixado ? ' fixado' : ''}`} aria-hidden={!temAlgo}
        onMouseEnter={() => mouseDom(true)} onMouseLeave={() => mouseDom(false)}>
        {temAlgo ? (
          <>
            <header className="ov-topo">
              <span className="ov-quem">🤠 Jorel{nomePasta ? <small>{nomePasta}</small> : null}</span>
              {t ? <span className="ov-arq" title={t.arquivo}><b>{t.arquivo.split(/[\\/]/).pop()}</b><small>{`:${t.linha}`}</small></span> : null}
              {t && trechos.length > 1 ? (
                <span className="ov-nav">
                  <button type="button" onClick={() => { tocar(); setSel(Math.max(0, idx - 1)); }} disabled={idx <= 0} aria-label="Trecho anterior">‹</button>
                  <small>{`${idx + 1}/${trechos.length}`}</small>
                  <button type="button" onClick={() => { tocar(); setSel(idx + 1 >= trechos.length - 1 ? null : idx + 1); }} disabled={idx >= trechos.length - 1} aria-label="Próximo trecho">›</button>
                </span>
              ) : null}
              <button type="button" className={`ov-icone${conteudo.fixado ? ' ativo' : ''}`} aria-pressed={conteudo.fixado}
                title={conteudo.fixado ? 'Soltar (volta a sumir sozinho)' : 'Fixar (não some sozinho)'}
                onClick={() => setConteudo((c) => aoFixar(c, !c.fixado, Date.now()))}>📌</button>
              <button type="button" className="ov-icone" title="Dispensar (Ctrl+Alt+K)" aria-label="Dispensar" onClick={dispensar}>✕</button>
            </header>
            {t?.titulo ? <p className="ov-titulo">{t.titulo}</p> : null}
            <div className="ov-corpo">
              {t ? (sugestao && !unificado ? <DiffLadoALado t={t} /> : <CorpoCodigo t={t} />)
                : <div className="ov-lista md" dangerouslySetInnerHTML={{ __html: md(telaResposta?.texto || '') }} />}
            </div>
            {t?.comentario ? <p className="ov-coment">{t.comentario}</p> : null}
            <footer className="ov-acoes">
              <button type="button" onClick={copiar}>{sugestao ? 'Copiar sugestão' : 'Copiar'}</button>
              {t ? <button type="button" onClick={abrir} title={`Abre ${t.arquivo} na linha ${t.linha} no VS Code`}>Abrir no VS Code</button> : null}
              {sugestao ? <button type="button" className="ov-aplicar" onClick={aplicar} title="Troca o trecho no arquivo (pede confirmação)">Aplicar…</button> : null}
              {sugestao ? <button type="button" onClick={() => { tocar(); setUnificado((u) => !u); }}>{unificado ? 'Lado a lado' : 'Unificado'}</button> : null}
              {!t && trechos.length ? <button type="button" onClick={() => { tocar(); setMostrarLista(false); }}>Ver trechos</button> : null}
            </footer>
          </>
        ) : null}
      </div>
      {comIndicador ? (
        <div className={`ov-indicador ${ind}`} role="status" aria-label={`Jorel ${ind}`} title={`Jorel: ${ind}${id ? '' : ' (fora da conversa)'}`}
          onMouseEnter={() => mouseDom(true)} onMouseLeave={() => mouseDom(false)} onClick={() => alternarEscuta()}>
          <i />
        </div>
      ) : null}
      <div className="ov-oculto" aria-hidden="true">
        {id ? <Compositor sessaoId={id} aoEnviar={aoEnviar} controle={controle} /> : null}
      </div>
    </div>
  );
}
