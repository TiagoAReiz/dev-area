#!/usr/bin/env node
// atualizar.mjs [--agora] [--verificar]: atualiza o dev-area (marketplace + plugin) e, se a tela estiver aberta,
// reinicia a tela na versão nova (a conversa de onde veio o pedido volta sozinha).
//   --verificar  só mostra se há versão nova
//   --agora      na tela: recusa se houver conversa ocupada (padrão: reinicia quando todas ficarem livres)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pluginInstalado, rodarAtualizador, compararVersoes } from '../atualizar.mjs';

const AREA = process.env.DEV_AREA_HOME || path.join(os.homedir(), '.dev-area');
const PORTA = process.env.DEV_AREA_PORTA || 4848;
const BASE = `http://127.0.0.1:${PORTA}`;
const args = new Set(process.argv.slice(2));
const naTela = process.env.DEV_AREA_TELA === '1';
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const INSTRUCAO_TERMINAL = 'Nesta sessão do terminal: digite /reload-plugins para carregar a versão nova (ou saia e rode `claude --continue`, que volta nesta mesma conversa).';

let token = '';
try { token = fs.readFileSync(path.join(AREA, 'app', 'token'), 'utf8').trim(); } catch { /* sem tela instalada */ }
const H = { cookie: `devarea_${PORTA}=${token}`, 'content-type': 'application/json' };
async function chamar(metodo, rota, corpo) {
  const r = await fetch(`${BASE}${rota}`, { method: metodo, headers: H, body: corpo ? JSON.stringify(corpo) : undefined, signal: AbortSignal.timeout(15000) });
  return { status: r.status, j: await r.json().catch(() => ({})) };
}
async function tela() {
  try { const r = await fetch(`${BASE}/api/saude`, { signal: AbortSignal.timeout(1500) }); return r.ok ? r.json() : null; } catch { return null; }
}

const s = token ? await tela() : null;
let api = null;
if (s) {
  const r = await chamar('GET', '/api/atualizar?verificar').catch(() => null);
  if (r?.status === 200) api = r.j.atualizacao;
}

// ---- tela aberta e com atualização rápida: ela faz tudo ----
if (api) {
  console.log(`Tela rodando ${api.atual}. Versão mais nova encontrada: ${api.disponivel || 'não consegui verificar'}.`);
  if (args.has('--verificar')) process.exit(0);
  const { status, j } = await chamar('POST', '/api/atualizar', { quandoLivre: !args.has('--agora'), conversa: process.env.DEV_AREA_CONVERSA || null });
  if (status !== 200) { console.log(j.erro || `erro ${status}`); process.exit(1); }
  let at = j.atualizacao;
  for (let i = 0; i < 360 && ['baixando', 'preparando'].includes(at.fase); i++) {
    await dormir(1000);
    const r = await chamar('GET', '/api/atualizar').catch(() => null);
    if (!r) break; // a tela já está reiniciando
    at = r.j.atualizacao;
  }
  if (at.fase === 'erro') { console.log(at.erro); process.exit(1); }
  if (at.fase === 'ocioso') console.log(at.mensagem || 'Nada para atualizar.');
  else if (at.fase === 'esperando-livre') {
    console.log(`Versão ${at.para} baixada e pronta.`);
    console.log(naTela
      ? 'A tela reinicia nela assim que esta resposta terminar (e as outras conversas estiverem livres). Esta conversa volta sozinha em segundos, já na versão nova: termine a resposta agora, sem rodar mais nada.'
      : `A tela reinicia nela quando as conversas ficarem livres: ${(at.ocupadas || []).map((o) => `"${o.titulo}" (${o.motivo})`).join(', ')}.`);
  } else console.log(`A tela está reiniciando na versão ${at.para || 'nova'}; volta em segundos.`);
  if (!naTela && at.fase !== 'ocioso') console.log(INSTRUCAO_TERMINAL);
  process.exit(0);
}

// ---- sem tela (ou tela de uma versão antiga): atualiza direto ----
const antes = pluginInstalado();
if (args.has('--verificar')) { console.log(`Instalado: ${antes?.versao || 'não encontrado'}.`); process.exit(0); }
console.log('Atualizando o dev-area (claude plugin marketplace update + claude plugin update)…');
const r = await rodarAtualizador();
if (!r.ok) { console.log(`A atualização falhou.\n${r.saida}`); process.exit(1); }
const depois = pluginInstalado();
const mudou = antes?.versao && depois?.versao && compararVersoes(depois.versao, antes.versao) > 0;
console.log(mudou ? `Atualizado: ${antes.versao} → ${depois.versao}.` : `Já está na versão mais nova (${depois?.versao || antes?.versao || '?'}).`);
if (s) console.log(`A tela aberta (${s.versao}) é de uma versão sem atualização rápida: feche a janela e abra de novo pelo atalho dev-area (ele sobe a versão nova). Conversas em andamento são interrompidas e retomam ao mandar mensagem.`);
if (mudou && !naTela) console.log(INSTRUCAO_TERMINAL);
