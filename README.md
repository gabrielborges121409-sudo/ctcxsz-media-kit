# ctcxsz-media-kit

## Atualização automática de seguidores

O total exibido no site é consultado pelas APIs oficiais do YouTube, Twitch e X
por meio da função serverless `api/followers.js`. O navegador consulta essa
função ao abrir a página e a cada 5 minutos. A resposta é armazenada em cache
por 5 minutos no Vercel.

Para ativar os números, configure estas variáveis em **Vercel → projeto →
Settings → Environment Variables** e faça um novo deploy:

| Variável | Como obter |
| --- | --- |
| `YOUTUBE_API_KEY` | Crie uma chave no Google Cloud Console e habilite YouTube Data API v3. Restrinja a chave a essa API. O YouTube pode arredondar a contagem pública. |
| `TWITCH_CLIENT_ID` | ID de um aplicativo criado no Twitch Developer Console. |
| `TWITCH_ACCESS_TOKEN` | Token OAuth de usuário da conta do canal, com o escopo `moderator:read:followers`. O token expira e precisa ser renovado quando isso ocorrer. |
| `X_API_BEARER_TOKEN` | Bearer token de um projeto de desenvolvedor X com acesso de leitura aos dados públicos da conta. O acesso à API do X pode depender do plano. |

Não coloque essas credenciais no HTML ou no `script.js`, nem as envie em
mensagens. Se faltar uma credencial ou uma API estiver indisponível, o site
mostra o total como indisponível (ou mantém o último valor carregado), sem
apresentar o número antigo como se fosse atual.

O comando abaixo serve apenas os arquivos estáticos; ele não executa a função
serverless. Para testar a API localmente, use o Vercel CLI com as variáveis de
ambiente configuradas.

```cmd
start http://localhost:8000 && python -m http.server 8000
```