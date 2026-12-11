'use strict';
// Cliente da API do dev-area para a extensão: trechos do Jorel (GET /api/jorel/trechos), eventos ao vivo (SSE /api/eventos) e envio de
// mensagem. Fala só com 127.0.0.1/localhost, com o cookie devarea_<porta>=<token> lido do arquivo local; o token nunca é logado.
const { resolverUrl, lerToken, arquivoDoToken, cabecalhoCookie } = require('./config');

const ESPERA_MIN = 1000;
const ESPERA_MAX = 15000;
const SONDA_MS = 20000;

class ClienteJorel {
  // lerCfg: () => ({ url, tokenArquivo }); aoEstado(estado), aoDados({ jorel, trechos })
  constructor({ lerCfg, aoEstado, aoDados, env = process.env, fetchImpl }) {
    this.lerCfg = lerCfg; this.aoEstado = aoEstado; this.aoDados = aoDados; this.env = env;
    this.fetch = fetchImpl || ((...a) => fetch(...a));
    this.parado = true; this.abort = null; this.timer = null; this.sonda = null; this.espera = ESPERA_MIN; this.jorel = null;
    this.estado = { status: 'desconectado', motivo: '' };
  }

  definir(status, motivo = '') {
    if (this.estado.status === status && this.estado.motivo === motivo) return;
    this.estado = { status, motivo };
    this.aoEstado(this.estado);
  }

  // { base, cabecalhos } ou lança Error (config inválida, sem token)
  conexao() {
    const cfg = this.lerCfg();
    const r = resolverUrl(cfg, this.env);
    const token = lerToken(arquivoDoToken(cfg, this.env));
    return { base: r.base, cabecalhos: { cookie: cabecalhoCookie(r, token) } };
  }

  async pedir(caminho, opcoes = {}) {
    const c = this.conexao();
    const res = await this.fetch(`${c.base}${caminho}`, { ...opcoes, headers: { ...c.cabecalhos, ...(opcoes.headers || {}) } });
    if (res.status === 401) throw new Error('o dev-area recusou o token (reabra a tela do dev-area uma vez)');
    return res;
  }

  async atualizar() {
    const res = await this.pedir('/api/jorel/trechos', { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`dev-area respondeu ${res.status}`);
    const d = await res.json();
    this.jorel = d.jorel || null;
    this.aoDados({ jorel: this.jorel, trechos: d.trechos || [] });
    this.definir(this.jorel ? 'conectado' : 'sem-jorel');
  }

  iniciar() {
    if (!this.parado) return;
    this.parado = false;
    this.ciclo();
  }

  parar() {
    this.parado = true;
    clearTimeout(this.timer); clearTimeout(this.debounce); clearInterval(this.sonda);
    this.abort?.abort();
  }

  reconectar() {
    if (this.parado) return this.iniciar();
    this.abort?.abort();
    clearTimeout(this.timer);
    this.espera = ESPERA_MIN;
    this.ciclo();
  }

  async ciclo() {
    if (this.parado) return;
    const ctl = new AbortController();
    this.abort = ctl;
    try {
      await this.atualizar();
      this.espera = ESPERA_MIN;
      await this.escutar(ctl.signal);
    } catch (e) {
      if (ctl.signal.aborted) return;
      this.definir('desconectado', e instanceof Error ? e.message : String(e));
    }
    if (this.parado || ctl.signal.aborted) return;
    this.timer = setTimeout(() => this.ciclo(), this.espera);
    this.espera = Math.min(ESPERA_MAX, this.espera * 2);
  }

  // lê o SSE até cair; atualiza (com debounce) quando algo do Jorel muda. Sonda de tempos em tempos para notar um Jorel que acabou de chegar.
  async escutar(signal) {
    const res = await this.pedir('/api/eventos', { signal });
    if (!res.ok || !res.body) throw new Error(`/api/eventos respondeu ${res.status}`);
    this.sonda = setInterval(() => this.atualizar().catch(() => {}), SONDA_MS);
    const dec = new TextDecoder();
    let resto = '';
    try {
      for await (const pedaco of res.body) {
        resto += dec.decode(pedaco, { stream: true });
        let i;
        while ((i = resto.indexOf('\n\n')) >= 0) {
          const bloco = resto.slice(0, i); resto = resto.slice(i + 2);
          this.aoBloco(bloco);
        }
      }
    } finally { clearInterval(this.sonda); }
    throw new Error('conexão com o dev-area caiu');
  }

  aoBloco(bloco) {
    const linha = bloco.split('\n').find((l) => l.startsWith('data:'));
    if (!linha) return;
    let m; try { m = JSON.parse(linha.slice(5)); } catch { return; }
    if (!relevante(m, this.jorel?.id)) return;
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.atualizar().catch(() => {}), 250);
  }

  async enviar(texto) {
    if (!this.jorel) throw new Error('Jorel ausente: chame o Jorel pela tela do dev-area');
    const res = await this.pedir(`/api/sessoes/${this.jorel.id}/mensagens`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto }), signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`dev-area respondeu ${res.status} ao enviar a mensagem`);
  }
}

// evento { sid, ev }: interessa se é da sessão do Jorel e muda trechos/ciclo (ou se ainda não há Jorel e algo de sessão mudou)
function relevante(m, idJorel) {
  const k = m?.ev?.k;
  if (!k) return false;
  if (idJorel) return m.sid === idJorel && (k === 'trecho' || k === 'texto' || k === 'fim' || k === 'cortou' || k === 'meta');
  return k === 'meta' || k === 'sessao';
}

module.exports = { ClienteJorel, relevante };
