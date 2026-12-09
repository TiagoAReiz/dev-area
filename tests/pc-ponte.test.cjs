const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const PONTE = path.join(__dirname, '..', 'plugin', 'app', 'pc', 'ponte.ps1');

// Sobe a ponte, devolve { pronto, pedir(obj|string), bruto(linha), fechar() }. Só comandos de leitura: nada clica, digita ou move o mouse.
function subir() {
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', PONTE], { stdio: ['pipe', 'pipe', 'ignore'] });
  p.stdout.setEncoding('utf8');
  let buf = '';
  const fila = [];
  const espera = [];
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const linha = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!linha) continue;
      const w = espera.shift();
      if (w) w(linha); else fila.push(linha);
    }
  });
  const proxima = () => new Promise((resolve, reject) => {
    if (fila.length) return resolve(fila.shift());
    const t = setTimeout(() => reject(new Error('a ponte não respondeu')), 30000);
    espera.push((l) => { clearTimeout(t); resolve(l); });
  });
  let n = 0;
  return {
    proxima,
    async pedir(cmd, args = {}) {
      const id = ++n;
      p.stdin.write(JSON.stringify({ id, cmd, ...args }) + '\n');
      return JSON.parse(await proxima());
    },
    async bruto(txt) {
      p.stdin.write(txt + '\n');
      return JSON.parse(await proxima());
    },
    fechar() { try { p.stdin.end(); } catch {} setTimeout(() => p.kill(), 3000).unref(); },
  };
}

test('ponte do PC: protocolo, leitura e print', { skip: process.platform !== 'win32' }, async () => {
  const ponte = subir();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-ponte-'));
  try {
    assert.deepEqual(JSON.parse(await ponte.proxima()), { pronto: true });

    const ping = await ponte.pedir('ping');
    assert.equal(ping.ok, true);
    assert.equal(ping.r, 'pong');

    const bl = await ponte.pedir('bloqueado');
    assert.equal(bl.ok, true);
    assert.equal(typeof bl.r.bloqueado, 'boolean');

    const inv = await ponte.bruto('{isso não é json');
    assert.equal(inv.ok, false);
    assert.equal(inv.id, null);
    assert.equal(inv.erro, 'JSON inválido');

    if (bl.r.bloqueado) {
      // PC bloqueado (ex.: rodando os testes de longe): tudo que mexe na tela responde erro claro
      const jan = await ponte.pedir('janelas');
      assert.equal(jan.ok, false);
      assert.equal(jan.erro, 'PC bloqueado');
    } else {
      const jan = await ponte.pedir('janelas');
      assert.equal(jan.ok, true);
      assert.ok(Array.isArray(jan.r));
      for (const j of jan.r) {
        assert.equal(typeof j.hwnd, 'number');
        assert.equal(typeof j.titulo, 'string');
        assert.equal(typeof j.processo, 'string');
      }

      const arv = await ponte.pedir('arvore', { max: 50 });
      if (arv.ok) {
        assert.ok(Array.isArray(arv.r.elementos));
        for (const e of arv.r.elementos) {
          assert.match(e.ref, /^e\d+$/);
          assert.equal(typeof e.tipo, 'string');
          for (const k of ['x', 'y', 'largura', 'altura']) assert.equal(typeof e[k], 'number');
        }
      }

      const cl = await ponte.pedir('clicar', { ref: 'e999999' });
      assert.equal(cl.ok, false);

      const arquivo = path.join(dir, 'sub', 'print.png');
      const pr = await ponte.pedir('print', { arquivo });
      assert.equal(pr.ok, true, pr.erro);
      assert.ok(fs.existsSync(arquivo));
      const png = fs.readFileSync(arquivo);
      assert.equal(png.subarray(1, 4).toString(), 'PNG');
      assert.ok(pr.r.largura <= 1280);
      assert.equal(png.readUInt32BE(16), pr.r.largura);
      for (const k of ['escala', 'x0', 'y0']) assert.equal(typeof pr.r[k], 'number');
      assert.ok(Array.isArray(pr.r.monitores) && pr.r.monitores.length >= 1);

      const desc = await ponte.pedir('xyz');
      assert.equal(desc.ok, false);
      assert.match(desc.erro, /comando desconhecido: xyz/);

      const tc = await ponte.pedir('tecla', { combo: 'ctrl+naoexiste' });
      assert.equal(tc.ok, false);

      const tc2 = await ponte.pedir('tecla', { combo: 'naoexiste' });
      assert.equal(tc2.ok, false);
      assert.match(tc2.erro, /tecla desconhecida: naoexiste/);
    }

    const ping2 = await ponte.pedir('ping');
    assert.equal(ping2.r, 'pong');
  } finally {
    ponte.fechar();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
