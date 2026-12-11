// "Voltar para aqui": apaga a conversa a partir de uma mensagem do usuário (inclusive), na tela e no contexto do Claude.
//
// Como o Claude esquece: o SDK tem forkSession(sid, { upToMessageId }), que copia o transcript da sessão até uma
// mensagem (inclusive) numa sessão NOVA. Cortamos na entrada da cadeia logo antes da mensagem escolhida e a conversa
// passa a retomar (`resume`) a sessão nova. O transcript original fica intacto em ~/.claude/projects (é o backup),
// não há estado para lembrar entre reinícios (ao contrário de `resumeSessionAt`, que só vale no próximo `query` e
// depende de qual ponta o Claude Code escolhe ao retomar) e nada do formato interno do JSONL é reescrito à mão.
// Custo: o fork troca os uuids (mapeamos os das mensagens que ficam) e não copia os checkpoints de arquivo.

// Índice do evento 'user' com esse uuid na lista de eventos da tela (ou -1).
export function indiceDaMensagem(eventos, uuid) {
  if (!uuid) return -1;
  return eventos.findIndex((e) => e.k === 'user' && e.uuid === uuid);
}

// Corta os eventos locais a partir da mensagem (inclusive).
export function cortarEventos(eventos, uuid) {
  const i = indiceDaMensagem(eventos, uuid);
  if (i < 0) return null;
  return { alvo: eventos[i], mantidos: eventos.slice(0, i), removidos: eventos.slice(i) };
}

// Onde retomar o Claude, dada a cadeia de mensagens do SDK (getSessionMessages com includeSystemMessages):
//  { tipo: 'nova' }               nada antes da mensagem que valha guardar: começa uma sessão do zero
//  { tipo: 'fork', ate, indice }  fork até a entrada `ate` (a última antes da mensagem); `indice` = quantas ficam
//  null                           a mensagem não está na cadeia (ex.: ficou antes de uma compactação)
export function pontoDeRetomada(mensagens, uuid) {
  const i = mensagens.findIndex((m) => m.uuid === uuid);
  if (i < 0) return null;
  const antes = mensagens.slice(0, i);
  if (!antes.some((m) => m.type === 'user' || m.type === 'assistant')) return { tipo: 'nova' };
  return { tipo: 'fork', ate: antes[antes.length - 1].uuid, indice: i };
}

// uuid antigo -> novo depois do fork. O fork copia a cadeia na mesma ordem; se o tamanho não bater,
// casa só os pares com o mesmo tipo e conteúdo, em ordem.
export function mapearUuids(antigas, novas) {
  const mapa = new Map();
  if (antigas.length === novas.length) {
    antigas.forEach((m, i) => mapa.set(m.uuid, novas[i].uuid));
    return mapa;
  }
  const chave = (m) => `${m.type}|${JSON.stringify(m.message ?? null)}`;
  let j = 0;
  for (const m of antigas) {
    const k = chave(m);
    let achou = -1;
    for (let x = j; x < novas.length; x += 1) if (chave(novas[x]) === k) { achou = x; break; }
    if (achou >= 0) { mapa.set(m.uuid, novas[achou].uuid); j = achou + 1; }
  }
  return mapa;
}

// Troca os uuids dos eventos 'user' que ficaram (sem uuid novo, a mensagem perde o "voltar" e o rewind de arquivos).
export function remapearEventos(eventos, mapa) {
  return eventos.map((e) => {
    if (e.k !== 'user' || !e.uuid) return e;
    const novo = mapa.get(e.uuid);
    if (novo) return { ...e, uuid: novo };
    const { uuid, ...resto } = e;
    return resto;
  });
}
