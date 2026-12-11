// Notificações Web Push (iPhone com o PWA na Tela de Início, iOS 16.4+; também Chrome/Edge/Firefox).
// Implementado com o crypto nativo do Node (RFC 8291 aes128gcm + RFC 8292 VAPID), sem a lib web-push:
// são ~80 linhas, não puxa dependências transitivas e o plugin não precisa de npm install novo.
// Privacidade: o payload passa pelos servidores do navegador (Apple/Google/Mozilla), mesmo criptografado de ponta a ponta;
// por isso vai só um título curto e uma linha, sem código, caminhos nem nada que pareça segredo (ver limparLinha).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export class ErroPush extends Error {}

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const deB64u = (s) => Buffer.from(String(s || ''), 'base64url');

// Só serviços de push conhecidos: evita que um aparelho cadastre uma URL qualquer e faça o servidor bater nela.
const HOSTS_PUSH = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/,
  /\.notify\.windows\.com$/, /^android\.googleapis\.com$/];
export function endpointValido(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && HOSTS_PUSH.some((r) => r.test(u.hostname));
  } catch { return false; }
}

// ---- VAPID ---------------------------------------------------------------------
// Gera o par uma vez e guarda em <dir>/vapid.json (0600). A chave privada nunca sai deste módulo.
export function carregarVapid(arquivo) {
  try {
    const j = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    if (j.publica && j.jwk?.d) return { publica: j.publica, privada: crypto.createPrivateKey({ key: j.jwk, format: 'jwk' }) };
  } catch { /* gera abaixo */ }
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = privateKey.export({ format: 'jwk' });
  const publica = b64u(publicKey.export({ format: 'der', type: 'spki' }).subarray(-65)); // ponto não comprimido (0x04||x||y)
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(arquivo, JSON.stringify({ publica, jwk }), { mode: 0o600 });
  try { fs.chmodSync(arquivo, 0o600); } catch { /* Windows */ }
  return { publica, privada: privateKey };
}

export function cabecalhoVapid(endpoint, vapid, { agora = Date.now(), sub = 'mailto:dev-area@users.noreply.github.com' } = {}) {
  const aud = new URL(endpoint).origin;
  const cab = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const corpo = b64u(JSON.stringify({ aud, exp: Math.floor(agora / 1000) + 12 * 3600, sub }));
  const assinatura = crypto.sign('sha256', Buffer.from(`${cab}.${corpo}`), { key: vapid.privada, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${cab}.${corpo}.${b64u(assinatura)}, k=${vapid.publica}`;
}

// ---- criptografia do payload (RFC 8291, um registro só) ------------------------
export function criptografar(texto, { p256dh, auth }, { sal = crypto.randomBytes(16), efemera } = {}) {
  const uaPub = deB64u(p256dh);
  const segredo = deB64u(auth);
  if (uaPub.length !== 65 || segredo.length < 16) throw new Error('inscrição inválida');
  const ecdh = efemera || crypto.createECDH('prime256v1');
  if (!efemera) ecdh.generateKeys();
  const asPub = ecdh.getPublicKey();
  const compartilhado = ecdh.computeSecret(uaPub);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', compartilhado, segredo, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, sal, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, sal, Buffer.from('Content-Encoding: nonce\0'), 12));
  const cifra = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const cifrado = Buffer.concat([cifra.update(Buffer.concat([Buffer.from(texto), Buffer.from([2])])), cifra.final(), cifra.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([sal, rs, Buffer.from([asPub.length]), asPub, cifrado]);
}

// ---- payload --------------------------------------------------------------------
// Uma linha curta e sem nada sensível: tira blocos de código, caminhos, URLs e sequências longas (tokens/hashes).
export function limparLinha(texto, max = 110) {
  let t = String(texto || '').replace(/```[\s\S]*?(```|$)/g, ' ').split('\n').map((l) => l.trim()).find((l) => l && !/^#+\s*$/.test(l)) || '';
  t = t.replace(/^[-*#>\s]+/, '')
    .replace(/`[^`]*`/g, '…')
    .replace(/https?:\/\/\S+/g, '…')
    .replace(/(?:[A-Za-z]:)?(?:[\\/][^\s\\/]+){2,}[\\/]?/g, '…') // caminhos com 2+ partes
    .replace(/[A-Za-z]:\\\S*/g, '…')
    .replace(/\b[A-Za-z0-9_+=/-]{24,}\b/g, '…') // tokens, hashes, chaves
    .replace(/\*\*|__/g, '')
    .replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

export function montarPayload({ titulo, corpo, url = '/taylor', tag }) {
  const p = { titulo: limparLinha(titulo, 60) || 'dev-area', corpo: limparLinha(corpo), url: /^\/[\w/?=&.-]*$/.test(url) ? url : '/taylor' };
  if (tag) p.tag = String(tag).slice(0, 64);
  return p;
}

// Linha do relatório de um agente: prefere "Resultado:"/"Feito:" (o formato pedido aos agentes), senão a primeira linha.
export function linhaDoRelatorio(relatorio) {
  const linhas = String(relatorio || '').split('\n');
  const achar = (rot) => linhas.find((l) => new RegExp(`^\\W*${rot}\\W*:`, 'i').test(l))?.replace(/^[^:]*:\s*/, '');
  return limparLinha(achar('Resultado') || achar('Feito') || relatorio);
}

// ---- Push: inscrições, preferências, dedupe e envio --------------------------------
export class Push {
  // enviarHttp(url, {method, headers, body}) -> {status}; aparelhoExiste(id) -> bool
  constructor({ dir, enviarHttp, aparelhoExiste = () => true, agora = Date.now } = {}) {
    this.arq = path.join(dir, 'push.json');
    this.arqVapid = path.join(dir, 'vapid.json');
    this.enviarHttp = enviarHttp || ((url, op) => fetch(url, { ...op, signal: AbortSignal.timeout(15_000) }));
    this.aparelhoExiste = aparelhoExiste;
    this.agora = agora;
    this.vistos = new Map(); // chave de dedupe -> quando
    this.visiveis = new Map(); // aparelho -> até quando a tela conta como visível
    try { this.cfg = JSON.parse(fs.readFileSync(this.arq, 'utf8')); } catch { this.cfg = {}; }
    this.cfg.inscricoes = Array.isArray(this.cfg.inscricoes) ? this.cfg.inscricoes : [];
    this.cfg.prefs = { ativo: true, turno: true, ...(this.cfg.prefs || {}) };
  }

  vapid() { return (this._vapid ||= carregarVapid(this.arqVapid)); }
  chavePublica() { return this.vapid().publica; }
  salvar() { fs.writeFileSync(this.arq, JSON.stringify(this.cfg, null, 1), { mode: 0o600 }); }

  estado(aparelho) {
    return { prefs: { ...this.cfg.prefs }, inscrito: this.cfg.inscricoes.some((i) => i.aparelho === aparelho), total: this.cfg.inscricoes.length };
  }

  mudarPrefs(p = {}) {
    for (const k of ['ativo', 'turno']) if (typeof p[k] === 'boolean') this.cfg.prefs[k] = p[k];
    this.salvar();
    return { ...this.cfg.prefs };
  }

  // Uma inscrição por endpoint; o aparelho pareado é o dono (revogar o aparelho apaga as dele no próximo envio).
  inscrever(aparelho, sub) {
    const endpoint = String(sub?.endpoint || '');
    const keys = { p256dh: String(sub?.keys?.p256dh || ''), auth: String(sub?.keys?.auth || '') };
    if (!endpointValido(endpoint)) throw new ErroPush('endpoint de push não reconhecido');
    if (deB64u(keys.p256dh).length !== 65 || deB64u(keys.auth).length < 16) throw new ErroPush('chaves da inscrição inválidas');
    this.cfg.inscricoes = this.cfg.inscricoes.filter((i) => i.endpoint !== endpoint);
    this.cfg.inscricoes.push({ aparelho: String(aparelho), endpoint, keys, criada: this.agora() });
    this.salvar();
  }

  desinscrever(aparelho, endpoint) {
    const antes = this.cfg.inscricoes.length;
    this.cfg.inscricoes = this.cfg.inscricoes.filter((i) => !(i.aparelho === String(aparelho) && (!endpoint || i.endpoint === endpoint)));
    if (antes !== this.cfg.inscricoes.length) this.salvar();
    return antes - this.cfg.inscricoes.length;
  }

  // A tela avisa quando fica visível/oculta (com batida a cada ~30 s enquanto visível); vale por 75 s.
  marcarVisivel(aparelho, visivel) {
    if (visivel) this.visiveis.set(String(aparelho), this.agora() + 75_000);
    else this.visiveis.delete(String(aparelho));
  }
  visivel(aparelho) { return (this.visiveis.get(String(aparelho)) || 0) > this.agora(); }

  // true se a chave já foi vista na última hora (e marca como vista).
  repetido(chave) {
    const agora = this.agora();
    for (const [k, t] of this.vistos) if (agora - t > 3600_000) this.vistos.delete(k);
    if (this.vistos.has(chave)) return true;
    this.vistos.set(chave, agora);
    return false;
  }

  // Manda para todos os aparelhos inscritos (menos os com a tela visível). Devolve quantos receberam.
  async notificar(evento, { chave, teste = false, aparelho = null } = {}) {
    if (!teste && !this.cfg.prefs.ativo) return 0;
    if (!teste && evento.tipo === 'turno' && !this.cfg.prefs.turno) return 0;
    if (chave && this.repetido(chave)) return 0;
    const payload = JSON.stringify(montarPayload(evento));
    let enviados = 0;
    const remover = new Set();
    const alvos = this.cfg.inscricoes.filter((i) => (aparelho ? i.aparelho === String(aparelho) : !this.visivel(i.aparelho)));
    await Promise.all(alvos.map(async (i) => {
      if (!this.aparelhoExiste(i.aparelho)) { remover.add(i.endpoint); return; }
      try {
        const r = await this.enviarHttp(i.endpoint, {
          method: 'POST',
          headers: { authorization: cabecalhoVapid(i.endpoint, this.vapid(), { agora: this.agora() }), 'content-encoding': 'aes128gcm',
            'content-type': 'application/octet-stream', ttl: '3600', urgency: evento.tipo === 'turno' ? 'normal' : 'high' },
          body: criptografar(payload, i.keys),
        });
        if (r.status === 404 || r.status === 410) remover.add(i.endpoint);
        else if (r.status >= 200 && r.status < 300) enviados++;
        else console.error(`push: o serviço respondeu ${r.status}`);
      } catch (e) { console.error(`push: falhou (${e.message})`); }
    }));
    if (remover.size) {
      this.cfg.inscricoes = this.cfg.inscricoes.filter((i) => !remover.has(i.endpoint));
      this.salvar();
    }
    // trilha de auditoria: notificação que ela mandou sozinha (o teste é você que pede, fica fora)
    if (!teste && alvos.length) { try { this.aoEnviar?.({ evento, enviados, alvos: alvos.length }); } catch { /* nunca derruba o envio */ } }
    return enviados;
  }
}

// ---- eventos do núcleo -> notificações ------------------------------------------------
// Liga as notificações aos ganchos das sessões/vigias. Quem é "da conversa principal": a própria principal e os agentes dela.
export function ligarNotificacoes({ push, atrasoTurno = 20_000 }) {
  const titulo = (s) => String(s.publica().titulo || '').replace(/^🤖\s*/u, '');
  const daPrincipal = (s) => !!(s?.meta.principal || s?.meta.pai);
  const avisar = (ev, chave) => push.notificar(ev, { chave }).catch((e) => console.error(`push: ${e.message}`));
  const turnos = new Map();

  return {
    // permissão ou pergunta esperando o usuário
    pendente(s, ev) {
      if (!daPrincipal(s)) return;
      const agente = !!s.meta.pai;
      avisar({ tipo: 'pendente', titulo: ev.k === 'pergunta' ? 'Pergunta esperando você' : 'Permissão esperando você',
        corpo: agente ? `Agente ${titulo(s)}${ev.ferramenta ? ` · ${ev.ferramenta}` : ''}` : `Taylor${ev.ferramenta ? ` · ${ev.ferramenta}` : ''}`,
        url: agente ? `/conversa/${s.meta.id}` : '/taylor', tag: `pendente-${s.meta.id}` }, `pendente:${s.meta.id}:${ev.id}`);
    },
    // um agente filho terminou o turno
    agente(s, ok, relatorio) {
      avisar({ tipo: 'agente', titulo: `🤖 ${titulo(s)} ${ok ? 'terminou' : 'falhou'}`, corpo: linhaDoRelatorio(relatorio),
        url: '/taylor', tag: `agente-${s.meta.id}` }, `agente:${s.meta.id}:${s.meta.agente?.fim || ''}`);
    },
    vigia(v, r) {
      avisar({ tipo: 'vigia', titulo: `🔔 ${v.titulo}`, corpo: r?.resumo || r?.situacao || 'disparou', url: '/taylor', tag: `vigia-${v.id}` },
        `vigia:${v.id}:${r?.situacao || ''}:${Math.floor(Date.now() / 60_000)}`);
    },
    // a conversa principal terminou um turno: espera um pouco e só avisa se ela continuar parada (debounce)
    turno(s) {
      if (!s?.meta.principal) return;
      clearTimeout(turnos.get(s.meta.id));
      const fimEm = s.meta.atualizada;
      turnos.set(s.meta.id, setTimeout(() => {
        turnos.delete(s.meta.id);
        if (s.meta.status !== 'pronta' || s.pendentes?.size) return;
        const ultimo = [...(s.eventos?.() || [])].reverse().find((e) => e.k === 'texto');
        avisar({ tipo: 'turno', titulo: 'Taylor respondeu', corpo: ultimo?.texto || '', url: '/taylor', tag: 'turno' }, `turno:${s.meta.id}:${fimEm}`);
      }, atrasoTurno).unref?.());
    },
  };
}
