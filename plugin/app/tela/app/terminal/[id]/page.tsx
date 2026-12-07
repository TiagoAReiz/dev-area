import { Terminal } from '../../../modules/terminal/components/Terminal';

export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Terminal sid={id} />;
}
