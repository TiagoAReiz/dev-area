// Passagem de bastão por voz (Taylor <-> Jorel): função pura, testada em tests/passagem.test.cjs.
// Reconhece o comando na transcrição ("passa pro Jorel", "chama o Jorel", "Jorel", "volta pra Taylor"...) com as variações e os
// erros de transcrição mais comuns. Só frases curtas contam: uma frase longa que cita o Jorel ("pergunta pro Jorel se...") não troca ninguém.
export type Personagem = 'taylor' | 'jorel';
export type Passagem = { para: Personagem };

const MAX_PALAVRAS = 9;
const normalizar = (s: unknown): string => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

// como o reconhecimento costuma escrever o nome
const JOREL = new Set(['jorel', 'jorell', 'jorele', 'jorrel', 'jorelzinho', 'jhorel', 'jorew', 'jurel', 'gorel', 'xorel', 'jorelo', 'joel', 'jorell']);
const TAYLOR = new Set(['taylor', 'taylo', 'tayler', 'tailor', 'teilor', 'teiler', 'teylor', 'taylar', 'tailer', 'taila']);
// "Jorge"/"Joel" só valem dentro de um comando explícito (verbo + pra + nome), nunca sozinhos: são nomes de gente de verdade
const JOREL_SO_COM_VERBO = new Set(['jorge']);

// verbos de passar a vez / chamar
const VERBOS = ['passa', 'passe', 'passar', 'passo', 'passando', 'chama', 'chame', 'chamar', 'chamo', 'liga', 'ligue', 'fala', 'falar', 'fale', 'manda', 'mande',
  'volta', 'voltar', 'volte', 'vai', 'vá', 'va', 'joga', 'jogue', 'bota', 'coloca', 'devolve', 'devolva', 'troca', 'troque', 'transfere', 'quero', 'preciso', 'cadê', 'cade', 'cadela'];
const VERBO = new Set(VERBOS.map((v) => normalizar(v)));
// saudações antes do nome: "oi Jorel", "e aí Jorel"
const SAUDACAO = new Set(['oi', 'ola', 'ei', 'ey', 'e', 'ai', 'hey', 'fala', 'opa', 'eae', 'eai', 'bom', 'dia', 'boa', 'tarde', 'noite', 'alo', 'ola']);
const LIGACAO = new Set(['pra', 'para', 'pro', 'pa', 'a', 'o', 'ao', 'com', 'o', 'a', 'vez', 'bastao', 'agora', 'por', 'favor', 'me', 'te', 'a', 'de', 'volta', 'que', 'um', 'minutinho']);

const ehJorel = (w: string): boolean => JOREL.has(w);
const ehTaylor = (w: string): boolean => TAYLOR.has(w);

export function reconhecerPassagem(texto: unknown, atual: Personagem = 'taylor'): Passagem | null {
  const t = normalizar(texto);
  if (!t) return null;
  // "tai lor" / "tay lor" separados pelo reconhecimento
  const ps = t.replace(/\b(tai|tay|tei) lor\b/g, 'taylor').replace(/\bjo rel\b/g, 'jorel').split(' ');
  if (ps.length > MAX_PALAVRAS) return null;
  const temJorel = ps.some((w) => ehJorel(w) || JOREL_SO_COM_VERBO.has(w));
  const temTaylor = ps.some(ehTaylor);
  const temVerbo = ps.some((w) => VERBO.has(w));
  const resto = (extras: (w: string) => boolean) => ps.every((w) => extras(w));

  // ---- de volta para a Taylor: só faz sentido com o Jorel; precisa de verbo ("volta pra Taylor", "Jorel, passa pra Taylor")
  if (temTaylor && !temJorel || (temTaylor && temJorel && temVerbo)) {
    if (atual === 'jorel' && temVerbo) {
      // "Jorel, passa pra Taylor" / "valeu Jorel, volta pra Taylor" / "chama a Taylor"
      const ordem = ps.findIndex((w) => ehTaylor(w));
      const ordemJorel = ps.findIndex((w) => ehJorel(w));
      // "passa pro Jorel, Taylor" (chamando a Taylor de volta ao Jorel) não: se o Jorel vem depois de um verbo de passar, é ida
      if (!(ordemJorel > -1 && ordemJorel < ordem && !ps.slice(ordemJorel + 1, ordem).some((w) => VERBO.has(w)) && ps.slice(0, ordemJorel).some((w) => VERBO.has(w)))) return { para: 'taylor' };
    }
    if (atual === 'taylor') return null; // já está com ela
    return null;
  }

  // ---- ida para o Jorel
  if (temJorel) {
    if (atual === 'jorel') return null; // já está com ele ("Jorel" aqui é só chamar a atenção)
    const soJorel = ps.filter((w) => ehJorel(w));
    // só o nome (com saudação): "Jorel", "oi Jorel", "e aí Jorel"
    if (soJorel.length && resto((w) => ehJorel(w) || SAUDACAO.has(w) || w === 'o')) return { para: 'jorel' };
    // verbo + (pra|com|o) + Jorel: "passa pro Jorel", "chama o Jorel", "quero falar com o Jorel", "me passa o Jorel", "joga pro Jorel"
    if (temVerbo && ps.some((w) => ehJorel(w) || JOREL_SO_COM_VERBO.has(w))) {
      // o nome precisa vir depois do verbo e a frase só pode ter palavras de ligação/pedido: não é "pergunta pro Jorel se..."
      const iNome = ps.findIndex((w) => ehJorel(w) || JOREL_SO_COM_VERBO.has(w));
      const iVerbo = ps.findIndex((w) => VERBO.has(w));
      const outras = ps.filter((w, i) => i !== iNome && !VERBO.has(w) && !LIGACAO.has(w) && !SAUDACAO.has(w));
      if (iVerbo < iNome && outras.length === 0) return { para: 'jorel' };
    }
  }
  return null;
}

// Alguém só chamando o personagem pelo nome (ex.: "Jorel" dentro da conversa com ele): serve para acordar o microfone, não para trocar
export function soChamaJorel(texto: unknown): boolean {
  const ps = normalizar(texto).split(' ').filter(Boolean);
  return ps.length > 0 && ps.length <= 3 && ps.every((w) => ehJorel(w) || w === 'o');
}
