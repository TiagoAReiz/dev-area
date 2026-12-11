'use client';
// Trilha de auditoria: o que a Taylor, as conversas, os agentes e os vigias fizeram, com quando, o quê, o que disparou
// e como terminou. Abre em "Sem te perguntar" (o que ela fez sozinha), que é o que se confere antes de dar mais autonomia.
// Os itens vêm de /api/auditoria (plugin/app/auditoria.mjs) e os novos chegam ao vivo pelo evento devarea:auditoria.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '../../../lib/api';
import { useEstado } from '../../../lib/estado';
import {
  ATORES, FILTROS_PADRAO, ICONES, MODOS, PERIODOS, PERMISSOES, RESULTADOS,
  consulta, dia, duracao, hora, ordem, passa, type Filtros, type ItemTrilha,
} from '../trilha';

type Resumo = { horas: number; total: number; sozinha: number; propria: number; erros: number; negadas: number; sensiveis: number; porCat: Record<string, number>; ultima: number | null };
type Pagina = { itens: ItemTrilha[]; mais: boolean; cursor: string | null; resumo?: Resumo; categorias?: Record<string, string>; gatilhos?: Record<string, string> };

const CATS_PADRAO: Record<string, string> = {
  comando: 'Comandos', arquivo: 'Arquivos', navegador: 'Navegador', web: 'Web', pc: 'Controle do PC', agente: 'Agentes',
  vigia: 'Vigias', push: 'Notificações', sessao: 'Conversa', mcp: 'Integrações', leitura: 'Leituras', outro: 'Outros',
};
const GATILHOS_PADRAO: Record<string, string> = {
  voce: 'Você pediu', vigia: 'Vigia', agente: 'Agente', principal: 'Taylor delegou', limite: 'Retomada após o limite',
  atualizacao: 'Após atualizar', voz: 'Voz (Olá Taylor)', sistema: 'Automático',
};

// ?conversa=ID (vindo da Taylor ou de uma conversa) mostra tudo daquela conversa; ?modo= escolhe a aba
function filtrosDaUrl(p: URLSearchParams): Filtros {
  const f = { ...FILTROS_PADRAO };
  if (p.get('conversa')) { f.conversa = p.get('conversa')!; f.modo = 'tudo'; f.periodo = 'tudo'; }
  const modo = p.get('modo');
  if (modo && MODOS.some((m) => m.id === modo)) f.modo = modo as Filtros['modo'];
  return f;
}

export function Trilha() {
  const e = useEstado();
  const router = useRouter();
  const url = useSearchParams();
  const [f, setF] = useState<Filtros>(FILTROS_PADRAO);
  const [pronto, setPronto] = useState(false);
  const [busca, setBusca] = useState('');
  const [itens, setItens] = useState<ItemTrilha[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [mais, setMais] = useState(false);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [cats, setCats] = useState<Record<string, string>>(CATS_PADRAO);
  const [gatilhos, setGatilhos] = useState<Record<string, string>>(GATILHOS_PADRAO);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const [novos, setNovos] = useState<Set<string>>(new Set());
  const pedido = useRef(0);
  const fRef = useRef(f);
  fRef.current = f;

  const chaveUrl = url.toString();
  useEffect(() => { setF(filtrosDaUrl(new URLSearchParams(chaveUrl))); setBusca(''); setPronto(true); }, [chaveUrl]);

  // a busca espera a pessoa parar de digitar
  useEffect(() => {
    const t = setTimeout(() => setF((x) => (x.q === busca ? x : { ...x, q: busca })), 250);
    return () => clearTimeout(t);
  }, [busca]);

  const carregar = useCallback(async (filtros: Filtros, antes?: string) => {
    const meu = ++pedido.current;
    setCarregando(true);
    setErro('');
    try {
      const j = await api<Pagina>('GET', `/api/auditoria?${consulta(filtros, antes ? { antes } : {})}`);
      if (meu !== pedido.current) return;
      setItens((atual) => (antes ? [...atual, ...j.itens.filter((x) => !atual.some((a) => a.id === x.id))] : j.itens));
      setCursor(j.cursor);
      setMais(j.mais);
      if (j.resumo) setResumo(j.resumo);
      if (j.categorias) setCats(j.categorias);
      if (j.gatilhos) setGatilhos(j.gatilhos);
    } catch (err: any) {
      if (meu === pedido.current) setErro(err.message || 'não consegui ler a trilha');
    } finally {
      if (meu === pedido.current) setCarregando(false);
    }
  }, []);

  useEffect(() => { if (pronto) carregar(f); }, [f, pronto, carregar]);

  // itens novos chegam ao vivo; entram na lista se passarem nos filtros abertos
  useEffect(() => {
    const aoItem = (ev: Event) => {
      const x = (ev as CustomEvent<ItemTrilha>).detail;
      if (!x?.id) return;
      if (!x.rotina) {
        setResumo((r) => (r ? {
          ...r, total: r.total + 1, sozinha: r.sozinha + (x.sozinha ? 1 : 0), propria: r.propria + (x.gatilho !== 'voce' ? 1 : 0),
          erros: r.erros + (x.resultado === 'erro' ? 1 : 0), negadas: r.negadas + (x.resultado === 'negado' ? 1 : 0),
          sensiveis: r.sensiveis + (x.sensivel ? 1 : 0), porCat: { ...r.porCat, [x.cat]: (r.porCat[x.cat] || 0) + 1 }, ultima: Math.max(r.ultima || 0, x.t),
        } : r));
      }
      if (!passa(x, fRef.current)) return;
      setItens((atual) => (atual.some((a) => a.id === x.id) ? atual : [...atual, x].sort(ordem)));
      setNovos((s) => new Set(s).add(x.id));
      setTimeout(() => setNovos((s) => { const n = new Set(s); n.delete(x.id); return n; }), 2400);
    };
    window.addEventListener('devarea:auditoria', aoItem);
    return () => window.removeEventListener('devarea:auditoria', aoItem);
  }, []);

  const mudar = (parcial: Partial<Filtros>) => setF((x) => ({ ...x, ...parcial }));
  const alternarCat = (c: string) => setF((x) => ({ ...x, cats: x.cats.includes(c) ? x.cats.filter((y) => y !== c) : [...x.cats, c] }));
  const alternarAberto = (id: string) => setAbertos((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const limpar = () => { setBusca(''); setF({ ...FILTROS_PADRAO, modo: f.modo, conversa: f.conversa }); };
  const filtrando = f.cats.length > 0 || !!f.gatilho || !!f.resultado || !!f.q || f.leituras || f.periodo !== FILTROS_PADRAO.periodo;

  const grupos = useMemo(() => {
    const g: { dia: string; itens: ItemTrilha[] }[] = [];
    for (const x of itens) {
      const d = dia(x.t);
      if (g[g.length - 1]?.dia !== d) g.push({ dia: d, itens: [] });
      g[g.length - 1].itens.push(x);
    }
    return g;
  }, [itens]);

  const conversa = f.conversa ? e.sessoes[f.conversa] : null;
  const nomeConversa = conversa ? (conversa.titulo || conversa.pasta || 'conversa').replace(/^🤖\s*/u, '') : '';
  const listaCats = Object.entries(cats).filter(([c]) => c !== 'leitura' || f.leituras);

  return (
    <section className="visao trilha">
      <div className="barra-mini"><button className="fantasma pequeno btn-lateral" title="Mostrar conversas" aria-label="Mostrar conversas">☰</button></div>
      <div className="inicio-centro largo">
        <header className="tr-cab">
          <div>
            <p className="sobre">Visão geral</p>
            <h1>Trilha</h1>
            <p className="sub">O que a Taylor, as conversas, os agentes e os vigias fizeram: quando, o quê, o que disparou e como terminou.
              Fica guardada por 90 dias, só neste computador.</p>
          </div>
          <a className="pequeno tr-exportar" href={`/api/auditoria?${consulta(f, { baixar: '1', limite: '500' })}`} download
            title="Baixar o que está filtrado (até 500 itens) em JSON">⤓ Exportar</a>
        </header>

        {resumo ? (
          <div className="tr-numeros" role="group" aria-label="Últimas 24 horas">
            <span className="tr-numeros-t">Últimas 24 h</span>
            <button type="button" className={`tr-num${f.modo === 'tudo' && !f.resultado ? ' sel' : ''}`} onClick={() => mudar({ modo: 'tudo', resultado: '', periodo: '24h' })}>
              <b>{resumo.total}</b><span>ações</span></button>
            <button type="button" className={`tr-num destaque${f.modo === 'sozinha' && !f.resultado ? ' sel' : ''}`} onClick={() => mudar({ modo: 'sozinha', resultado: '', periodo: '24h' })}>
              <b>{resumo.sozinha}</b><span>sem te perguntar</span></button>
            <button type="button" className={`tr-num${f.modo === 'propria' && !f.resultado ? ' sel' : ''}`} onClick={() => mudar({ modo: 'propria', resultado: '', periodo: '24h' })}>
              <b>{resumo.propria}</b><span>sem você pedir</span></button>
            <button type="button" className={`tr-num erro${f.resultado === 'erro' ? ' sel' : ''}`} disabled={!resumo.erros} onClick={() => mudar({ modo: 'tudo', resultado: 'erro', periodo: '24h' })}>
              <b>{resumo.erros}</b><span>{resumo.erros === 1 ? 'erro' : 'erros'}</span></button>
            <button type="button" className={`tr-num${f.resultado === 'negado' ? ' sel' : ''}`} disabled={!resumo.negadas} onClick={() => mudar({ modo: 'tudo', resultado: 'negado', periodo: '24h' })}>
              <b>{resumo.negadas}</b><span>{resumo.negadas === 1 ? 'negada' : 'negadas'}</span></button>
            {resumo.sensiveis ? <span className="tr-num aviso" title="Comandos que saem do computador, apagam ou reescrevem, merges, cliques em páginas e no PC">
              <b>{resumo.sensiveis}</b><span>{resumo.sensiveis === 1 ? 'sensível' : 'sensíveis'}</span></span> : null}
          </div>
        ) : null}

        <div className="tr-filtros">
          <div className="tr-linha">
            <div className="tr-modos" role="radiogroup" aria-label="O que mostrar">
              {MODOS.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={f.modo === m.id} className={f.modo === m.id ? 'sel' : ''}
                  title={m.dica} onClick={() => mudar({ modo: m.id })}>{m.rotulo}</button>
              ))}
            </div>
            <input type="search" className="tr-busca" placeholder="Buscar comando, arquivo, PR, conversa…" aria-label="Buscar na trilha"
              value={busca} onChange={(ev) => setBusca(ev.target.value)} />
          </div>
          <div className="tr-linha">
            <select aria-label="Período" value={f.periodo} onChange={(ev) => mudar({ periodo: ev.target.value })}>
              {PERIODOS.map((p) => <option key={p.id} value={p.id}>{p.rotulo}</option>)}
            </select>
            <select aria-label="Resultado" value={f.resultado} onChange={(ev) => mudar({ resultado: ev.target.value })}>
              <option value="">Qualquer resultado</option>
              {Object.entries(RESULTADOS).map(([id, r]) => <option key={id} value={id}>{`${r.forma} ${r.rotulo}`}</option>)}
            </select>
            <select aria-label="O que disparou" value={f.gatilho} onChange={(ev) => mudar({ gatilho: ev.target.value })}>
              <option value="">Qualquer origem</option>
              {Object.entries(gatilhos).map(([id, r]) => <option key={id} value={id}>{r}</option>)}
            </select>
            <label className="tr-check" title="Leituras de arquivos, buscas, páginas lidas e checagens de vigia: ficam escondidas por padrão">
              <input type="checkbox" checked={f.leituras} onChange={(ev) => mudar({ leituras: ev.target.checked, cats: ev.target.checked ? f.cats : f.cats.filter((c) => c !== 'leitura') })} />
              Incluir leituras e checagens
            </label>
            {filtrando ? <button type="button" className="fantasma pequeno" onClick={limpar}>Limpar filtros</button> : null}
          </div>
          <div className="tr-cats" role="group" aria-label="Tipos de ação">
            {listaCats.map(([c, rot]) => (
              <button key={c} type="button" className={`tr-cat${f.cats.includes(c) ? ' sel' : ''}`} aria-pressed={f.cats.includes(c)} onClick={() => alternarCat(c)}>
                <span className="tr-ic" aria-hidden="true">{ICONES[c] || '·'}</span>{rot}
                {resumo?.porCat[c] ? <small>{resumo.porCat[c]}</small> : null}
              </button>
            ))}
          </div>
          {f.conversa ? (
            <div className="tr-so-conversa">
              <span>{`Só a conversa ${nomeConversa ? `“${nomeConversa}”` : f.conversa} e os agentes dela`}</span>
              <Link className="pequeno" href={`/conversa/${f.conversa}`}>Abrir</Link>
              <button type="button" className="fantasma pequeno" onClick={() => { if (chaveUrl) router.replace('/trilha'); else mudar({ conversa: '' }); }}
                aria-label="Mostrar todas as conversas">✕</button>
            </div>
          ) : null}
        </div>

        {erro ? <p className="tr-erro" role="alert">{`▲ ${erro}`} <button type="button" className="pequeno" onClick={() => carregar(f)}>Tentar de novo</button></p> : null}

        <div className="tr-lista" aria-busy={carregando}>
          {!itens.length && !carregando && !erro ? (
            <div className="tr-vazio">
              <span className="tr-vazio-ic" aria-hidden="true">≋</span>
              <b>{f.modo === 'sozinha' && !filtrando ? 'Nada feito sem te perguntar nesse período' : 'Nada com esses filtros'}</b>
              <p className="sub">{f.modo === 'sozinha' && !filtrando
                ? 'Quando ela rodar algo sem pedir permissão, ou um vigia, agente ou o "Olá Taylor" fizerem alguma coisa, aparece aqui na hora.'
                : 'Tente outro período, tire algum filtro ou inclua as leituras.'}</p>
            </div>
          ) : null}
          {grupos.map((g) => (
            <section key={g.dia} className="tr-dia">
              <h2>{g.dia}<small>{`${g.itens.length}${mais && g === grupos[grupos.length - 1] ? '+' : ''}`}</small></h2>
              <ol>
                {g.itens.map((x) => <LinhaTrilha key={x.id} x={x} gatilhos={gatilhos} cats={cats} aberto={abertos.has(x.id)} novo={novos.has(x.id)}
                  aoAlternar={() => alternarAberto(x.id)} aoFiltrarConversa={(id) => mudar({ conversa: id })} />)}
              </ol>
            </section>
          ))}
          {carregando ? <p className="tr-carregando" role="status">Carregando…</p> : null}
          {mais && !carregando ? <button type="button" className="tr-mais" onClick={() => carregar(f, cursor || undefined)}>Carregar mais antigos</button> : null}
        </div>
      </div>
    </section>
  );
}

function LinhaTrilha({ x, gatilhos, cats, aberto, novo, aoAlternar, aoFiltrarConversa }:
  { x: ItemTrilha; gatilhos: Record<string, string>; cats: Record<string, string>; aberto: boolean; novo: boolean; aoAlternar(): void; aoFiltrarConversa(id: string): void }) {
  const r = RESULTADOS[x.resultado] || RESULTADOS.info;
  const quem = !x.ator ? '' : x.ator.tipo === 'vigia' ? `vigia “${x.ator.nome}”` : x.ator.nome || ATORES[x.ator.tipo] || '';
  const idConversa = x.ator?.id;
  return (
    <li className={`tr-item r-${x.resultado}${x.sensivel ? ' sensivel' : ''}${novo ? ' novo' : ''}${aberto ? ' aberto' : ''}`}>
      <button type="button" className="tr-item-linha" onClick={aoAlternar} aria-expanded={aberto} title={aberto ? 'Esconder detalhes' : 'Ver detalhes'}>
        <time dateTime={new Date(x.t).toISOString()} title={new Date(x.t).toLocaleString('pt-BR')}>{hora(x.t)}</time>
        <span className={`tr-ic c-${x.cat}`} aria-hidden="true" title={cats[x.cat]}>{ICONES[x.cat] || '·'}</span>
        <span className="tr-texto">
          <span className="tr-acao">
            <b>{x.acao}</b>
            {x.resumo ? <span className={x.cat === 'comando' || x.cat === 'arquivo' ? 'mono' : ''}>{x.resumo}</span> : null}
          </span>
          <span className="tr-meta">
            <span className={`tr-res r-${x.resultado}`}><span aria-hidden="true">{r.forma}</span> {r.rotulo}</span>
            {x.gatilho && x.gatilho !== 'voce' ? <span className="tr-tag gatilho">{gatilhos[x.gatilho] || x.gatilho}</span> : null}
            {x.permissao ? <span className={`tr-tag perm-${x.permissao}`}>{PERMISSOES[x.permissao] || x.permissao}</span> : null}
            {x.sensivel ? <span className="tr-tag sens" title="Ação sensível">{`⚑ ${x.sensivel}`}</span> : null}
            {quem ? <span className="tr-quem">{`${x.sub ? 'subagente de ' : ''}${quem}`}</span> : null}
            {x.dur != null && x.dur >= 1000 ? <span className="tr-dur">{duracao(x.dur)}</span> : null}
          </span>
        </span>
        <span className="tr-seta" aria-hidden="true">›</span>
      </button>
      {aberto ? (
        <div className="tr-detalhes">
          <dl>
            {x.ator ? <><dt>Quem</dt><dd>{`${ATORES[x.ator.tipo] || x.ator.tipo}${x.ator.nome && x.ator.nome !== ATORES[x.ator.tipo] ? `: ${x.ator.nome}` : ''}`}</dd></> : null}
            <dt>Origem</dt><dd>{gatilhos[x.gatilho] || x.gatilho}</dd>
            {x.permissao ? <><dt>Permissão</dt><dd>{PERMISSOES[x.permissao] || x.permissao}</dd></> : null}
            {x.ferramenta ? <><dt>Ferramenta</dt><dd className="mono">{x.ferramenta}</dd></> : null}
            {x.pasta ? <><dt>Pasta</dt><dd className="mono">{x.pasta}</dd></> : null}
            {x.dur != null ? <><dt>Duração</dt><dd>{duracao(x.dur)}</dd></> : null}
            {x.custo ? <><dt>Custo</dt><dd className="mono">{`US$ ${x.custo.toFixed(4)}`}</dd></> : null}
            {x.extra ? <><dt>Mais</dt><dd>{x.extra}</dd></> : null}
            <dt>Quando</dt><dd>{new Date(x.t).toLocaleString('pt-BR')}</dd>
          </dl>
          {x.detalhe ? <><h3>O que rodou</h3><pre>{x.detalhe}</pre></> : null}
          {x.saida ? <><h3>{x.resultado === 'erro' ? 'Erro' : 'Saída'}</h3><pre className={x.resultado === 'erro' ? 'erro' : ''}>{x.saida}</pre></> : null}
          {idConversa ? (
            <div className="tr-acoes">
              <Link className="pequeno" href={`/conversa/${idConversa}`}>Abrir conversa →</Link>
              <button type="button" className="fantasma pequeno" onClick={() => aoFiltrarConversa(idConversa)}>Só esta conversa</button>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
