#!/usr/bin/env node
// trocar.mjs '<json>': troca o servidor da tela pela versão nova (chamado pelo servidor antigo, destacado).
// Espera o antigo sair, sobe o novo na mesma porta e confere /api/saude; se o novo não subir, volta o antigo.
import fs from 'node:fs';
import { trocarServidor } from './atualizar.mjs';

const { de, para, porta, pidAntigo, pendente, arqLog } = JSON.parse(process.argv[2] || '{}');
if (!de || !para || !porta || !pidAntigo) { console.error('trocar.mjs: argumentos faltando'); process.exit(2); }
const log = arqLog ? fs.openSync(arqLog, 'a') : 'ignore';
const saude = async () => {
  const r = await fetch(`http://127.0.0.1:${porta}/api/saude`, { signal: AbortSignal.timeout(1500) });
  return r.ok ? r.json() : null;
};
const quando = () => new Date().toISOString();
console.log(`${quando()} trocador: esperando o servidor ${pidAntigo} sair para subir ${para}`);
const r = await trocarServidor({ de, para, porta, pidAntigo, pendente, log, saude });
console.log(r.ok
  ? `${quando()} trocador: tela ${r.versao} no ar (pid ${r.pid})`
  : `${quando()} trocador: a versão nova não subiu; ${r.voltou ? `voltei a anterior (pid ${r.pid})` : 'e a anterior também não'}`);
process.exit(r.ok ? 0 : 1);
