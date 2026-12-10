'use client';
// Passo a passo do Jarvis no iPhone (fase 1, sem app nativo): Tela de Início, Atalho, Toque Atrás e Siri.
import Link from 'next/link';
import { useEffect, useState } from 'react';

export default function AjudaJarvis() {
  const [base, setBase] = useState('https://SEU-PC.SUA-TAILNET.ts.net');
  useEffect(() => { if (location.protocol === 'https:') setBase(location.origin); }, []);
  const link = `${base}/jarvis`;
  return (
    <article className="jv-ajuda">
      <h1>Jarvis no iPhone</h1>
      <p>Dois toques atrás do celular e você já cai conversando por voz com a Taylor, de qualquer lugar (pelo Tailscale).</p>
      <p>Link do Jarvis: <code className="mono">{link}</code></p>

      <h2>0. Antes</h2>
      <ol>
        <li>Tailscale instalado e logado no iPhone (mesma conta do PC) e o HTTPS do Tailscale ligado no PC (dev-area → 📱 Celular).</li>
        <li>iPhone pareado: abra no Safari o QR “pelo Tailscale” do PC uma vez.</li>
      </ol>

      <h2>Microfone sem pedir toda vez</h2>
      <ol>
        <li>No Safari, com o Jarvis aberto, toque em <b>aA</b> (na barra de endereço) → <b>Ajustes do site</b>.</li>
        <li>Em <b>Microfone</b>, escolha <b>Permitir</b>.</li>
        <li>Pronto: ao abrir, ela já começa a ouvir sem “Toque para falar” (o som da resposta libera no primeiro toque na tela).</li>
      </ol>
      <p>No celular, abrir o endereço do PC já leva ao Jarvis, na conversa principal (marque a sua em ⋯ → ☆ Tornar principal). Para ver a tela completa, use <b>Ver tudo</b> no topo (vale até fechar a aba).</p>

      <h2>1. Tela de Início (opcional)</h2>
      <ol>
        <li>No Safari, abra <code className="mono">{link}</code>.</li>
        <li>Toque em Compartilhar → <b>Adicionar à Tela de Início</b> → nome “Jarvis” → Adicionar.</li>
        <li>O ícone abre em tela cheia direto no Jarvis. Se ele pedir acesso, use “Parear” na própria tela com um código novo do PC (o app da Tela de Início pode guardar os cookies separado do Safari).</li>
      </ol>

      <h2>2. Atalho “Jarvis”</h2>
      <ol>
        <li>App <b>Atalhos</b> → <b>+</b> → Adicionar Ação → <b>Abrir URLs</b>.</li>
        <li>Na URL, cole <code className="mono">{link}</code>.</li>
        <li>Renomeie o atalho para <b>Jarvis</b> e salve.</li>
      </ol>

      <h2>3. Toque Atrás</h2>
      <ol>
        <li><b>Ajustes → Acessibilidade → Toque → Toque Atrás → Toque Duplo</b>.</li>
        <li>Escolha o atalho <b>Jarvis</b> (fica na lista, abaixo de Atalhos).</li>
        <li>Pronto: dois toques atrás do iPhone abrem o Jarvis. Se aparecer “Toque para falar”, toque uma vez em qualquer lugar (com o microfone permitido nos Ajustes do site, isso quase nunca aparece).</li>
      </ol>

      <h2>4. Siri</h2>
      <p>Diga <b>“E aí Siri, Jarvis”</b>: a Siri roda o atalho pelo nome e abre o mesmo link.</p>

      <h2>Notificações (com a tela bloqueada)</h2>
      <p>O iPhone avisa quando um agente termina, quando a Taylor ou um agente espera uma permissão/pergunta, quando um vigia dispara e (opcional) quando ela responde com o app fechado. Precisa de iOS 16.4 ou mais novo.</p>
      <ol>
        <li>Abra o Jarvis <b>pelo ícone da Tela de Início</b> (passo 1 abaixo). No Safari comum o iPhone não deixa.</li>
        <li>Toque em <b>⋯ → Notificações → Ativar notificações</b>.</li>
        <li>No aviso do iPhone, toque em <b>Permitir</b>.</li>
        <li>Toque em <b>Testar notificação</b> e bloqueie a tela: o aviso chega em alguns segundos.</li>
      </ol>
      <p>Com o Jarvis aberto na sua frente ele não notifica (você já está vendo). Para parar: ⋯ → Notificações → desmarque <b>Mandar notificações</b> ou <b>Desligar neste aparelho</b>. Se negou sem querer: Ajustes → Notificações → Jarvis.</p>
      <p>O aviso passa pelo serviço de push da Apple (criptografado) e leva só um título e uma linha, sem código nem caminhos.</p>

      <h2>Câmera</h2>
      <p>No Jarvis, o botão 📷 abre a câmera (foto ou vídeo). O arquivo fica pendente e vai junto com a sua próxima fala; ou toque em “Enviar agora”.</p>

      <h2>Limites</h2>
      <ul>
        <li>Com a <b>tela bloqueada</b> ou o Safari em <b>segundo plano</b>, ela para de escutar e de falar. Enquanto a conversa por voz está ligada a tela fica acesa (quando o iOS deixa).</li>
        <li>Ao voltar para o Safari ela religa o microfone sozinha; se o iOS não deixar, aparece “Toque para falar” (um toque em qualquer lugar basta).</li>
        <li>Use fone: sem ele o microfone pode pegar a própria voz dela.</li>
        <li>O PC precisa estar ligado, com a tela do dev-area e o Tailscale rodando.</li>
      </ul>
      <p><Link href="/jarvis">Abrir o Jarvis</Link></p>
    </article>
  );
}
