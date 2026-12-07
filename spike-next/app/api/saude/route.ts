import { estado } from '@/server/estado';
export const dynamic = 'force-dynamic';
export function GET() { return Response.json({ ok: true, pid: process.pid, desde: estado.inicio }); }
