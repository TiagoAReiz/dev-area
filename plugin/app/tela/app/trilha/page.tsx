import { Suspense } from 'react';
import { Trilha } from '../../modules/trilha/components/Trilha';

// Suspense: a Trilha lê ?conversa= e ?modo= com useSearchParams
export default function Pagina() {
  return <Suspense><Trilha /></Suspense>;
}
