export const metadata = { title: 'spike tela' };
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="pt-BR"><body style={{ fontFamily: 'system-ui', background: '#0b0b14', color: '#eee' }}>{children}</body></html>;
}
