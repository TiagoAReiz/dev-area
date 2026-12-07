// Copia o build standalone do Next para plugin/app/tela-dist/ (standalone + .next/static).
import { cpSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const TELA = join(APP, 'tela');
const RAIZ_STANDALONE = join(TELA, '.next', 'standalone');
// O Next usa plugin/app como raiz do trace (lockfile ali): o app sai em standalone/tela e os módulos em standalone/node_modules.
const STANDALONE = existsSync(join(RAIZ_STANDALONE, 'tela', 'server.js')) ? join(RAIZ_STANDALONE, 'tela') : RAIZ_STANDALONE;
const DIST = join(APP, 'tela-dist');

if (!existsSync(join(RAIZ_STANDALONE, 'node_modules', 'next'))) {
  console.error('standalone não encontrado em tela/.next/standalone: rode o next build antes');
  process.exit(1);
}
rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
cpSync(join(RAIZ_STANDALONE, 'node_modules'), join(DIST, 'node_modules'), { recursive: true });
cpSync(STANDALONE, DIST, { recursive: true });
cpSync(join(TELA, '.next', 'static'), join(DIST, '.next', 'static'), { recursive: true });
// O Next puxa sharp (nativo por plataforma) mesmo com images.unoptimized; o CI builda em Linux e o usuário roda em outro SO.
for (const alvo of ['sharp', '@img', '@anthropic-ai']) rmSync(join(DIST, 'node_modules', alvo), { recursive: true, force: true });
if (existsSync(join(TELA, 'public'))) cpSync(join(TELA, 'public'), join(DIST, 'public'), { recursive: true });
if (!existsSync(join(DIST, '.next', 'required-server-files.json'))) {
  console.error('required-server-files.json ausente em tela-dist/.next');
  process.exit(1);
}
console.log('tela-dist pronto');
