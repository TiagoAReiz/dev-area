// Ouvinte falso da Taylor: mesmo protocolo do ouvinte.py. Argumentos: eventos a emitir (ex.: despertar nome parar),
// "lixo" imprime uma linha que não é JSON, "morrer" sai com 1 depois de emitir.
saida({ pronto: true });
function saida(o) { process.stdout.write(`${JSON.stringify(o)}\n`); }
let morrer = false;
for (const a of process.argv.slice(2)) {
  if (a === 'lixo') process.stdout.write('isto não é json\n');
  else if (a === 'morrer') morrer = true;
  else saida({ evento: a });
}
if (morrer) setTimeout(() => process.exit(1), 50);
else setInterval(() => {}, 1000);
