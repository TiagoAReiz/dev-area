'use strict';
// Extensão do Jorel: sidebar com os trechos de código do Jorel (dev-area) + comandos para perguntar sobre a seleção / revisar o arquivo.
const vscode = require('vscode');
const fs = require('node:fs');
const { ClienteJorel } = require('./lib/cliente');
const { prepararTrecho } = require('./lib/realce');
const { mensagemSelecao, mensagemRevisao, localizarTrecho, resolverArquivo, LIMITE_PADRAO } = require('./lib/mensagem');

const cfg = () => vscode.workspace.getConfiguration('jorel');
const MAX_DESCARTADOS = 300;

class PainelJorel {
  constructor(ctx) {
    this.ctx = ctx;
    this.view = null;
    this.estado = { status: 'desconectado', motivo: '' };
    this.jorel = null; this.brutos = []; this.vistos = new Set(); this.primeira = true;
    this.descartados = new Set(ctx.globalState.get('jorel.descartados', []));
    this.cliente = new ClienteJorel({
      lerCfg: () => ({ url: cfg().get('url'), tokenArquivo: cfg().get('tokenArquivo') }),
      aoEstado: (e) => { this.estado = e; this.enviar(); },
      aoDados: (d) => this.aoDados(d),
    });
  }

  iniciar() { this.cliente.iniciar(); }
  parar() { this.cliente.parar(); }

  aoDados({ jorel, trechos }) {
    this.jorel = jorel; this.brutos = trechos;
    const novos = trechos.filter((t) => !this.vistos.has(t.id) && !this.descartados.has(t.id));
    trechos.forEach((t) => this.vistos.add(t.id));
    if (!this.primeira && novos.length && cfg().get('revelarAoChegar')) this.view?.show?.(true);
    this.primeira = false;
    this.enviar();
  }

  resolveWebviewView(view) {
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.ctx.extensionUri, 'media')] };
    view.webview.html = this.html(view.webview);
    view.webview.onDidReceiveMessage((m) => this.aoMensagem(m));
    view.onDidDispose(() => { if (this.view === view) this.view = null; });
    view.onDidChangeVisibility(() => { if (view.visible) this.enviar(); });
  }

  html(webview) {
    const uri = (f) => webview.asWebviewUri(vscode.Uri.joinPath(this.ctx.extensionUri, 'media', f));
    const nonce = require('node:crypto').randomBytes(16).toString('hex');
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${uri('painel.css')}"></head>
<body><div id="raiz"></div><script nonce="${nonce}" src="${uri('painel.js')}"></script></body></html>`;
  }

  enviar() {
    if (!this.view) return;
    const trechos = this.brutos.filter((t) => !this.descartados.has(t.id)).map(prepararTrecho).reverse();
    this.view.webview.postMessage({ tipo: 'dados', estado: this.estado, jorel: this.jorel, trechos, fonte: cfg().get('tamanhoFonte') || 14 });
  }

  achar(id) { return this.brutos.find((t) => t.id === id); }

  async aoMensagem(m) {
    try {
      if (m.tipo === 'pronto') return this.enviar();
      if (m.tipo === 'reconectar') return this.cliente.reconectar();
      const t = this.achar(m.id);
      if (!t) return;
      if (m.tipo === 'copiar') {
        await vscode.env.clipboard.writeText(prepararTrecho(t).textoCopia);
        return void vscode.window.setStatusBarMessage('Jorel: copiado', 2000);
      }
      if (m.tipo === 'abrir') return await abrirNaLinha(this.jorel, t);
      if (m.tipo === 'aplicar') return await aplicarSugestao(this.jorel, t);
      if (m.tipo === 'descartar') {
        this.descartados.add(t.id);
        await this.ctx.globalState.update('jorel.descartados', [...this.descartados].slice(-MAX_DESCARTADOS));
        return this.enviar();
      }
    } catch (e) {
      vscode.window.showErrorMessage(`Jorel: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

function caminhoDoTrecho(jorel, t) {
  const abs = resolverArquivo(t.arquivo, jorel?.pasta);
  if (!abs) throw new Error(`o arquivo ${t.arquivo} fica fora da pasta do Jorel`);
  return abs;
}

async function abrirNaLinha(jorel, t) {
  const abs = caminhoDoTrecho(jorel, t);
  if (!fs.existsSync(abs)) throw new Error(`arquivo não encontrado: ${abs}`);
  const linha = Math.max(0, (Number(t.linha) || 1) - 1);
  const fim = linha + Math.max(0, String(t.antes ?? t.codigo ?? '').split('\n').length - 1);
  const sel = new vscode.Range(linha, 0, fim, 0);
  await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(abs), { selection: sel, preview: false });
}

async function aplicarSugestao(jorel, t) {
  if (t.antes == null || t.depois == null) throw new Error('esse trecho não é uma sugestão (não tem antes/depois)');
  const abs = caminhoDoTrecho(jorel, t);
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(abs));
  const lugar = localizarTrecho(doc.getText(), t.antes, t.linha);
  if (!lugar) throw new Error('não achei o trecho "antes" no arquivo: ele mudou desde a sugestão. Abra no arquivo e aplique à mão.');
  const nome = vscode.workspace.asRelativePath(abs);
  const ok = await vscode.window.showWarningMessage(`Aplicar a sugestão do Jorel em ${nome} (linhas ${lugar.ini + 1}-${lugar.fim + 1})?`, { modal: true }, 'Aplicar');
  if (ok !== 'Aplicar') return;
  const eol = doc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
  const range = new vscode.Range(lugar.ini, 0, lugar.fim, doc.lineAt(lugar.fim).text.length);
  const edit = new vscode.WorkspaceEdit();
  edit.replace(doc.uri, range, String(t.depois).replace(/\n+$/, '').split('\n').join(eol));
  if (!(await vscode.workspace.applyEdit(edit))) throw new Error('o VS Code não aplicou a edição');
  await vscode.commands.executeCommand('vscode.open', doc.uri, { selection: new vscode.Range(lugar.ini, 0, lugar.ini, 0) });
}

function activate(ctx) {
  const painel = new PainelJorel(ctx);
  ctx.subscriptions.push(
    vscode.window.registerWebviewViewProvider('jorel.trechos', painel, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.window.registerUriHandler({ handleUri: () => vscode.commands.executeCommand('jorel.trechos.focus') }), // vscode://dev-area.jorel/...
    vscode.commands.registerCommand('jorel.abrirPainel', () => vscode.commands.executeCommand('jorel.trechos.focus')),
    vscode.commands.registerCommand('jorel.reconectar', () => painel.cliente.reconectar()),
    vscode.commands.registerCommand('jorel.perguntarSelecao', async () => {
      const ed = vscode.window.activeTextEditor;
      if (!ed || ed.selection.isEmpty) return void vscode.window.showInformationMessage('Jorel: selecione um trecho de código primeiro.');
      const pergunta = await vscode.window.showInputBox({ prompt: 'O que você quer saber do Jorel sobre esta seleção?', value: 'O que você acha deste trecho?', ignoreFocusOut: true });
      if (pergunta === undefined) return;
      const sel = ed.selection;
      const texto = mensagemSelecao({
        arquivo: ed.document.uri.fsPath, linhaIni: sel.start.line + 1, linhaFim: sel.end.character === 0 && sel.end.line > sel.start.line ? sel.end.line : sel.end.line + 1,
        texto: ed.document.getText(sel), linguagem: ed.document.languageId, pergunta, pastaJorel: painel.jorel?.pasta, limite: cfg().get('limiteSelecao') || LIMITE_PADRAO,
      });
      await mandar(painel, texto, 'Pergunta enviada ao Jorel');
    }),
    vscode.commands.registerCommand('jorel.revisarArquivo', async () => {
      const ed = vscode.window.activeTextEditor;
      if (!ed || ed.document.uri.scheme !== 'file') return void vscode.window.showInformationMessage('Jorel: abra um arquivo do disco primeiro.');
      await mandar(painel, mensagemRevisao({ arquivo: ed.document.uri.fsPath, pastaJorel: painel.jorel?.pasta }), 'Pedido de revisão enviado ao Jorel');
    }),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('jorel')) painel.cliente.reconectar(); }),
    { dispose: () => painel.parar() },
  );
  painel.iniciar();
}

async function mandar(painel, texto, aviso) {
  try {
    await painel.cliente.enviar(texto);
    vscode.window.setStatusBarMessage(`Jorel: ${aviso}`, 3000);
    await vscode.commands.executeCommand('jorel.trechos.focus');
  } catch (e) {
    vscode.window.showErrorMessage(`Jorel: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function deactivate() {}
module.exports = { activate, deactivate };
