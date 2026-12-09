// Motor falso da Taylor para os testes do voz.mjs: mesmo protocolo do taylor.py; "falar" grava um WAV pequeno em `arquivo`.
// Se a primeira frase for "erro", responde com erro.
import fs from 'node:fs';
import readline from 'node:readline';

const saida = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);

export function wavPequeno() {
  const dados = Buffer.alloc(480); // 10 ms de silêncio, 24 kHz mono 16-bit
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + dados.length, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(dados.length, 40);
  return Buffer.concat([h, dados]);
}

saida({ pronto: true });
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (l) => {
  let m;
  try { m = JSON.parse(l); } catch { saida({ id: null, ok: false, erro: 'JSON inválido' }); return; }
  const { id, cmd } = m;
  if (cmd === 'ping') saida({ id, ok: true, r: 'pong' });
  else if (cmd === 'falar') {
    if (m.frases?.[0] === 'erro') { saida({ id, ok: false, erro: 'falhou' }); return; }
    fs.writeFileSync(m.arquivo, wavPequeno());
    saida({ id, ok: true, r: { arquivo: m.arquivo, duracao: 0.01 } });
  } else saida({ id, ok: false, erro: `comando desconhecido: ${cmd}` });
});
rl.on('close', () => process.exit(0));
