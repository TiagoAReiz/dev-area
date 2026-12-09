// Ponte falsa para os testes do pc.mjs: mesmo protocolo da ponte real (uma linha JSON por requisição e por resposta).
import readline from 'node:readline';

const saida = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
saida({ pronto: true });

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (l) => {
  let m;
  try { m = JSON.parse(l); } catch { saida({ id: null, ok: false, erro: 'JSON inválido' }); return; }
  const { id, cmd } = m;
  if (cmd === 'ping') saida({ id, ok: true, r: 'pong' });
  else if (cmd === 'eco') { process.stdout.write('ruído que não é JSON\n'); saida({ id, ok: true, r: { ...m, pid: process.pid } }); }
  else if (cmd === 'erro') saida({ id, ok: false, erro: m.msg || 'falhou' });
  else if (cmd === 'demora') setTimeout(() => saida({ id, ok: true, r: m.ms }), m.ms || 0);
  else if (cmd === 'morrer') process.exit(1);
  else saida({ id, ok: false, erro: `comando desconhecido: ${cmd}` });
});
rl.on('close', () => process.exit(0));
