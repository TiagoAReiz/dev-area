// Singleton de servidor: sobrevive a HMR e é o mesmo para todas as rotas.
import { EventEmitter } from 'node:events';
type Estado = { eventos: EventEmitter; n: number; inicio: number };
const g = globalThis as unknown as { __tela?: Estado };
export const estado: Estado = g.__tela ??= { eventos: new EventEmitter(), n: 0, inicio: Date.now() };
setInterval(() => estado.eventos.emit('ev', { k: 'tique', n: ++estado.n }), 1000).unref?.();
