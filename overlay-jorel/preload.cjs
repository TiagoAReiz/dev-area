'use strict';
// Ponte mínima entre a página /jorel/overlay e o processo principal: só estes canais, com argumentos simples.
// contextIsolation ligado e nodeIntegration desligado: a página não vê Node nem o ipcRenderer.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jorelOverlay', {
  areas: (rects) => ipcRenderer.send('ov:areas', Array.isArray(rects) ? rects.slice(0, 20).map((r) => ({ x: +r.x, y: +r.y, width: +r.width, height: +r.height })) : []),
  visibilidade: (visivel) => ipcRenderer.send('ov:visibilidade', visivel === true),
  estado: (e) => ipcRenderer.send('ov:estado', e && typeof e === 'object' ? { ...e } : {}),
  copiar: (texto) => ipcRenderer.invoke('ov:copiar', String(texto ?? '')),
  abrirNoVsCode: (a) => ipcRenderer.invoke('ov:abrir', { arquivo: String(a?.arquivo ?? ''), linha: Number(a?.linha) || 1 }),
  aplicar: (a) => ipcRenderer.invoke('ov:aplicar', { arquivo: String(a?.arquivo ?? ''), linha: Number(a?.linha) || 1, antes: String(a?.antes ?? ''), depois: String(a?.depois ?? '') }),
  config: () => ipcRenderer.invoke('ov:config'),
  aoComando: (cb) => {
    const f = (_e, c) => { try { cb({ cmd: String(c?.cmd || ''), valor: c?.valor }); } catch { /* erro da página não derruba a ponte */ } };
    ipcRenderer.on('ov:comando', f);
    return () => ipcRenderer.removeListener('ov:comando', f);
  },
});
