const test = require('node:test');
const assert = require('node:assert/strict');

// criarVoz (tela/lib/voz.ts) com fakes de navegador: conta as chamadas a /api/voz/falar
async function montar(estadoVoz) {
  globalThis.document = { addEventListener() {}, removeEventListener() {} };
  const falas = [];
  globalThis.fetch = async (url, op) => { if (url === '/api/voz/falar') falas.push(JSON.parse(op.body).texto); return new Response('', { status: 500 }); };
  const botao = () => ({ classList: { toggle() {} }, setAttribute() {}, title: '', textContent: '', disabled: false });
  const { criarVoz } = await import('../plugin/app/tela/lib/voz.ts');
  const avisos = [];
  const v = criarVoz({
    entrada: { value: '', dispatchEvent() {} }, enviar() {}, toast: (t) => avisos.push(t),
    api: async () => estadoVoz, botaoMic: botao(), botaoConversa: botao(), botaoLer: botao(),
  });
  await new Promise((r) => setTimeout(r, 10)); // /api/voz respondeu
  v.estado.ler = true;
  return { v, falas, avisos };
}
const espera = () => new Promise((r) => setTimeout(r, 20));

test('tela com Gemini: a resposta inteira do turno vira uma única chamada de voz', async () => {
  const { v, falas } = await montar({ gemini: true, motor: 'gemini' });
  v.aoDelta('Olhei o código. Achei o problema');
  v.aoDelta('Olhei o código. Achei o problema. Vou corrigir.');
  v.aoEvento({ k: 'texto', texto: 'Olhei o código. Achei o problema. Vou corrigir.' });
  v.aoEvento({ k: 'ferramenta', nome: 'Edit' });
  v.aoEvento({ k: 'texto', texto: 'Pronto, **corrigido**.\n---\n- detalhe só na tela.' });
  await espera();
  assert.equal(falas.length, 0, 'nada fala antes do fim do turno');
  v.aoEvento({ k: 'fim', ok: true });
  await espera();
  assert.deepEqual(falas, ['Olhei o código. Achei o problema. Vou corrigir. Pronto, corrigido.']);
  v.destruir();
});

test('tela sem cota do Gemini: volta a falar por trechos e avisa até quando', async () => {
  const { v, falas, avisos } = await montar({ gemini: true, motor: 'piper', piper: true, geminiSemCotaAte: new Date(Date.now() + 3600e3).toISOString() });
  assert.match(avisos.join(' '), /sem cota até \d\d:\d\d/);
  v.aoDelta('Primeira frase. Segunda');
  await espera();
  assert.deepEqual(falas, ['Primeira frase.']);
  v.destruir();
});
