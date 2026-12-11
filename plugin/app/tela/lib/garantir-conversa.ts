// "escuta" / "Taylor" / "Olá Taylor": garante que a conversa por voz está totalmente ativa. Função pura: dado o estado
// da voz, diz o que fazer (quem executa é criarVoz). Nunca vira mensagem: o nome sozinho só mexe na voz.
export type EntradaGarantir = {
  conversa: boolean; travada: boolean; ouvindo: boolean; falando: boolean;
  audioLiberado: boolean; // o navegador deixaria tocar som agora, sem um toque?
  exigeGesto: boolean; // iOS: o som só libera depois de um toque
};
export type PlanoGarantir = {
  ligar: boolean; // conversa desligada: liga (como o botão de conversa por voz)
  destravar: boolean; // "trava" ativa: solta
  calar: boolean; // ela está falando (ou fila pendente): interrompe e passa a ouvir
  ouvir: boolean; // microfone fechado: reabre
  liberarAudio: boolean; // tenta liberar o áudio (dentro de um toque funciona; fora, é inofensivo)
  pedirToque: boolean; // iOS sem áudio liberado: mostra "toque para falar" em vez de falhar calado
};
export function planoGarantirConversa(e: EntradaGarantir): PlanoGarantir {
  return {
    ligar: !e.conversa,
    destravar: e.travada,
    calar: e.falando,
    ouvir: !e.ouvindo || e.travada || e.falando || !e.conversa,
    liberarAudio: !e.audioLiberado,
    pedirToque: !e.audioLiberado && e.exigeGesto,
  };
}
