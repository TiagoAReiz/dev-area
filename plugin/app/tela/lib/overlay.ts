// Overlay do Jorel (/jorel/overlay, hospedada pela app de desktop overlay-jorel/): regras puras de quando o conteúdo aparece e
// some, do indicador discreto e da janela inteira (tests/overlay-jorel.test.cjs). Quem executa é o componente Overlay.
export type ModoIndicador = 'ativo' | 'sempre' | 'nunca';
export type ConfigOverlay = { sumirSeg: number; indicador: ModoIndicador };
export const CONFIG_OVERLAY_PADRAO: ConfigOverlay = { sumirSeg: 25, indicador: 'ativo' };

export type EstadoConteudo = {
  visivel: boolean; // o cartão (trecho/lista) está na tela
  fixado: boolean; // "fixar": não some sozinho
  mouseDentro: boolean; // o mouse está sobre o cartão: não some enquanto ele lê/rola
  ultimaAtividade: number; // ms: chegou algo novo, o mouse saiu ou houve clique
};
export const conteudoInicial = (): EstadoConteudo => ({ visivel: false, fixado: false, mouseDentro: false, ultimaAtividade: 0 });

// Chegou trecho/lista nova: aparece e o relógio recomeça.
export const aoConteudoNovo = (e: EstadoConteudo, agora: number): EstadoConteudo => ({ ...e, visivel: true, ultimaAtividade: agora });
// Mouse entrou/saiu: saindo, o relógio recomeça (dá tempo de voltar).
export const aoMouse = (e: EstadoConteudo, dentro: boolean, agora: number): EstadoConteudo => ({ ...e, mouseDentro: dentro, ultimaAtividade: dentro ? e.ultimaAtividade : agora });
export const aoFixar = (e: EstadoConteudo, fixado: boolean, agora: number): EstadoConteudo => ({ ...e, fixado, ultimaAtividade: agora });
// "dispensar" (botão, atalho ou bandeja): some na hora e solta o fixar.
export const aoDispensar = (e: EstadoConteudo): EstadoConteudo => ({ ...e, visivel: false, fixado: false, mouseDentro: false });
// "mostrar" pela bandeja/atalho: volta o último conteúdo.
export const aoMostrar = (e: EstadoConteudo, agora: number): EstadoConteudo => ({ ...e, visivel: true, ultimaAtividade: agora });

// Some sozinho depois de `sumirSeg` sem atividade (0 = nunca), a não ser fixado ou com o mouse em cima.
export function deveSumir(e: EstadoConteudo, agora: number, sumirSeg: number): boolean {
  if (!e.visivel || e.fixado || e.mouseDentro || !(sumirSeg > 0)) return false;
  return agora - e.ultimaAtividade >= sumirSeg * 1000;
}

export type EstadoJorelOverlay = { conversa: boolean; ouvindo: boolean; falando: boolean; trabalhando: boolean };
export type EstadoIndicador = 'ouvindo' | 'pensando' | 'falando' | 'ocioso';
export function estadoDoIndicador(v: EstadoJorelOverlay): EstadoIndicador {
  if (v.falando) return 'falando';
  if (v.trabalhando) return 'pensando';
  if (v.ouvindo) return 'ouvindo';
  return 'ocioso';
}
// 'ativo': só com a conversa por voz ligada ou o Jorel trabalhando; 'sempre': até ocioso; 'nunca': nada.
export function indicadorVisivel(modo: ModoIndicador, v: EstadoJorelOverlay): boolean {
  if (modo === 'nunca') return false;
  if (modo === 'sempre') return true;
  return v.conversa || v.trabalhando || v.falando;
}
// A janela da overlay só fica de pé (por cima, transparente) se há algo para ver; sem nada ela se esconde.
export const janelaVisivel = (conteudo: boolean, indicador: boolean): boolean => conteudo || indicador;

// Chave do conteúdo mais novo (trecho ou a parte "só na tela" da última resposta): mudou = conteúdo novo.
export function chaveDoConteudo(ultimoTrechoId: string | null, telaDaResposta: { chave: string; texto: string } | null): string {
  return [ultimoTrechoId || '', telaDaResposta?.texto ? telaDaResposta.chave : ''].join('|');
}

export function lerConfigOverlay(c: any): ConfigOverlay {
  const n = Number(c?.sumirSeg);
  const indicador: ModoIndicador = ['ativo', 'sempre', 'nunca'].includes(c?.indicador) ? c.indicador : CONFIG_OVERLAY_PADRAO.indicador;
  return { sumirSeg: Number.isFinite(n) && n >= 0 ? Math.min(n, 3600) : CONFIG_OVERLAY_PADRAO.sumirSeg, indicador };
}

// Diff lado a lado: linhas iguais nos dois lados; um bloco que saiu (-) seguido do que entrou (+) vira pares na mesma linha.
// Entrada: a saída de diffLinhas (lib/trechos.ts). n = número da linha em cada lado (contando de `linha`).
export type LadoDiff = { n: number; s: string } | null;
export type LinhaLadoALado = { t: 'igual' | 'mudou' | 'saiu' | 'entrou'; esq: LadoDiff; dir: LadoDiff };
export function linhasLadoALado(diff: { t: ' ' | '+' | '-'; s: string }[], linha = 1): LinhaLadoALado[] {
  const saida: LinhaLadoALado[] = [];
  let a = linha; let b = linha; let i = 0;
  while (i < diff.length) {
    if (diff[i].t === ' ') { saida.push({ t: 'igual', esq: { n: a++, s: diff[i].s }, dir: { n: b++, s: diff[i].s } }); i++; continue; }
    const menos: string[] = []; const mais: string[] = [];
    while (i < diff.length && diff[i].t === '-') menos.push(diff[i++].s);
    while (i < diff.length && diff[i].t === '+') mais.push(diff[i++].s);
    for (let k = 0; k < Math.max(menos.length, mais.length); k++) {
      const esq = k < menos.length ? { n: a++, s: menos[k] } : null;
      const dir = k < mais.length ? { n: b++, s: mais[k] } : null;
      saida.push({ t: esq && dir ? 'mudou' : esq ? 'saiu' : 'entrou', esq, dir });
    }
  }
  return saida;
}
