# Publicar o app de graça (Render + Neon)

Este app fica em dois serviços gratuitos:

| Serviço | O que guarda |
| --- | --- |
| [Neon](https://neon.tech) | O banco de dados (metas, resultados, justificativas, usuários) |
| [Render](https://render.com) | O site que os gestores acessam |

No plano gratuito do Render o site "dorme" depois de um tempo sem uso. O primeiro acesso depois disso demora cerca de um minuto; os seguintes são normais.

## 1. Criar o banco no Neon

1. Entre em https://neon.tech com a conta Google ou GitHub.
2. Crie um projeto (região mais próxima: `AWS São Paulo`, se aparecer).
3. Copie a **connection string** (começa com `postgresql://` e termina com `sslmode=require`). Ela é a senha do banco: não mande por e-mail nem por chat.

## 2. Trazer os dados que já estão no Replit

Os resultados já preenchidos no Replit ficam no banco de lá. Para não perder nada:

1. No Replit, abra o projeto, vá em **Database** (ou **Secrets**) e copie o valor de `DATABASE_URL`.
2. No Neon, use a opção de importar dados de outro Postgres (em *Import data*), colando a URL do Replit como origem.
3. Se essa opção não aparecer, peça ajuda no projeto: a cópia pode ser feita com `pg_dump`, sem colar senhas no chat.

Se preferir começar do zero, pule este passo: o app cria as tabelas e carrega as metas sozinho no primeiro acesso.

## 3. Publicar no Render

1. Entre em https://render.com com a conta do GitHub.
2. Clique em **New → Blueprint** e escolha o repositório `INSTRUM_GESTAO_SUS`.
3. O Render lê o arquivo `render.yaml` e pede o valor de `DATABASE_URL`: cole a connection string do Neon.
4. A variável `SESSION_SECRET` é criada sozinha. Não apague.
   Em banco novo, crie também `ADMIN_INITIAL_PASSWORD` com a primeira senha do `semus_admin` (12 caracteres ou mais); sem ela ninguém entra.
5. Clique em **Apply**. Em alguns minutos o Render mostra o endereço do site (algo como `https://semus-prestacao-contas.onrender.com`).

A cada mudança aprovada no GitHub (branch `main`), o Render publica a nova versão sozinho.

## Liberar o acesso da equipe

1. Entre como administrador (`semus_admin`). No primeiro acesso o app pede a troca da senha.
2. Na aba **Usuários**, clique em **Criar acessos e baixar a planilha**. O app cria um usuário por objetivo da PAS em foco
   (`semus_1_1`, `semus_2_2`...), um para o Secretário de Saúde e um para a Auditoria, com senhas provisórias aleatórias.
3. Entregue a cada pessoa só a linha dela. A senha não aparece de novo; se alguém perder, use **Resetar**.

| Perfil | O que faz |
| --- | --- |
| Preenchimento | Preenche, justifica, anexa e exporta os objetivos marcados para ele |
| Preenchimento geral | Preenche, finaliza e exporta todos os objetivos, usa a aba Exportações e consulta o ciclo 2021–2025 e o histórico; não cria usuários, não troca a senha dos outros e não altera cadastros nem documentos oficiais (Secretário de Saúde) |
| Consulta | Vê e exporta tudo, sem editar, inclusive o ciclo 2021–2025 e o histórico arquivado (Auditoria) |
| Administrador | Faz tudo, inclusive criar usuários e trocar perfis |

## Apresentação do Conselho

Administrador e os perfis Preenchimento geral e Consulta veem, na página inicial, o botão **Gerar apresentação do Conselho** (`/apresentacao`).

- Monta os slides do RDQA 1, 2, 3 ou do RAG com o que foi preenchido, em uma página que abre no navegador, pode ser baixada (HTML, funciona sem login) ou salva em PDF.
- Entram só os objetivos finalizados e os valores já entregues no DigiSUS. Os rascunhos entram se a opção for marcada, e os slides saem como prévia.
- As fotos são colocadas no arquivo pelo navegador de quem baixa, sem pesar no servidor.

## Anexos e documentos oficiais

- Cada meta aceita até 5 documentos ou fotos por período, de até 10 MB cada. Fotos grandes são reduzidas antes do envio. O quadro orienta a anexar apenas o essencial, preferir links e conferir se eles abrem para outras pessoas.
- Os arquivos ficam **no banco (Neon)**, que é permanente. O disco do Render gratuito é apagado a cada reinício.
- O app para de aceitar anexos ao chegar a 600 MB, para não encher o banco gratuito (1 GB). Variável: `FILES_DB_LIMIT_MB`.
- Se contratar um disco permanente no Render, defina `FILES_DIR` com o caminho dele: os arquivos novos vão para o disco,
  e os que já estão no banco continuam abrindo. Não remova `FILES_DIR` depois.
- O PMS e a PAS de cada ano são trocados na aba **Documentos**, com **Enviar PDF**.

### Mais espaço para anexos (Neon Object Storage, 5 GB grátis)

Sem este passo, os anexos ficam no banco e o total é de 600 MB. Com ele, o total passa a 4,8 GB, também de graça.

1. No [Neon](https://console.neon.tech), abra o projeto, escolha o branch principal e entre em **Object storage**.
2. Clique em **Create bucket**, com o nome `anexos` e visibilidade **Private**.
3. Clique em **Connect**, no alto do menu lateral, abra a aba **Storage** e escolha **Parameters only**. Clique em **Reveal credential**.
4. No Render, em **Environment**, cole os quatro valores que aparecem lá, com os mesmos nomes (`AWS_ENDPOINT_URL_S3`,
   `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` e `AWS_REGION`), e salve.
   Nunca mande essas chaves por chat ou e-mail.

Os anexos novos vão para o bucket; os antigos continuam no banco.
Outras variáveis: `ATTACHMENTS_BUCKET` (se o nome não for `anexos`) e `FILES_S3_LIMIT_MB` (4800 por padrão).
O mesmo código funciona com o Cloudflare R2 (`AWS_REGION=auto`).
Não remova as variáveis depois de haver anexos no bucket: eles deixam de abrir.

## O que aparece sem login

Qualquer pessoa vê as metas pactuadas, os documentos oficiais e a tela Financeiro. Resultados, justificativas e observações
só aparecem ao público quando o objetivo está **finalizado** ou conferido; ao desfazer a finalização, somem de novo.
Os RDQAs já entregues no DigiSUS (`data/resultados_pas_<ano>.json`, hoje RDQA 1 e 2 de 2026) continuam públicos com o valor
entregue, mesmo em rascunho: uma alteração feita no app só aparece ao público quando o objetivo é finalizado.
Anexos e exportações sempre exigem login. Quem entra vê também os rascunhos.
As fotos vão dentro do Excel e do PDF exportados (reduzidas, até cerca de 40 MB por arquivo; as que passarem disso saem como link).
Os demais arquivos saem como link, que pede login. Quem receber o arquivo exportado vê as fotos sem login: confira a situação antes de repassar.

## Primeiro acesso dos usuários

- A senha inicial é a da planilha de acessos. Senha igual ao nome de usuário não é aceita: nas contas antigas em grupo, use **Resetar**.
- Depois de 10 senhas erradas seguidas, aquele usuário espera 15 minutos para tentar de novo.
- Trocar ou resetar a senha encerra as sessões abertas daquela conta nos outros aparelhos.
- Se a senha do `semus_admin` for perdida, defina `ADMIN_INITIAL_PASSWORD` no Render com uma senha nova (12 caracteres ou mais). Cada valor vale uma vez; apague a variável depois.
- No primeiro acesso o app **obriga** a trocar a senha antes de gravar qualquer dado.
- O administrador pode resetar a senha de alguém na aba **Usuários**; a pessoa troca de novo no próximo acesso.

## Abrir a PAS de um ano novo

Não é preciso mexer no código. Entre como administrador, vá na aba **Documentos** e use o quadro **Anos da PAS**:

1. Em **Cadastrar novo ano**, informe o ano e escolha de qual PAS copiar (normalmente a do ano anterior).
2. O app copia diretrizes, objetivos, metas e permissões dos gestores, sem os resultados.
3. Cole o link do documento da PAS do ano e clique em **Tornar foco atual** quando o preenchimento começar.

## Para quem for mexer no código

| Comando | O que faz |
| --- | --- |
| `npm ci` | Instala as dependências |
| `npm run dev` | Roda em modo de desenvolvimento (precisa de `DATABASE_URL`) |
| `npm run build` | Gera a versão de produção em `dist/` |
| `npm run deploy:db` | Atualiza as tabelas do banco sem perguntas (rodado pelo Render a cada publicação). Ao criar coluna ou tabela nova, acrescente o comando em `script/migrate-db.ts` |
| `npm start` | Roda a versão de produção (precisa de `DATABASE_URL` e `SESSION_SECRET` com 32+ caracteres) |
| `npm run check` | Verificação de tipos e testes |

Os testes `test:pas` dependem de `pymupdf` (Python) e dos PDFs em `attached_assets/`.

## Situação financeira (SIOPS)

A tela **Financeiro** (`/financeiro`) mostra o Anexo 12 do RREO (receitas e despesas com
ações e serviços públicos de saúde, % aplicado em ASPS pela LC 141/2012) de Varginha,
buscado direto da consulta pública do SIOPS (`http://siops.datasus.gov.br/rel_LRF.php`).

- Coleta automática: o app confere ao iniciar, a cada 6 horas enquanto está acordado e
  sempre que alguém abre a tela; busca de novo quando a última coleta tem mais de 24 horas.
  Não precisa de cron pago. Desligar: variável `SIOPS_AUTO_REFRESH=0`.
- O administrador pode forçar com **Atualizar do SIOPS**.
- Plano B, se o SIOPS recusar a conexão do Render: abrir a consulta do SIOPS no navegador,
  gerar o demonstrativo do bimestre, salvar a página (Ctrl+S, "Página da Web, somente HTML")
  e usar **Importar página do SIOPS**.
- Outro município: variáveis `SIOPS_IBGE` (6 dígitos) e `SIOPS_MUNICIPIO` (nome como no SIOPS).
