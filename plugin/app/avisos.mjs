// Aviso antes de estourar a janela de 5 h: limiares configuráveis (padrão 70% e 90%), dedupe por ciclo da janela
// e o teto de pct acima do qual agente pesado (opus) pede confirmação. Funções puras: quem chama persiste o estado.
export const LIMIARES_PADRAO = { aviso: 70, critico: 90 };
export const TETO_OPUS_PADRAO = 90;

const ORDEM = { '': 0, aviso: 1, critico: 2 };

// config do usuário -> limiares válidos (aviso < critico, 1..100); inválido cai no padrão
export function limiares(cfg) {
  let aviso = Number(cfg?.aviso); let critico = Number(cfg?.critico);
  if (!(aviso >= 1 && aviso <= 100)) aviso = LIMIARES_PADRAO.aviso;
  if (!(critico >= 1 && critico <= 100)) critico = LIMIARES_PADRAO.critico;
  if (aviso >= critico) { aviso = LIMIARES_PADRAO.aviso; critico = LIMIARES_PADRAO.critico; }
  return { aviso, critico };
}

export function nivelDoPct(pct, lim = LIMIARES_PADRAO) {
  const p = Number(pct);
  if (!Number.isFinite(p)) return '';
  return p >= lim.critico ? 'critico' : p >= lim.aviso ? 'aviso' : '';
}

// A janela de 5 h entre as janelas do /api/uso (tipo 'five_hour' ou 'session', ou rótulo "Sessão (5 h)")
export function janelaCincoHoras(janelas) {
  return (janelas || []).find((j) => /^(five_hour|session)$/.test(j.tipo || '') || /5 h/.test(j.rotulo || '')) || null;
}

// Decide se avisa agora. `estado` = { nivel, ciclo } do último aviso dado. Só sobe de nível dentro do mesmo ciclo da
// janela (o reset muda o `reseta`); ao voltar abaixo do limiar de aviso ou trocar de ciclo, o estado zera e avisa de novo depois.
// Devolve { avisar: nivel|null, estado }.
export function decidirAviso(estado, { pct, reseta }, lim = LIMIARES_PADRAO) {
  const nivel = nivelDoPct(pct, lim);
  const ciclo = reseta ? Math.round(Number(reseta) / (10 * 60_000)) : null; // tolera variação de segundos no reset
  let ant = estado && typeof estado === 'object' ? { nivel: estado.nivel || '', ciclo: estado.ciclo ?? null } : { nivel: '', ciclo: null };
  if (ant.ciclo != null && ciclo != null && ant.ciclo !== ciclo) ant = { nivel: '', ciclo: null };
  if (!nivel) return { avisar: null, estado: { nivel: '', ciclo } };
  if (ORDEM[nivel] > ORDEM[ant.nivel]) return { avisar: nivel, estado: { nivel, ciclo } };
  return { avisar: null, estado: { nivel: ant.nivel, ciclo } };
}

export function horaCurta(ms) {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

// textos do aviso: tela/push (com número) e fala da Taylor (curta, sem símbolos)
export function textosDoAviso(nivel, pct, reseta) {
  const n = Math.round(Number(pct) || 0);
  const volta = reseta ? `reseta às ${horaCurta(reseta)}` : '';
  const critico = nivel === 'critico';
  return {
    titulo: critico ? 'Janela de 5 h quase no fim' : 'Janela de 5 h passando do aviso',
    corpo: `${n}% usado${volta ? `, ${volta}` : ''}`,
    fala: critico
      ? `Atenção: a janela de cinco horas está em ${n} por cento${volta ? `, ${volta}` : ''}. Vou pedir sua confirmação antes de iniciar agentes pesados.`
      : `Aviso: a janela de cinco horas já está em ${n} por cento${volta ? `, ${volta}` : ''}.`,
  };
}

// Agente pesado (opus) precisa de confirmação com a janela de 5 h no teto ou acima?
export function opusPedeConfirmacao(pct, teto = TETO_OPUS_PADRAO) {
  const p = Number(pct); const t = Number(teto);
  if (!Number.isFinite(p) || !(t > 0 && t <= 100)) return false;
  return p >= t;
}
