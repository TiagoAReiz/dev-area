import { Suspense } from 'react';
import { Conversa } from '../../../modules/conversa/components/Conversa';

// Suspense: a Conversa lê ?agente= com useSearchParams
export default function PaginaConversa() {
  return <Suspense fallback={null}><Conversa /></Suspense>;
}
