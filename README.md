# Pagou.ai | Painel de tráfego

Dashboard interna, em português, com métricas agregadas do Meta Ads e consultas somente de leitura. Usa por padrão a conta Pagou.ai - 2 (GUI).

No explorador, clique no nome de uma campanha ou conjunto para abrir seus detalhes e acessar os itens abaixo dele. As abas também permitem listar todos os conjuntos ou anúncios. O caminho acima das abas indica o filtro de hierarquia aplicado. O resumo e o gráfico diário continuam no nível da conta.

## Configuração na Vercel

- Projeto ligado ao repositório Pagou-dash. Preset Other e saída em `public`, definidos em `vercel.json`.
- Em Settings → Environment Variables, cadastre `META_ACCESS_TOKEN` como variável sensível do servidor. Use uma credencial da Meta com `ads_read` e acesso à conta.
- Cadastre `DASHBOARD_PASSWORD` como variável sensível do servidor. Use uma senha forte de no mínimo 16 caracteres. O campo de login solicita somente essa senha.
- Após cadastrar ou renovar as variáveis, faça um novo deploy. A API mantém os dados bloqueados até a configuração estar completa.
- Opcionalmente habilite a proteção do próprio projeto na Vercel para restringir também o acesso à tela de login.

`META_AD_ACCOUNT_ID`, `META_GRAPH_VERSION` e `META_COMPLETE_ACTION_TYPE` são opcionais. Veja os valores padrão em `.env.example`. As consultas usam a atribuição da conta com data da impressão.

Os leads representam a ação `onsite_conversion.lead_grouped`. Cadastros completos usam a ação da conversão personalizada configurada por ID. Um traço indica que a Meta não retornou o evento naquele recorte. O alcance total vem da consulta no nível da conta para evitar somar alcances sobrepostos. MQL e ativação exigem uma fonte comercial adicional.

## Desenvolvimento

Use Node.js 22 ou superior. Crie `.env.local` com base em `.env.example` e execute `npm run dev`. Abra `http://127.0.0.1:3000`. Verifique a sintaxe com `npm run check`.
