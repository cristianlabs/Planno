# Litto Planno

Quadros, páginas e calendário para equipes.

## Desenvolvimento

1. Copie `.env.example` para `.env.local` e preencha o `AUTH_SECRET`.
2. Rode:

```bash
docker compose up -d postgres
npm install
npm run db:deploy
npm run dev
```

O app abre em http://localhost:3000. Depois de mudar o `prisma/schema.prisma`, crie a migration com `npm run db:migrate`.

## Testes

Com o Postgres do Docker rodando:

```bash
npm test
```

Os testes chamam as rotas da API direto, num banco separado (`taskflow_test`), criado e migrado sozinho na primeira vez. Esse banco é apagado antes de cada teste, por isso o nome dele precisa terminar em `_test`; para usar outro, defina `TEST_DATABASE_URL`. Ficam em `tests/`: acesso entre workspaces e papéis, convites e cadastro, troca de senha, ordem dos cards e colunas do quadro.

`npm run test:watch` roda de novo a cada arquivo salvo.

### No navegador

```bash
npm run test:e2e
```

Monta o app, sobe em http://localhost:3100 e o usa no Chrome como uma pessoa faria: criar conta, entrar, arrastar um card, escrever numa página, comentar, receber uma notificação e abrir no celular. Também falha se alguma tela der erro de JavaScript. Precisa do Google Chrome instalado, mas não usa o seu perfil nem abre janela (para ver acontecendo, `npm run test:e2e -- --headed`). Usa o mesmo banco `taskflow_test`, então não roda junto com o `npm test`. Os percursos ficam em `e2e/`.

Quando um teste falha, a imagem da tela e a gravação ficam em `test-results/`. Para ver a gravação passo a passo: `npx playwright show-trace test-results/<pasta>/trace.zip`.

No GitHub, o fluxo `.github/workflows/testes.yml` roda lint, tipos, testes, build e os testes no navegador a cada envio para a `main` e em cada pull request. Ele também falha se o `prisma/schema.prisma` mudou sem uma migration. O resultado aparece na aba Actions e ao lado de cada commit. Se um teste no navegador falhar, as telas ficam para baixar na página da execução, em "telas-dos-testes".

## Publicar na Vercel, com banco no Neon

Preencha na Vercel `DATABASE_URL` (endereço do Neon com `-pooler`), `DATABASE_URL_UNPOOLED` (sem `-pooler`), `AUTH_SECRET`, `APP_URL`, `SMTP_URL`, `EMAIL_FROM`, `CRON_SECRET` e, para receber os avisos de erro, `ERROR_EMAIL`. Para os anexos não ocuparem o banco, preencha também as variáveis `S3_*` (veja [Anexos](#anexos)).

Todo dia às 8h (horário de Brasília) a Vercel dispara o resumo semanal por e-mail, configurado em `vercel.json`; cada workspace só envia no dia da semana que o proprietário escolheu em Configurações. Sem o `CRON_SECRET`, o disparo é recusado. No servidor próprio, quem dispara é o serviço `cron` do `docker-compose.prod.yml`.

Cada publicação em produção aplica as migrations sozinha. As de teste (preview) não aplicam: dê a elas um banco separado, para não mexerem nos dados reais.

## Publicar em servidor próprio

Você precisa de um servidor Linux com Docker (2 GB de memória e 20 GB de disco ou mais), um domínio e uma conta de envio de e-mail (SMTP).

1. Aponte o domínio para o IP do servidor e libere as portas 80 e 443.
2. No servidor, baixe o projeto, copie `.env.prod.example` para `.env.prod` e preencha.
3. Suba:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

O certificado HTTPS é criado sozinho no primeiro acesso, e as migrations rodam toda vez que o app inicia.

Para atualizar, baixe a versão nova e rode o mesmo comando. Não troque o `POSTGRES_PASSWORD` depois da primeira subida: o banco continua com a senha antiga.

Para ver o que está acontecendo:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f app
```

## Sessões

Cada entrada fica registrada no banco. Sair, trocar a senha ou usar "Sair dos outros aparelhos" (Perfil, aba Segurança) apaga o registro, e o cookie daquele aparelho deixa de valer na hora, mesmo que alguém tenha guardado uma cópia. Uma sessão sem uso por 30 dias também acaba, e a rotina diária `/api/cron/exclusoes` apaga o registro dela. As notificações no celular são ligadas à sessão: quando ela acaba, o aparelho para de recebê-las.

Para desconectar alguém de todos os aparelhos pelo banco (no Neon, pelo SQL Editor):

```sql
DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = 'pessoa@exemplo.com');
```

## Proteções

- **E-mails:** cada pessoa envia até 30 convites por hora, somando todos os workspaces. Cada conta recebe até 5 links de nova senha por hora, e um mesmo endereço pode pedir até 20 por hora.
- **Login:** a resposta leva o mesmo tempo com ou sem conta, então não dá para descobrir quem usa o Planno.
- **Scripts:** cada tela só roda os scripts do próprio Planno, marcados com um código novo a cada acesso (`src/proxy.ts`). Por isso todas as telas são geradas na hora. Os testes no navegador falham se algo for barrado por essa regra.
- **API:** o proxy só confere a sessão nas telas. Cada rota em `src/app/api` confere a sua, para não ir ao banco duas vezes por pedido. O teste `tests/rotas-protegidas.test.ts` chama todas as rotas sem sessão e falha se alguma não responder 401. Uma rota que precise ficar aberta entra na lista `OPEN` desse teste, com a proteção que ela usa no lugar da sessão.

## Desempenho

- **Busca:** índices de trigramas do Postgres (extensão `pg_trgm`, disponível no Neon) cobrem títulos, campos dos cards, checklists, eventos e comentários. A comparação sem acentos é a função `planno_fold` do banco, que precisa fazer o mesmo que `fold` em `src/lib/search.ts`; um teste compara as duas. Os índices só servem a partir de 3 letras. Buscas de 2 letras olham só os quadros da própria pessoa, com uma expressão de letras equivalentes. O texto das páginas fica copiado, já sem acentos, na coluna `blocks.search_text`. Um gatilho no banco mantém essa cópia em dia, e o app não a lê.
- **Quadros grandes:** com mais de 200 cards, a página abre só com os 20 primeiros de cada coluna e da tabela, mais o card aberto pelo link, e busca o resto logo depois. Enquanto isso, aparece "Carregando todos os cards…" e arrastar fica desligado. Minhas tarefas mostra 50 por grupo, com "Ver mais".
- **Rotinas com muita gente:** o resumo semanal manda 5 e-mails ao mesmo tempo, e os avisos no celular tratam 10 pessoas por vez. Se a rotina chega a 40 segundos, ela para entre um lote e outro e chama a si mesma, com o mesmo `CRON_SECRET`, para continuar de onde parou, sem repetir ninguém. Assim nenhuma rodada passa do limite de 60 segundos da Vercel. Com 200 pessoas, o resumo levava 63 s e agora leva 13 s; os avisos, de 24 s para 3 s.
- **Avisos do sino:** o sino consulta a cada minuto, mas só recria os avisos de prazo e os lembretes de evento de cada pessoa a cada 10 minutos, ou antes, no minuto em que vence o próximo lembrete. Por isso, mudar o prazo de um card pode levar até 10 minutos para virar aviso. Criar ou mudar um evento com lembrete faz o sino dos membros do workspace olhar de novo na consulta seguinte. A rotina diária `/api/cron/exclusoes` apaga os avisos lidos com mais de 30 dias e os não lidos com mais de 90. O sino só mostra os 30 mais recentes.
- **Telas ao vivo:** as partes de uma tela aberta (texto, título, comentários, barra lateral, quadro) perguntam se algo mudou num relógio comum de 3 segundos. As perguntas do mesmo momento vão juntas num pedido só para `/api/live`, e a parte que mudou busca o conteúdo pela rota de sempre. Uma página aberta faz uns 20 pedidos por minuto, mais o sino de avisos.

## Login em duas etapas

Cada pessoa liga o seu em Perfil, na aba Segurança. O login passa a pedir também um código do aplicativo autenticador do celular, e os códigos de recuperação servem para quem perde o aparelho.

Quem ficou sem o celular **e** sem os códigos de recuperação só volta com a ajuda de quem tem acesso ao banco. Confirme antes, por outro meio, que é a própria pessoa pedindo, e rode no banco (no Neon, pelo SQL Editor):

```sql
DELETE FROM two_factors WHERE user_id = (SELECT id FROM users WHERE email = 'pessoa@exemplo.com');
```

Os segredos ficam cifrados com o `AUTH_SECRET`. Se ele for trocado, os códigos do aplicativo param de funcionar: cada pessoa entra com um código de recuperação, usa outro para desligar e liga de novo.

## Anexos

Os arquivos enviados ficam fora do banco, que só guarda o nome, o tamanho e a quem pertencem. Cada arquivo tem até 4 MB, e o app confere a permissão toda vez que alguém abre um.

Cada workspace tem até 1 GB de anexos. Para mudar, preencha `WORKSPACE_STORAGE_MB` com o novo limite em MB (no servidor próprio, no `.env.prod`; na Vercel, nas variáveis do projeto). O texto de uma página vai até 1 MB, e cada campo de um card até 100 KB. As imagens do texto das páginas precisam ser enviadas ao Planno: uma imagem colada de outro site fica de fora, porque contaria ao dono do site quem abriu a página.

- **Servidor próprio:** já vem pronto. Ficam no volume `attachments_data`.
- **Vercel:** precisa de um serviço compatível com S3, como Cloudflare R2, AWS S3 ou Neon Object Storage. Crie um bucket **privado** e uma chave que leia, grave e apague só nele, e preencha na Vercel:

| Variável | Valor |
| --- | --- |
| `S3_ENDPOINT` | Endereço do serviço, sem o nome do bucket. No R2: `https://<id-da-conta>.r2.cloudflarestorage.com` |
| `S3_BUCKET` | Nome do bucket |
| `S3_ACCESS_KEY_ID` e `S3_SECRET_ACCESS_KEY` | A chave |
| `S3_REGION` | Vazio no R2. Na AWS e no Neon, a região, como `us-east-1` |

Sem nada configurado, como em desenvolvimento, os arquivos ficam no banco. Se o serviço falhar na hora de um envio, o arquivo também vai para o banco, e quem está em `ERROR_EMAIL` é avisado.

Uma vez por dia, às 4h, `/api/cron/anexos` move para fora os arquivos que ainda estão no banco e apaga os que nenhum anexo usa há 30 dias. Para mover tudo logo depois de configurar, repita até `inDatabase` ser 0:

```bash
curl -H "Authorization: Bearer <CRON_SECRET>" https://<seu-endereço>/api/cron/anexos
```

Use um bucket para cada banco, um de produção e outro de testes. E não apague as variáveis nem troque de bucket depois: os anexos já enviados são lidos de lá.

## Excluir conta e workspace

**Workspace:** o proprietário exclui em Configurações, na aba Workspace. Todos os membros são avisados por e-mail, e durante 7 dias tudo continua funcionando e dá para desistir. Depois, `/api/cron/exclusoes`, que roda todo dia às 3h, apaga tudo. Na mesma aba, ele pode transferir o workspace para outra pessoa.

**Conta:** cada pessoa exclui a sua em Perfil, na aba Segurança, com a senha. É na hora e sem volta. Vão junto os workspaces em que ela está sozinha. Os que têm mais gente precisam antes ser transferidos. O que ela escreveu nos workspaces dos outros continua lá, como "Conta excluída". O nome dela ainda pode aparecer em textos, menções e no histórico dos cards.

Os arquivos dos anexos saem do armazenamento 30 dias depois. Os dados continuam nos backups antigos até eles serem substituídos, e restaurar um deles traz a conta de volta.

## Notificações no celular

Cada pessoa liga em Perfil, em "Notificações neste aparelho". Chegam os mesmos avisos do sino: menções, cards atribuídos, prazos e lembretes de eventos. No iPhone e no iPad é preciso antes adicionar o Planno à tela de início, pelo Safari, e abrir por lá. Fora do `localhost`, só funciona com HTTPS.

Não há chave para configurar: ela sai do `AUTH_SECRET`. Se ele for trocado, cada aparelho volta a receber quando a pessoa abrir o app nele.

Menções e atribuições saem na hora. Prazos e lembretes dependem do agendador, que chama `/api/cron/avisos` com o `CRON_SECRET`:

- **Servidor próprio:** a cada 5 minutos, pelo serviço `cron`. Os prazos saem a partir das 8h.
- **Vercel:** uma vez por dia, às 8h, porque o plano gratuito não permite mais que isso. Os prazos chegam, mas um lembrete como "30 minutos antes" só chega se a pessoa estiver com o app aberto em algum lugar. Para ter os lembretes na hora, no plano pago troque o horário de `/api/cron/avisos` no `vercel.json` para `*/5 * * * *`, ou faça um agendador externo chamar esse endereço com o cabeçalho `Authorization: Bearer <CRON_SECRET>`. Com chamadas frequentes, o banco no Neon deixa de hibernar.

## Aviso de erros

Preencha `ERROR_EMAIL` com o endereço de quem cuida do app (ou vários, separados por vírgula). Quando algo quebra, no servidor ou na tela de alguém que entrou no app, essa pessoa recebe um e-mail com o erro, onde foi e o código que apareceu na tela. O mesmo erro gera no máximo um e-mail por hora, e todos somados, dez.

O aviso usa o mesmo `SMTP_URL` dos outros e-mails, e depende de o app estar no ar: se o servidor inteiro cair, ou o e-mail parar de funcionar, ele não chega.

## Backup

Uma vez por dia, a pasta `backups` recebe uma cópia do banco, em um arquivo por dia do mês (`dia-04.dump`), e os anexos novos, em `backups/anexos`. Os anexos apagados no app não são apagados dessa pasta. **Copie essa pasta para fora do servidor**: se ele for perdido, os backups vão junto.

Para restaurar, o app precisa estar parado. Isto apaga o banco atual inteiro e põe no lugar o do backup:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod stop app backup
```

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T postgres sh -c 'set -o pipefail; { echo "SET client_min_messages = warning; BEGIN; DROP SCHEMA public CASCADE; CREATE SCHEMA public;" && pg_restore --no-owner --no-privileges -f - && echo "COMMIT;"; } | psql -X -q -o /dev/null -v ON_ERROR_STOP=1 -U planno -d planno' < backups/dia-04.dump
```

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm --no-deps -u root -v "$PWD/backups:/backups:ro" app sh -c 'cp -r /backups/anexos /arquivos/ && chown -R node:node /arquivos'
```

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d
```

Se o backup for de antes de uma atualização do app, o próprio app atualiza o banco ao subir, como em qualquer atualização. Se o arquivo estiver corrompido, aparece um erro e o banco fica como estava.

Em um servidor novo, antes de restaurar, suba só o banco com `docker compose -f docker-compose.prod.yml --env-file .env.prod up -d postgres`.

Na Vercel, o backup do banco é o do Neon, e ele não inclui os arquivos do bucket.
