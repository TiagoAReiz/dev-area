// Servidor ISOLADO da tela para testar a overlay sem gastar turno do Jorel nem tocar na tela real (4848).
// Uso: node scripts/servidor-teste.mjs [porta=4871] [pasta-do-projeto]
//   - DEV_AREA_HOME vira uma pasta temporária (token, sessões e config de teste); nunca a ~/.dev-area real.
//   - cria uma conversa principal e um Jorel na pasta dada (padrão: uma pasta de exemplo com src/soma.ts).
//   - cada linha JSON acrescentada em <home>/comandos.jsonl vira um evento do Jorel, como se ele tivesse chamado
//     jorel_mostrar: {"k":"trecho","arquivo":"src/soma.ts","linha":1,"antes":"...","depois":"..."}
//     ou uma resposta: {"k":"texto","texto":"falado\n---\n- item 1\n- item 2"}
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const porta = Number(process.argv[2] || 4871);
if (porta === 4848) { console.error('Use outra porta: a 4848 é a tela real.'); process.exit(1); }
const home = path.join(os.tmpdir(), `overlay-jorel-teste-${porta}`);
fs.mkdirSync(path.join(home, 'app'), { recursive: true });
let pasta = process.argv[3];
if (!pasta) {
  pasta = path.join(home, 'projeto');
  fs.mkdirSync(path.join(pasta, 'src'), { recursive: true });
  fs.writeFileSync(path.join(pasta, 'src', 'soma.ts'), 'export function soma(a: number, b: number) {\n  var total = a + b;\n  return total;\n}\n');
}
process.env.DEV_AREA_HOME = home;
process.env.DEV_AREA_PORTA = String(porta);
process.env.DEV_AREA_DADOS = path.join(home, 'dados');
await import(pathToFileURL(path.join(AQUI, '..', '..', 'plugin', 'app', 'server.mjs')).href);

const n = globalThis.__devarea;
let principal = n.sessoes.principal();
if (!principal) { principal = await n.sessoes.criar({ pasta, titulo: 'Taylor (teste)' }); n.sessoes.marcarPrincipal(principal.meta.id); }
let j = n.sessoes.jorelAtivo();
if (!j) j = await n.sessoes.criarJorel({ pasta });
console.log(`home de teste: ${home}\nJorel ${j.meta.id} em ${j.meta.pasta}\ncomandos: ${path.join(home, 'comandos.jsonl')}`);

const arq = path.join(home, 'comandos.jsonl');
fs.writeFileSync(arq, '');
let lidos = 0;
setInterval(() => {
  const linhas = fs.readFileSync(arq, 'utf8').split('\n').filter(Boolean);
  for (; lidos < linhas.length; lidos++) {
    try {
      const ev = JSON.parse(linhas[lidos]);
      const alvo = n.sessoes.jorelAtivo();
      if (!alvo) continue;
      if (ev.k === 'trecho') ev.id ||= crypto.randomBytes(4).toString('hex');
      alvo.registrar(ev);
      console.log('evento:', ev.k);
    } catch (e) { console.error('linha inválida:', e.message); }
  }
}, 300);
