'use client';
// Passo a passo da Taylor no iPhone (fase 1, sem app nativo): Tela de Início, Atalho, Toque Atrás e Siri.
import Link from 'next/link';
import { MarcaTaylor } from '../../../modules/taylor/components/Marca';
import { useEffect, useState } from 'react';

export default function AjudaTaylor() {
  const [base, setBase] = useState('https://SEU-PC.SUA-TAILNET.ts.net');
  useEffect(() => { if (location.protocol === 'https:') setBase(location.origin); }, []);
  const link = `${base}/taylor`;
  return (
    <article className="tl-ajuda">
      <h1><MarcaTaylor /> no iPhone</h1>
      <p>Dois toques atrás do celular e você já cai conversando por voz com a Taylor, de qualquer lugar (pelo Tailscale).</p>
      <p>Link da Taylor: <code className="mono">{link}</code></p>

      <h2>0. Antes</h2>
      <ol>
        <li>Tailscale instalado e logado no iPhone (mesma conta do PC) e o HTTPS do Tailscale ligado no PC (dev-area → 📱 Celular).</li>
        <li>iPhone pareado: abra no Safari o QR “pelo Tailscale” do PC uma vez.</li>
      </ol>

      <h2>Microfone sem pedir toda vez</h2>
      <ol>
        <li>No Safari, com a Taylor aberta, toque em <b>aA</b> (na barra de endereço) → <b>Ajustes do site</b>.</li>
        <li>Em <b>Microfone</b>, escolha <b>Permitir</b>.</li>
        <li>Pronto: ao abrir, ela já começa a ouvir sem “Toque para falar” (o som da resposta libera no primeiro toque na tela).</li>
      </ol>
      <p>No celular, abrir o endereço do PC já leva à Taylor, na conversa principal (marque a sua em ⋯ → ☆ Tornar principal). Para ver a tela completa, use <b>Ver tudo</b> no topo (vale até fechar a aba).</p>

      <h2>1. Tela de Início (opcional)</h2>
      <ol>
        <li>No Safari, abra <code className="mono">{link}</code>.</li>
        <li>Toque em Compartilhar → <b>Adicionar à Tela de Início</b> → nome “Taylor” → Adicionar.</li>
        <li>O ícone abre em tela cheia direto na Taylor. Se ele pedir acesso, use “Parear” na própria tela com um código novo do PC (o app da Tela de Início pode guardar os cookies separado do Safari).</li>
        <li>Já tinha o ícone antigo (“Jarvis”)? Ele continua abrindo a Taylor; para ver o nome e o ícone novos, apague e adicione de novo.</li>
      </ol>

      <h2>2. Atalho “Taylor”</h2>
      <ol>
        <li>App <b>Atalhos</b> → <b>+</b> → Adicionar Ação → <b>Abrir URLs</b>.</li>
        <li>Na URL, cole <code className="mono">{link}</code>.</li>
        <li>Renomeie o atalho para <b>Taylor</b> (ou o nome que preferir) e salve. Atalhos antigos com outro nome continuam funcionando.</li>
      </ol>

      <h2>3. Toque Atrás</h2>
      <ol>
        <li><b>Ajustes → Acessibilidade → Toque → Toque Atrás → Toque Duplo</b>.</li>
        <li>Escolha o atalho <b>Taylor</b> (fica na lista, abaixo de Atalhos).</li>
        <li>Pronto: dois toques atrás do iPhone abrem a Taylor. Se aparecer “Toque para falar”, toque uma vez em qualquer lugar (com o microfone permitido nos Ajustes do site, isso quase nunca aparece).</li>
      </ol>

      <h2>4. Siri</h2>
      <p>Diga <b>“E aí Siri, Taylor”</b>: a Siri roda o atalho pelo nome e abre o mesmo link.</p>

      <h2>Decidir pendências falando</h2>
      <p>Com a conversa por voz ligada e uma permissão aberta (dela ou de um agente), diga só <b>“aprova”</b> (ou “pode”, “sim”, “libera”, “manda ver”) ou <b>“nega”</b> (“não”, “cancela”). Com várias, a frase decide a mais antiga e ela diz quantas faltam; <b>“aprova todas”</b>/<b>“nega todas”</b> decide todas. Numa pergunta, diga o número (“a primeira”, “opção 2”) ou o texto da opção. Frase mais longa vai como mensagem normal.</p>

      <h2>Notificações (com a tela bloqueada)</h2>
      <p>O iPhone avisa quando um agente termina, quando a Taylor ou um agente espera uma permissão/pergunta, quando um vigia dispara e (opcional) quando ela responde com o app fechado. Precisa de iOS 16.4 ou mais novo.</p>
      <ol>
        <li>Abra a Taylor <b>pelo ícone da Tela de Início</b> (passo 1 acima). No Safari comum o iPhone não deixa.</li>
        <li>Toque em <b>⋯ → Notificações → Ativar notificações</b>.</li>
        <li>No aviso do iPhone, toque em <b>Permitir</b>.</li>
        <li>Toque em <b>Testar notificação</b> e bloqueie a tela: o aviso chega em alguns segundos.</li>
      </ol>
      <p>Com a Taylor aberta na sua frente ela não notifica (você já está vendo). Para parar: ⋯ → Notificações → desmarque <b>Mandar notificações</b> ou <b>Desligar neste aparelho</b>. Se negou sem querer: Ajustes → Notificações → Taylor (ícones instalados antes da troca de nome aparecem como “Jarvis”).</p>
      <p>O aviso passa pelo serviço de push da Apple (criptografado) e leva só um título e uma linha, sem código nem caminhos.</p>

      <h2>Câmera</h2>
      <p>Na Taylor, o menu ⋯ → Câmera (no PC, o botão 📷) abre a câmera (foto ou vídeo). O arquivo fica pendente e vai junto com a sua próxima fala; ou toque em “Enviar agora”.</p>

      <h2>Limites</h2>
      <ul>
        <li>Com a <b>tela bloqueada</b> ou o Safari em <b>segundo plano</b>, ela para de escutar e de falar. Enquanto a conversa por voz está ligada a tela fica acesa (quando o iOS deixa).</li>
        <li>Ao voltar para o Safari ela religa o microfone sozinha; se o iOS não deixar, aparece “Toque para falar” (um toque em qualquer lugar basta).</li>
        <li>Use fone: sem ele o microfone pode pegar a própria voz dela.</li>
        <li>O PC precisa estar ligado, com a tela do dev-area e o Tailscale rodando.</li>
      </ul>
      <p><Link href="/taylor">Abrir a Taylor</Link></p>
    </article>
  );
}
