# ctcxsz-media-kit

## Atualização automática de seguidores

O total exibido no site é consultado pelas APIs oficiais do YouTube e da Twitch
por meio da função serverless `api/followers.js`. O navegador consulta essa
função ao abrir a página e a cada 5 minutos. A resposta é armazenada em cache
por 5 minutos no Vercel. O X continua como link social, mas sua API não entra na
soma porque o acesso atual retornou HTTP 402.

Configure estas variáveis em **Vercel → projeto → Settings → Environment
Variables**, para o ambiente **Production**:

| Variável | Como obter |
| --- | --- |
| `YOUTUBE_API_KEY` | Crie uma chave no Google Cloud Console e habilite YouTube Data API v3. Restrinja a chave a essa API. O YouTube pode arredondar a contagem pública. |
| `TWITCH_CLIENT_ID` | Client ID do aplicativo criado no Twitch Developer Console. |
| `TWITCH_CLIENT_SECRET` | Client Secret do mesmo aplicativo. Mantenha como Secret no Vercel. |
| `TWITCH_REDIRECT_URI` | Use exatamente `https://ctcxsz-media-kit.vercel.app/api/twitch/callback` e cadastre a mesma URL no aplicativo Twitch. |
| `TWITCH_SETUP_SECRET` | Crie uma senha aleatória forte para proteger a página de configuração da Twitch. Apague esta variável do Vercel depois de conectar o canal. |
| `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN` | Crie um banco Redis no Upstash e conecte-o ao projeto Vercel; use o endpoint HTTPS REST e o token de acesso do banco. Ele armazena os tokens OAuth da Twitch e as renovações. |

### Conectar a Twitch uma vez

1. Registre um aplicativo confidencial no [Twitch Developer Console](https://dev.twitch.tv/console/apps) e cadastre `https://ctcxsz-media-kit.vercel.app/api/twitch/callback` como URL de redirecionamento OAuth.
2. Adicione as variáveis acima no Vercel e faça o deploy.
3. Abra `https://ctcxsz-media-kit.vercel.app/twitch-setup.html`, informe o `TWITCH_SETUP_SECRET` e autorize com a conta que é moderadora do canal.
4. Após a confirmação, remova `TWITCH_SETUP_SECRET` do Vercel e faça outro deploy.

O callback valida o estado OAuth e a permissão `moderator:read:followers`. Os
tokens ficam no Redis privado, e o backend atualiza o token de acesso e guarda
o refresh token rotacionado automaticamente. O site consulta somente o total.
Não coloque segredos no HTML/JavaScript nem os envie em mensagens. Se faltar
uma credencial ou uma API estiver indisponível, o total aparece como
indisponível em vez de mostrar um número desatualizado como atual.

### Média de visualizações dos últimos 30 dias

A função `api/views.js` calcula a média de visualizações por conteúdo público
publicado no YouTube ou clipe criado na Twitch nos últimos 30 dias. No YouTube,
inclui todos os uploads (Shorts e vídeos normais), pois a API usada não os
classifica com segurança. A média combina cada vídeo e cada clipe como um item;
o card é atualizado a cada 5 minutos, independentemente do total de seguidores.
O TikTok poderá entrar depois da aprovação da API e da autorização do dono do
perfil.

### Preparar a API do TikTok

O perfil `@ctcxsz_` já tem link e ícone no site, mas o TikTok ainda não faz
parte do total automático. Para consultar a contagem pela API oficial, será
necessário:

1. Criar/configurar um aplicativo no [TikTok for Developers](https://developers.tiktok.com/).
2. Solicitar aprovação para Login Kit e TikTok API, incluindo o escopo
   `user.info.stats` para seguidores e `video.list` para consultar vídeos e views.
3. O dono do perfil `@ctcxsz_` autorizar o aplicativo pela tela OAuth. Ser
   moderador ou ter o link do perfil não substitui essa autorização.
4. Depois da aprovação, configurar as credenciais no Vercel e implementar o
   OAuth e a leitura segura da contagem no backend. Os tokens devem ficar no
   Redis, nunca no navegador.

Consulte a documentação oficial do
[Display API](https://developers.tiktok.com/doc/display-api-get-started-introduction/)
e do [endpoint de informações do usuário](https://developers.tiktok.com/doc/tiktok-api-v2-get-user-info/).
Não será usado scraping; até a integração ser aprovada e autorizada, a soma
de seguidores e a média de views usam YouTube e Twitch.

O comando abaixo serve apenas os arquivos estáticos; ele não executa a função
serverless nem o callback. Para testar localmente, use o Vercel CLI com as
variáveis de ambiente configuradas.

```cmd
start http://localhost:8000 && python -m http.server 8000
```