// Rota inexistente em /api/*: 404 em todos os métodos (as rotas específicas têm prioridade sobre esta).
import { json } from '../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const naoEncontrada = async () => json({ erro: 'rota não encontrada' }, 404);

export const GET = naoEncontrada;
export const POST = naoEncontrada;
export const PUT = naoEncontrada;
export const PATCH = naoEncontrada;
export const DELETE = naoEncontrada;
