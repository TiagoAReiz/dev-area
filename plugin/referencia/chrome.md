# Usando o navegador (Claude in Chrome)

Vale para os padrões que agem em sites: `gmud`, `responder`, `pr-acompanhar` (quando precisa de algo fora do `gh`).

1. Carregue as ferramentas numa **única** chamada do ToolSearch:
   `select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__read_page,mcp__claude-in-chrome__find,mcp__claude-in-chrome__form_input,mcp__claude-in-chrome__get_page_text`
2. Chame `tabs_context_mcp` primeiro. Trabalhe numa **aba nova** (`tabs_create_mcp`); só use uma aba já aberta se o usuário pedir.
3. Prefira `read_page`/`get_page_text`/`find` para ler e `form_input` para preencher; `computer` (clique/screenshot) quando não der.
4. Não clique em nada que dispare `alert`/`confirm`. Se precisar, avise antes.
5. **Enviar, publicar, submeter, aprovar**: nunca sem mostrar o conteúdo final e receber "ok".
6. Login pedido, captcha, extensão desconectada ou 3 tentativas falhando no mesmo passo: pare e explique o que viu.
7. No WSL sem a extensão, a skill `chrome-windows` é a alternativa.
