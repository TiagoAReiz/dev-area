import type { ReactNode } from 'react';
import './globals.css';
import '../styles/tema-taylor.css';
import '../styles/orquestrador.css';
import '../styles/trilha.css';
import '../styles/uso.css';
import '../styles/mcp.css';
import '../styles/jorel.css';
import '../styles/overlay.css';
import { Providers } from '../components/Providers';
import { Modais } from '../components/Modais';
import { Lateral } from '../components/Lateral';

export const metadata = {
  title: 'dev-area',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/taylor.svg', apple: '/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Taylor', statusBarStyle: 'black-translucent' as const },
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" data-tema="classico" suppressHydrationWarning>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />
        <meta name="theme-color" content="#140f17" />
        <meta name="color-scheme" content="light dark" />
        {/* PWA no iPhone: o Next só emite mobile-web-app-capable; o iOS ainda olha o nome antigo */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
      </head>
      <body>
        <Providers>
          <a className="pular" href="#entrada">Pular para o compositor</a>
          <div id="app">
            <Lateral />
            <main id="principal">{children}</main>
          </div>
          <Modais />
        </Providers>
      </body>
    </html>
  );
}
