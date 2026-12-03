# MRNote

<p align="center"><sub>🌐 <a href="../README.md">English</a> · <a href="README.en-GB.md">English (UK)</a> · <a href="README.zh.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.de.md">Deutsch</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a> · <a href="README.es-419.md">Español (Latinoamérica)</a> · <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.sv.md">Svenska</a> · <a href="README.da.md">Dansk</a> · <a href="README.no.md">Norsk</a> · <a href="README.fi.md">Suomi</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.th.md">ไทย</a> · <a href="README.vi.md">Tiếng Việt</a></sub></p>

<p align="center"><b>O espaço de trabalho com IA e editores de escritório de verdade: cadernos, documentos, planilhas, apresentações, PDF e código, com um canvas, bancos de dados e um calendário — e uma IA que trabalha com você dentro dos seus arquivos.</b></p>

<p align="center"><a href="https://mr-note.com/pt-BR"><b>▶ Experimente on-line</b></a> · <a href="https://mr-note.com/pt-BR/office/download"><b>⬇ Baixar</b></a> · <a href="https://mr-note.com">🌐 mr-note.com</a><br><a href="https://mr-note.com/pt-BR/developers">🧑‍💻 Desenvolvedores</a> · <a href="https://mr-note.com/pt-BR/developers/embed">🧩 Incorporar</a> · <a href="https://mr-note.com/pt-BR/developers/mcp">🤖 MCP para apps de IA</a> · <a href="https://www.npmjs.com/package/mroffice-embed">📦 SDK no npm</a></p>

<p align="center"><a href="../LICENSE"><img alt="AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-blue"></a></p>

<p align="center"><a href="https://mr-note.com/pt-BR"><img src="../docs/media/mr-office-demo.webp" alt="MRNote: cadernos, editores de escritório, canvas, bancos de dados e calendário, com uma IA que trabalha nos seus arquivos" width="100%"></a></p>

<table>
<tr>
<td align="center" width="50%"><a href="https://mr-note.com/pt-BR"><img src="../docs/screenshots/docs.png" alt="Documentos" width="100%"></a><br><b>Documentos</b></td>
<td align="center" width="50%"><a href="https://mr-note.com/pt-BR"><img src="../docs/screenshots/sheets.png" alt="Planilhas" width="100%"></a><br><b>Planilhas</b></td>
</tr>
<tr>
<td align="center" width="50%"><a href="https://mr-note.com/pt-BR"><img src="../docs/screenshots/slides.png" alt="Apresentações" width="100%"></a><br><b>Apresentações</b></td>
<td align="center" width="50%"><a href="https://mr-note.com/pt-BR"><img src="../docs/screenshots/pdf.png" alt="PDF" width="100%"></a><br><b>PDF</b></td>
</tr>
<tr>
<td align="center" width="50%"><a href="https://mr-note.com/pt-BR"><img src="../docs/screenshots/code.png" alt="Código" width="100%"></a><br><b>Código</b></td>
</tr>
</table>

O MRNote é um espaço de trabalho com IA para o trabalho de verdade: cadernos que reúnem arquivos do Word, Excel, PowerPoint e PDF ao lado de notas, um canvas, bancos de dados e um calendário, com uma IA ao lado de cada página e edição colaborativa em tempo real. **O MR Office agora faz parte do MRNote**: seus editores, o aplicativo para desktop e a plataforma para desenvolvedores continuam aqui, e o mroffice.ai passa para mr-note.com. Este repositório publica o código-fonte dos editores do MRNote e da interface do seu espaço de trabalho.

## O que o MRNote oferece

- **Editores de escritório** — documentos, planilhas, apresentações, PDF e código, feitos para abrir e salvar arquivos reais do Word, Excel e PowerPoint com o layout do Microsoft Office.
- **Cadernos e canvas** — páginas, arquivos e janelas num canvas infinito com tinta à mão livre, formas, notas adesivas, SmartArt e editores incorporados; compartilhe um caderno e editem juntos.
- **Bancos de dados** — tabelas com propriedades tipadas e visualizações de tabela, quadro, calendário, linha do tempo, galeria e lista, com formulários, relações e automações.
- **Calendário** — planos, eventos e o que a IA lembra, num só calendário.
- **IA que trabalha dentro dos seus arquivos** — selecione ou circule o que quer mudar e diga o que deseja: a IA edita parágrafos, células, fórmulas, formas e slides no lugar, mostra a alteração antes de aplicá-la e toda alteração pode ser desfeita. As respostas trazem gráficos, tabelas, listas de verificação e pequenas ferramentas para usar na própria conversa.
- **Agentes e memória** — agentes que fazem trabalho em várias etapas nos seus cadernos e um grafo de memória das pessoas, projetos e decisões importantes, para a IA não começar do zero.

**[Experimente o MRNote grátis →](https://mr-note.com/pt-BR)** · [Planos e preços](https://mr-note.com/pt-BR/pricing)

## Deixe seu agente de IA editar arquivos do Office (MCP)

Claude, ChatGPT, Cursor, Codex, VS Code e qualquer cliente MCP podem criar, abrir, editar, reler, ver como imagem e exportar documentos e planilhas pelo servidor MCP (`create_document`, `open_document`, `update_document`, `get_document`, `render_page`, `export_document` para docx, xlsx, pptx, pdf, md, html ou csv). Você e a IA editam o mesmo documento; uma atualização feita sobre alterações que ela ainda não viu é recusada em vez de sobrescrevê-las.

```bash
# Claude Code
claude mcp add mroffice -- npx -y mroffice-mcp
# Codex
codex mcp add mroffice -- npx -y mroffice-mcp
```

Sem instalar: conecte o endpoint hospedado `https://mcp.mroffice.ai/mcp` e entre com sua conta. O código do servidor MCP está em `apps/mcp`. [Guia do MCP →](https://mr-note.com/pt-BR/developers/mcp)

## Para desenvolvedores

Tudo para desenvolvedores está em **[Desenvolvedores](https://mr-note.com/pt-BR/developers)** — autoatendimento: entre com qualquer conta e comece.

- **Incorpore os editores no seu app web** — seu servidor assina um token de sessão de curta duração e sua página abre o editor. Ele edita arquivos reais .docx, .xlsx, .pptx e .pdf com o motor de fórmulas completo, coedição, todos os formatos de exportação e a API de automação. O plano Free inclui tudo (1.000 sessões por mês em localhost, 100 nos seus domínios, até 2 apps, sem cartão); o Starter custa US$ 29 por mês com 5.000 sessões e o Pro US$ 149 por mês com 40.000. Por ser um serviço hospedado, não impõe obrigações da AGPL ao seu app. [Guia de incorporação](https://mr-note.com/pt-BR/developers/embed) · [Preços e limites](https://mr-note.com/pt-BR/developers/pricing)
- **Login com as contas dos seus usuários (OAuth 2.1)** — PKCE, documentos de metadados de ID de cliente e registro dinâmico. [Guia de OAuth →](https://mr-note.com/pt-BR/developers/oauth)
- **npm** — `npm i mroffice-embed` para o SDK de incorporação; os editores como componentes React: `mroffice-docs`, `mroffice-sheets`, `mroffice-slides`, `mroffice-pdf`, `mroffice-code` com `mroffice-core`.

## O que há neste repositório

| Parte | Onde | Observações |
|---|---|---|
| Os cinco editores e o núcleo comum | `packages/` | Documentos, planilhas, apresentações, PDF e código; rodam juntos em `apps/playground` |
| A interface do espaço de trabalho | `workspace/web` | Código-fonte da interface do espaço de trabalho: barra lateral, biblioteca, canvas, bancos de dados, calendário e painéis de IA. |
| O shell para desktop | `apps/desktop` | Shell Electron do aplicativo para desktop do MRNote |
| O servidor MCP | `apps/mcp` | Para apps de IA |

## Rodar os editores

**▶ [Experimente on-line — sem instalar](https://mr-note.com/pt-BR)**

```bash
npm install
npm run fonts     # substitutos abertos das fontes do Office
npm run build
npm run preview   # http://localhost:5178
```

`npm run dev` inicia um servidor de desenvolvimento no mesmo endereço, e `npm run smoke` verifica uma compilação. O README de cada pacote explica o que ele faz e como incorporá-lo. Sozinhos, os editores abrem seus próprios formatos (.mrdoc, .mrsheet, .mrslides), CSV, HTML, Markdown e PDF; arquivos do Word, Excel e PowerPoint, funções em fórmulas e salvar edições de PDF vêm com o componente gratuito do aplicativo para desktop e com a incorporação hospedada.

## Aplicativo para desktop

[`apps/desktop`](../apps/desktop) traz o código do shell do aplicativo para desktop do MRNote. Com o componente gratuito dos Releases, ele abre arquivos do Word, Excel, PowerPoint e PDF com login e IA; sem ele, roda só os editores de código aberto. Depois de `npm run build`: `npm run desktop`. **[Baixe o aplicativo para desktop (grátis) →](https://mr-note.com/pt-BR/office/download)**

## Como as partes se encaixam

```mermaid
flowchart LR
  subgraph OSS["Código aberto · AGPL-3.0"]
    direction LR
    core["@mrnote/core"] --> E["Cinco editores<br/>Documentos · Planilhas · Apresentações · PDF · Código"]
    E --> PG["apps/playground"]
    E --> DS["apps/desktop"]
    E --> WS["workspace/web<br/>Interface do espaço de trabalho"]
    MCP["apps/mcp"]
  end
  COMP["Componentes gratuitos: arquivos do Office · motor de fórmulas · paginação · reescrita de PDF"] -.-> DS
  SVC["Serviço MRNote: IA · agentes · colaboração · contas"] -.-> WS
```

## Licença

Código aberto sob a GNU Affero General Public License v3.0 (LICENSE), com os termos adicionais em NOTICE.md: mantenha a atribuição "MRNote" e o link para https://mr-note.com; não são concedidos direitos sobre os nomes e logotipos MRNote e MR Office. Contribuições exigem o acordo de licença de colaborador em CONTRIBUTING.md. Há uma licença comercial disponível em support@mr-note.com. Software e dados de terceiros estão em THIRD_PARTY_NOTICES.md.

## Mais

Site: **https://mr-note.com** · Dúvidas e feedback: support@mr-note.com

<p align="center">Se o MRNote for útil para você, uma ⭐ no GitHub ajuda outras pessoas a encontrá-lo.</p>
