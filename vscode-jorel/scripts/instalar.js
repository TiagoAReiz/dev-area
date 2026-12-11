'use strict';
// Instala o .vsix gerado no VS Code local: code --install-extension jorel.vsix --force
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const vsix = path.resolve(process.argv[2] || path.join(__dirname, '..', 'jorel.vsix'));
if (!fs.existsSync(vsix)) { console.error(`não achei ${vsix}: rode "npm run vsix" antes`); process.exit(1); }
const r = spawnSync('code', ['--install-extension', vsix, '--force'], { stdio: 'inherit', shell: process.platform === 'win32' });
if (r.error || r.status !== 0) { console.error('não consegui rodar "code": instale pelo VS Code (Extensões → ⋯ → Instalar do VSIX…) ou ponha o "code" no PATH'); process.exit(1); }
console.log('Jorel instalado. Recarregue a janela do VS Code (Ctrl+Shift+P → "Developer: Reload Window").');
