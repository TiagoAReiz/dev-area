'use client';
import { useEffect, useState } from 'react';
export default function Pagina() {
  const [evs, setEvs] = useState<string[]>([]);
  const [sdk, setSdk] = useState('');
  useEffect(() => {
    const es = new EventSource('/api/eventos');
    es.onmessage = (e) => setEvs((v) => [e.data, ...v].slice(0, 5));
    return () => es.close();
  }, []);
  return (<main style={{ padding: 24 }}>
    <h1>spike Next</h1>
    <button onClick={async () => setSdk(JSON.stringify(await (await fetch('/api/sdk', { method: 'POST' })).json()))}>rodar SDK</button>
    <pre id="sdk">{sdk}</pre>
    <pre id="evs">{evs.join('\n')}</pre>
  </main>);
}
