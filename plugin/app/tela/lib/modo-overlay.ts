// A página /jorel/overlay roda dentro da app de desktop (overlay-jorel/). Ali a voz é só do Jorel: o ouvinte "Taylor" do PC, o
// deep link de despertar e a passagem de bastão por voz não podem navegar a janela para outra conversa. Quem liga é a página.
let ativo = false;
export const ligarModoOverlay = () => { ativo = true; };
export const ehOverlay = (): boolean => ativo;
