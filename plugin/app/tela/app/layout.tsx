import type { ReactNode } from 'react';
import './globals.css';
import '../styles/tema-neon.css';
import '../styles/tema-jarvis.css';
import '../styles/orquestrador.css';
import { Providers } from '../components/Providers';
import { Modais } from '../components/Modais';
import { Lateral } from '../components/Lateral';

export const metadata = { title: 'dev-area' };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" data-tema="neon" suppressHydrationWarning>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />
        <meta name="theme-color" content="#0c0716" />
        <meta name="color-scheme" content="light dark" />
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
