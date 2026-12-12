'use client';
// Painel de MCPs: registro do dev-area (~/.dev-area/mcp.json) + conectores do claude.ai/plugins (somente leitura).
// Segredos: o campo é de senha, o valor só vai (nunca volta); a API devolve só "definida" por variável.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api';

type Var = { nome: string; definida: boolean };
type Teste = { ok: boolean; ferramentas?: number; tokens?: number; erro?: string; quando?: number };
type Escopo = { taylor?: boolean; agentes?: boolean | string[]; jorel?: boolean };
type Servidor = { nome: string; tipo: string; comando?: string; args?: string[]; url?: string; descricao?: string; origem: string; fonte?: string; permissoes?: string;
  escopo: Escopo; ligado: boolean; pendente?: boolean; variaveisStatus: Var[]; ultimoTeste?: Teste };
type Dados = { servidores: Servidor[]; conectores: { nome: string; status?: string }[]; log: { quando: number; acao: string; nome: string; detalhe: string }[]; arquivo: string };
type Resultado = { ok: boolean; erro?: string; ferramentas?: { nome: string; descricao: string }[]; tokens?: number; servidor?: string };

const mil = (n?: number) => (n == null ? '—' : n >= 1000 ? `${(n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : String(n));
const executa = (s: Servidor) => (s.tipo === 'stdio' ? `${s.comando} ${(s.args || []).join(' ')}`.trim() : `${s.tipo} ${s.url}`);
const tiposDe = (a: Escopo['agentes']) => (Array.isArray(a) ? a.join(', ') : '');

function Cartao({ s, recarregar, aviso }: { s: Servidor; recarregar: () => void; aviso: (t: string) => void }) {
  const [ocupado, setOcupado] = useState('');
  const [teste, setTeste] = useState<Resultado | null>(null);
  const [segredos, setSegredos] = useState<Record<string, string>>({});
  const [remover, setRemover] = useState(false);
  const [tipos, setTipos] = useState(tiposDe(s.escopo.agentes));

  const acao = async (nome: string, caminho: string, corpo?: unknown) => {
    setOcupado(nome);
    try { const r = await api<any>('POST', `/api/mcp/${s.nome}/${caminho}`, corpo); if (caminho === 'testar') setTeste(r); recarregar(); return r; }
    catch (e: any) { aviso(e.message); } finally { setOcupado(''); }
  };
  const salvarEscopo = async (novo: Escopo) => {
    try { await api('PATCH', `/api/mcp/${s.nome}`, { escopo: novo }); recarregar(); } catch (e: any) { aviso(e.message); }
  };
  const t = s.ultimoTeste;
  const agentesLigado = s.escopo.agentes === true || Array.isArray(s.escopo.agentes);
  const faltam = s.variaveisStatus.filter((v) => !v.definida);

  return (
    <li id={`mcp-${s.nome}`} className={`mcp-item${s.pendente ? ' pendente' : s.ligado ? ' ligado' : ''}`}>
      <div className="mcp-cab">
        <b className="mcp-nome">{s.nome}</b>
        <span className={`mcp-estado ${s.pendente ? 'pendente' : s.ligado ? 'ligado' : 'desligado'}`}>{s.pendente ? 'pendente de aprovação' : s.ligado ? 'ligado' : 'desligado'}</span>
        <span className="mcp-origem">{s.origem}</span>
        {s.fonte ? <a className="mcp-doc" href={s.fonte} target="_blank" rel="noreferrer noopener">documentação</a> : null}
      </div>
      {s.descricao ? <p className="sub mcp-desc">{s.descricao}</p> : null}
      <p className="mcp-exec"><span>Executa</span> <code>{executa(s)}</code></p>
      {s.permissoes ? <p className="sub mcp-desc"><b>Permissões:</b> {s.permissoes}</p> : null}
      <p className="sub mcp-peso">
        Peso no contexto: {t?.ok ? <b>~{mil(t.tokens)} tokens</b> : 'não medido'}{t?.ok ? ` · ${t.ferramentas} ferramentas` : ''}
        {t && !t.ok ? <span className="mcp-erro"> · último teste falhou: {t.erro}</span> : ''}
        {' '}· cada conversa que carrega este servidor paga isso; ligue só onde precisa.
      </p>

      {s.variaveisStatus.length ? (
        <div className="mcp-vars">
          {s.variaveisStatus.map((v) => (
            <form key={v.nome} className="mcp-var" onSubmit={async (e) => { e.preventDefault(); const val = segredos[v.nome]; if (!val) return; await acao('seg', 'segredo', { variavel: v.nome, valor: val }); setSegredos((x) => ({ ...x, [v.nome]: '' })); }}>
              <label htmlFor={`v-${s.nome}-${v.nome}`}><code>{v.nome}</code> {v.definida ? <i className="mcp-ok">definida</i> : <i className="mcp-falta">falta</i>}</label>
              <input id={`v-${s.nome}-${v.nome}`} type="password" autoComplete="new-password" placeholder={v.definida ? '•••••• (digite para trocar)' : 'valor (vai para ~/.dev-area/.env)'}
                value={segredos[v.nome] || ''} onChange={(e) => setSegredos((x) => ({ ...x, [v.nome]: e.target.value }))} />
              <button className="fantasma pequeno" disabled={!segredos[v.nome] || !!ocupado}>Salvar</button>
              {v.definida ? <button type="button" className="fantasma pequeno" onClick={() => acao('seg', 'segredo', { variavel: v.nome, valor: null })}>Apagar</button> : null}
            </form>
          ))}
        </div>
      ) : null}

      <fieldset className="mcp-escopo" disabled={s.pendente}>
        <legend>Onde carregar</legend>
        <label><input type="checkbox" checked={!!s.escopo.taylor} onChange={(e) => salvarEscopo({ ...s.escopo, taylor: e.target.checked })} /> Taylor</label>
        <label><input type="checkbox" checked={agentesLigado} onChange={(e) => salvarEscopo({ ...s.escopo, agentes: e.target.checked })} /> Agentes</label>
        {agentesLigado ? (
          <input className="mcp-tipos" aria-label="Tipos de agente (vazio = todos)" placeholder="só os tipos: qa, codigo, banco (vazio = todos)" value={tipos}
            onChange={(e) => setTipos(e.target.value)}
            onBlur={() => { const l = tipos.split(',').map((x) => x.trim()).filter(Boolean); if (tiposDe(s.escopo.agentes) !== l.join(', ')) salvarEscopo({ ...s.escopo, agentes: l.length ? l : true }); }} />
        ) : null}
        <label><input type="checkbox" checked={!!s.escopo.jorel} onChange={(e) => salvarEscopo({ ...s.escopo, jorel: e.target.checked })} /> Jorel</label>
      </fieldset>

      <div className="mcp-acoes">
        {s.pendente ? <button className="primario pequeno" disabled={!!ocupado} onClick={() => acao('lig', 'aprovar')}>Aprovar e ligar</button>
          : s.ligado ? <button className="fantasma pequeno" disabled={!!ocupado} onClick={() => acao('lig', 'desligar')}>Desligar</button>
            : <button className="primario pequeno" disabled={!!ocupado} onClick={() => acao('lig', 'ligar')}>Ligar</button>}
        <button className="fantasma pequeno" disabled={!!ocupado || !!s.pendente || !!faltam.length} title={s.pendente ? 'Aprove antes: o teste executa o comando' : faltam.length ? 'Preencha as variáveis' : 'Sobe o servidor e lista as ferramentas'}
          onClick={() => { setTeste(null); acao('teste', 'testar'); }}>{ocupado === 'teste' ? 'Testando…' : 'Testar'}</button>
        <button className={`fantasma pequeno${remover ? ' perigo' : ''}`} onClick={async () => { if (!remover) { setRemover(true); setTimeout(() => setRemover(false), 4000); return; } try { await api('DELETE', `/api/mcp/${s.nome}`); recarregar(); } catch (e: any) { aviso(e.message); } }}>
          {remover ? 'Confirmar remoção' : 'Remover'}
        </button>
      </div>
      {teste ? (
        <div className={`mcp-teste${teste.ok ? '' : ' falhou'}`} role="status">
          {teste.ok ? (<>
            <b>{teste.servidor || s.nome}: {teste.ferramentas?.length} ferramentas · ~{mil(teste.tokens)} tokens de contexto</b>
            <ul>{teste.ferramentas?.slice(0, 30).map((f) => <li key={f.nome}><code>{f.nome}</code> <span>{f.descricao}</span></li>)}</ul>
          </>) : <b>Falhou: {teste.erro}</b>}
        </div>
      ) : null}
    </li>
  );
}

type Item = { fonte: 'registro' | 'plugin'; id: string; titulo: string; descricao: string; versao?: string; fornecedor?: string; selo: string; seloTexto: string; alertas: string[];
  instalavel: boolean; motivo?: string; instrucoes?: string; tipo?: string; comando?: string; variaveis?: { nome: string; descricao: string; secreta: boolean }[]; opcionais?: string[]; avisos?: string[];
  repositorio?: string; site?: string; nomeSugerido?: string; marketplace?: string; servidores?: string[]; comandoInstalar?: string };
type Busca = { itens: Item[]; total: number; truncado?: boolean; aviso?: string };
const SELO: Record<string, string> = { oficial: 'oficial', verificado: 'verificado', comunidade: 'comunidade / não verificado', plugin: 'plugin' };

function Resultado({ i, aoAdicionar }: { i: Item; aoAdicionar: (i: Item) => void }) {
  const [ocupado, setOcupado] = useState(false);
  const doc = i.site || i.repositorio;
  return (
    <li className={`mcp-res selo-${i.selo}`}>
      <div className="mcp-cab">
        <b className="mcp-nome">{i.titulo}</b>
        <span className={`mcp-selo ${i.selo}`}>{SELO[i.selo] || i.selo}</span>
        {i.fonte === 'registro' ? <span className="mcp-origem">{i.tipo === 'remoto' ? 'remoto' : i.tipo === 'pacote' ? 'pacote local' : '—'}{i.versao ? ` · v${i.versao}` : ''}</span> : <span className="mcp-origem">{i.marketplace}</span>}
        {doc ? <a className="mcp-doc" href={doc} target="_blank" rel="noreferrer noopener">documentação</a> : null}
      </div>
      {i.descricao ? <p className="sub mcp-desc">{i.descricao}</p> : null}
      <p className="sub mcp-desc"><i>{i.seloTexto}</i></p>
      {i.alertas.map((a) => <p key={a} className="mcp-alerta" role="note">⚠ {a}</p>)}
      {i.fonte === 'registro' && i.instalavel ? (<>
        <p className="mcp-exec"><span>Executa</span> <code>{i.comando}</code></p>
        <p className="sub mcp-desc">Variáveis a preencher depois: {i.variaveis?.length ? i.variaveis.map((v) => <code key={v.nome}>{v.nome}{v.secreta ? ' (segredo)' : ''} </code>) : 'nenhuma'}</p>
        {i.avisos?.length ? <p className="sub mcp-desc">{i.avisos.join(' · ')}</p> : null}
        <div className="mcp-acoes">
          <button className="primario pequeno" disabled={ocupado} onClick={async () => { setOcupado(true); try { await aoAdicionar(i); } finally { setOcupado(false); } }}>Adicionar (pendente)</button>
          <span className="sub">Nada executa até você aprovar no cartão.</span>
        </div>
      </>) : null}
      {i.fonte === 'registro' && !i.instalavel ? <p className="sub mcp-desc"><b>Não dá para adicionar automaticamente:</b> {i.motivo}. {i.instrucoes}</p> : null}
      {i.fonte === 'plugin' ? (<>
        <p className="sub mcp-desc">Servidores MCP no plugin: {i.servidores?.join(', ')}. Instalado pelo CLI, não por aqui:</p>
        <p className="mcp-exec"><code>{i.comandoInstalar}</code></p>
      </>) : null}
    </li>
  );
}

function Buscar({ aoAdicionar, aviso }: { aoAdicionar: (nome: string) => void; aviso: (t: string) => void }) {
  const [q, setQ] = useState('');
  const [fonte, setFonte] = useState<'registro' | 'plugins'>('registro');
  const [r, setR] = useState<Busca | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [falha, setFalha] = useState('');
  const buscar = async (e: React.FormEvent) => {
    e.preventDefault();
    setBuscando(true); setFalha('');
    try { setR(await api<Busca>('GET', `/api/mcp/catalogo?fonte=${fonte}&q=${encodeURIComponent(q.trim())}`)); }
    catch (er: any) { setFalha(er.message); setR(null); } finally { setBuscando(false); }
  };
  const adicionar = async (i: Item) => {
    try { const j = await api<{ mcp: { nome: string } }>('POST', '/api/mcp/catalogo/adicionar', { id: i.id }); aoAdicionar(j.mcp.nome); }
    catch (er: any) { aviso(er.message); }
  };
  return (
    <section className="mcp-busca" aria-label="Buscar MCP">
      <h2 className="gs-titulo">Buscar MCP</h2>
      <p className="sub">Procura no <b>Registro Oficial de MCP</b> (registry.modelcontextprotocol.io) e nos plugins dos seus marketplaces. Resultados verificados vêm primeiro; o que você adicionar entra <b>pendente</b>, com segredos em branco.
        Conectores do claude.ai: autorize em <b>claude.ai &gt; Settings &gt; Connectors</b> (<a href="https://claude.com/connectors" target="_blank" rel="noreferrer noopener">diretório</a>).</p>
      <form className="mcp-busca-form" onSubmit={buscar} role="search">
        <input aria-label="Buscar MCP" placeholder="ex.: supabase, github, linear" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Onde buscar" value={fonte} onChange={(e) => setFonte(e.target.value as 'registro' | 'plugins')}><option value="registro">Registro oficial</option><option value="plugins">Plugins instalados</option></select>
        <button className="primario pequeno" disabled={buscando || (fonte === 'registro' && !q.trim())}>{buscando ? 'Buscando…' : 'Buscar'}</button>
      </form>
      {falha ? <p className="tr-erro" role="alert">{falha}</p> : null}
      {r ? (r.itens.length ? (<>
        <p className="sub">{r.itens.length} de {r.total}{r.truncado ? '+' : ''} resultado(s).{r.truncado ? ' Refine o termo para ver mais.' : ''}</p>
        <ul className="mcp-lista">{r.itens.map((i) => <Resultado key={`${i.fonte}:${i.id}`} i={i} aoAdicionar={adicionar} />)}</ul>
      </>) : <p className="sub">Nada encontrado{r.aviso ? ` (${r.aviso})` : ''}. Tente outro termo.</p>) : null}
    </section>
  );
}

function Novo({ aoCriar, aviso }: { aoCriar: () => void; aviso: (t: string) => void }) {
  const [f, setF] = useState({ nome: '', tipo: 'stdio', comando: '', args: '', url: '', env: '', descricao: '' });
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    const env: Record<string, string> = {};
    for (const l of f.env.split('\n').map((x) => x.trim()).filter(Boolean)) { const i = l.indexOf('='); if (i > 0) env[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
    const corpo: any = { nome: f.nome.trim(), tipo: f.tipo, descricao: f.descricao };
    if (f.tipo === 'stdio') { corpo.comando = f.comando.trim(); corpo.args = f.args.split('\n').map((x) => x.trim()).filter(Boolean); corpo.env = env; }
    else { corpo.url = f.url.trim(); corpo.headers = env; }
    try { await api('POST', '/api/mcp', corpo); setF({ nome: '', tipo: 'stdio', comando: '', args: '', url: '', env: '', descricao: '' }); aoCriar(); } catch (er: any) { aviso(er.message); }
  };
  return (
    <details className="mcp-novo">
      <summary>Adicionar à mão</summary>
      <form onSubmit={enviar}>
        <p className="sub">Entra <b>pendente</b>: nada executa até você aprovar. Segredos nunca vão aqui: escreva a referência <code>{'${NOME}'}</code> e preencha o valor no cartão depois.</p>
        <label>Nome <input value={f.nome} onChange={(e) => set('nome', e.target.value)} placeholder="github" required /></label>
        <label>Tipo <select value={f.tipo} onChange={(e) => set('tipo', e.target.value)}><option value="stdio">stdio (comando local)</option><option value="http">http (remoto)</option><option value="sse">sse (remoto)</option></select></label>
        {f.tipo === 'stdio' ? (<>
          <label>Comando <input value={f.comando} onChange={(e) => set('comando', e.target.value)} placeholder="npx" /></label>
          <label>Argumentos (um por linha) <textarea rows={3} value={f.args} onChange={(e) => set('args', e.target.value)} placeholder={'-y\n@fornecedor/mcp-server@1.2.3'} /></label>
        </>) : <label>URL <input value={f.url} onChange={(e) => set('url', e.target.value)} placeholder="https://mcp.exemplo.com/mcp" /></label>}
        <label>{f.tipo === 'stdio' ? 'Variáveis de ambiente' : 'Cabeçalhos'} (CHAVE=${'{VARIAVEL}'}, uma por linha)
          <textarea rows={2} value={f.env} onChange={(e) => set('env', e.target.value)} placeholder={f.tipo === 'stdio' ? 'GITHUB_TOKEN=${GITHUB_TOKEN}' : 'Authorization=Bearer ${MEU_TOKEN}'} /></label>
        <label>Descrição <input value={f.descricao} onChange={(e) => set('descricao', e.target.value)} /></label>
        <button className="primario pequeno">Adicionar (pendente)</button>
      </form>
    </details>
  );
}

export function Mcp() {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState('');
  const carregar = useCallback(() => { api<Dados>('GET', '/api/mcp').then((j) => { setD(j); setErro(''); }).catch((e) => setErro(e.message)); }, []);
  useEffect(() => { carregar(); }, [carregar]);

  return (
    <section className="visao mcp-pagina">
      <div className="barra-mini"><button className="fantasma pequeno btn-lateral" title="Mostrar conversas" aria-label="Mostrar conversas">☰</button></div>
      <div className="inicio-centro largo">
        <header className="tr-cab">
          <div>
            <p className="sobre">Integrações</p>
            <h1>MCPs</h1>
            <p className="sub">Servidores MCP que a Taylor, os agentes e o Jorel podem usar. Peça "preciso do MCP oficial de X" à Taylor e ela monta a entrada; você confere o comando e aprova aqui.
              <b> Mudanças valem para conversas novas ou retomadas</b> (a conversa aberta não troca de servidores). Segredos ficam em <code>~/.dev-area/.env</code>; o painel nunca os mostra de volta.</p>
          </div>
        </header>
        {erro ? <p className="tr-erro" role="alert">{erro}</p> : null}
        {!d ? <p className="sub">Carregando…</p> : (<>
          <h2 className="gs-titulo">Do dev-area ({d.servidores.length})</h2>
          {!d.servidores.length ? <p className="sub">Nenhum MCP ainda. Peça à Taylor ou adicione à mão abaixo.</p> : (
            <ul className="mcp-lista">{d.servidores.map((s) => <Cartao key={s.nome} s={s} recarregar={carregar} aviso={setErro} />)}</ul>
          )}
          <Novo aoCriar={carregar} aviso={setErro} />
          <Buscar aviso={setErro} aoAdicionar={(nome) => { carregar(); setTimeout(() => { const el = document.getElementById(`mcp-${nome}`); el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); el?.classList.add('destaque'); }, 400); }} />

          <h2 className="gs-titulo">Do claude.ai e dos plugins (somente leitura)</h2>
          <p className="sub">Autorize ou desative em <b>claude.ai &gt; Settings &gt; Connectors</b>. A Taylor carrega todos eles (cada um pesa no contexto); agentes e Jorel carregam só os do registro acima, no nível de contexto enxuto.</p>
          {d.conectores.length ? <ul className="mcp-externos">{d.conectores.map((c) => <li key={c.nome}><code>{c.nome}</code> <span>{c.status || ''}</span></li>)}</ul>
            : <p className="sub">Aparecem aqui depois que a Taylor abrir uma conversa neste servidor.</p>}

          {d.log.length ? (<>
            <h2 className="gs-titulo">Últimas ações</h2>
            <ul className="mcp-log">{d.log.map((l, i) => <li key={i}><time>{new Date(l.quando).toLocaleString('pt-BR')}</time> <b>{l.acao}</b> {l.nome} <span>{l.detalhe}</span></li>)}</ul>
          </>) : null}
          <p className="sub gs-nota">Arquivo do registro: <code>{d.arquivo}</code> · log resumido (sem segredos): <code>~/.dev-area/app/mcp-log.json</code></p>
        </>)}
      </div>
    </section>
  );
}
