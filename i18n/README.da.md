# MRNote

<p align="center"><sub>🌐 <a href="../README.md">English</a> · <a href="README.en-GB.md">English (UK)</a> · <a href="README.zh.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.de.md">Deutsch</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a> · <a href="README.es-419.md">Español (Latinoamérica)</a> · <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.sv.md">Svenska</a> · <a href="README.da.md">Dansk</a> · <a href="README.no.md">Norsk</a> · <a href="README.fi.md">Suomi</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.th.md">ไทย</a> · <a href="README.vi.md">Tiếng Việt</a></sub></p>

<p align="center"><b>AI-arbejdsområdet med rigtige kontoreditorer: notesbøger, dokumenter, regneark, præsentationer, PDF og kode, med et lærred, databaser og en kalender — og en AI, der arbejder med dig direkte i dine filer.</b></p>

<p align="center"><a href="https://mr-note.com/da"><b>▶ Prøv online</b></a> · <a href="https://mr-note.com/da/office/download"><b>⬇ Download</b></a> · <a href="https://mr-note.com">🌐 mr-note.com</a><br><a href="https://mr-note.com/da/developers">🧑‍💻 Udviklere</a> · <a href="https://mr-note.com/da/developers/embed">🧩 Indlejring</a> · <a href="https://mr-note.com/da/developers/mcp">🤖 MCP til AI-apps</a> · <a href="https://www.npmjs.com/package/mroffice-embed">📦 npm-SDK</a></p>

<p align="center"><a href="../LICENSE"><img alt="AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-blue"></a></p>

<p align="center"><a href="https://mr-note.com/da"><img src="../docs/media/mr-office-demo.webp" alt="MRNote: notesbøger, kontoreditorer, lærred, databaser og kalender, med en AI, der arbejder i dine filer" width="100%"></a></p>

<table>
<tr>
<td align="center" width="50%"><a href="https://mr-note.com/da"><img src="../docs/screenshots/docs.png" alt="Dokumenter" width="100%"></a><br><b>Dokumenter</b></td>
<td align="center" width="50%"><a href="https://mr-note.com/da"><img src="../docs/screenshots/sheets.png" alt="Regneark" width="100%"></a><br><b>Regneark</b></td>
</tr>
<tr>
<td align="center" width="50%"><a href="https://mr-note.com/da"><img src="../docs/screenshots/slides.png" alt="Præsentationer" width="100%"></a><br><b>Præsentationer</b></td>
<td align="center" width="50%"><a href="https://mr-note.com/da"><img src="../docs/screenshots/pdf.png" alt="PDF" width="100%"></a><br><b>PDF</b></td>
</tr>
<tr>
<td align="center" width="50%"><a href="https://mr-note.com/da"><img src="../docs/screenshots/code.png" alt="Kode" width="100%"></a><br><b>Kode</b></td>
</tr>
</table>

MRNote er et AI-arbejdsområde til rigtigt arbejde: notesbøger med Word-, Excel-, PowerPoint- og PDF-filer ved siden af noter, et lærred, databaser og en kalender, med en AI ved siden af hver side og samtidig redigering i realtid. **MR Office er nu en del af MRNote**: editorerne, skrivebordsappen og udviklerplatformen fortsætter her, og mroffice.ai flytter til mr-note.com. Dette repository udgiver kildekoden til MRNotes editorer og arbejdsområdets frontend.

## Det har MRNote

- **Kontoreditorer** — dokumenter, regneark, præsentationer, PDF og kode, bygget til at åbne og gemme rigtige Word-, Excel- og PowerPoint-filer med Microsoft Offices layout.
- **Notesbøger og et lærred** — sider, filer og vinduer på et uendeligt lærred med håndskrevet blæk, figurer, sedler, SmartArt og indlejrede editorer; del en notesbog og rediger sammen.
- **Databaser** — tabeller med typede egenskaber og visningerne tabel, tavle, kalender, tidslinje, galleri og liste, med formularer, relationer og automatiseringer.
- **Kalender** — planer, begivenheder og det, AI'en husker, i én kalender.
- **AI, der arbejder i dine filer** — markér eller cirkl det, du mener, og sig, hvad du vil: AI'en redigerer afsnit, celler, formler, figurer og dias på stedet, viser ændringen, før den anvendes, og alle ændringer kan fortrydes. Svarene indeholder diagrammer, tabeller, tjeklister og små værktøjer, som du bruger direkte i samtalen.
- **Agenter og hukommelse** — agenter, der udfører arbejde i flere trin i dine notesbøger, og en hukommelsesgraf over de personer, projekter og beslutninger, der betyder noget, så AI'en ikke starter forfra.

**[Prøv MRNote gratis →](https://mr-note.com/da)** · [Abonnementer og priser](https://mr-note.com/da/pricing)

## Lad din AI-agent redigere Office-filer (MCP)

Claude, ChatGPT, Cursor, Codex, VS Code og enhver anden MCP-klient kan oprette, åbne, redigere, læse tilbage, se som billede og eksportere dokumenter og regneark via MCP-serveren (`create_document`, `open_document`, `update_document`, `get_document`, `render_page`, `export_document` til docx, xlsx, pptx, pdf, md, html eller csv). Du og AI'en redigerer det samme dokument; en opdatering oven på ændringer, den endnu ikke har set, afvises i stedet for at overskrive dem.

```bash
# Claude Code
claude mcp add mroffice -- npx -y mroffice-mcp
# Codex
codex mcp add mroffice -- npx -y mroffice-mcp
```

Uden installation: forbind det hostede endpoint `https://mcp.mroffice.ai/mcp`, og log ind med din konto. MCP-serverens kildekode ligger i `apps/mcp`. [MCP-guide →](https://mr-note.com/da/developers/mcp)

## Til udviklere

Alt til udviklere findes på **[Udviklere](https://mr-note.com/da/developers)** — selvbetjening: log ind med en hvilken som helst konto, og gå i gang.

- **Indlejr editorerne i din webapp** — din server signerer en kortlivet sessionstoken, og din side åbner editoren. Den redigerer rigtige .docx-, .xlsx-, .pptx- og .pdf-filer med den fulde formelmotor, samtidig redigering, alle eksportformater og automatiserings-API'et. Free-abonnementet indeholder det hele (1.000 sessioner om måneden på localhost, 100 på dine egne domæner, op til 2 apps, intet kort); Starter koster 29 USD om måneden med 5.000 sessioner og Pro 149 USD om måneden med 40.000. Som hostet tjeneste pålægger den ikke din egen app nogen AGPL-forpligtelser. [Guide til indlejring](https://mr-note.com/da/developers/embed) · [Priser og grænser](https://mr-note.com/da/developers/pricing)
- **Log ind med dine brugeres konti (OAuth 2.1)** — PKCE, metadatadokumenter for klient-id og dynamisk registrering. [OAuth-guide →](https://mr-note.com/da/developers/oauth)
- **npm** — `npm i mroffice-embed` til indlejrings-SDK'et; editorerne som React-komponenter: `mroffice-docs`, `mroffice-sheets`, `mroffice-slides`, `mroffice-pdf`, `mroffice-code` med `mroffice-core`.

## Det indeholder dette repository

| Del | Hvor | Bemærkninger |
|---|---|---|
| De fem editorer og deres fælles kerne | `packages/` | Dokumenter, regneark, præsentationer, PDF og kode; kører sammen i `apps/playground` |
| Arbejdsområdets frontend | `workspace/web` | Kildekoden til arbejdsområdets frontend: sidepanel, bibliotek, lærred, databaser, kalender og AI-panelerne. |
| Skrivebordsskallen | `apps/desktop` | Electron-skallen til MRNotes skrivebordsapp |
| MCP-serveren | `apps/mcp` | Til AI-apps |

## Kør editorerne

**▶ [Prøv online — uden installation](https://mr-note.com/da)**

```bash
npm install
npm run fonts     # åbne erstatninger for Offices skrifttyper
npm run build
npm run preview   # http://localhost:5178
```

`npm run dev` starter en udviklingsserver på samme adresse, og `npm run smoke` kontrollerer et build. Hver pakkes README beskriver, hvad den gør, og hvordan den indlejres. Alene åbner editorerne deres egne formater (.mrdoc, .mrsheet, .mrslides), CSV, HTML, Markdown og PDF; Word-, Excel- og PowerPoint-filer, funktioner i formler og lagring af PDF-ændringer følger med den gratis komponent i skrivebordsappen og med den hostede indlejring.

## Skrivebordsapp

[`apps/desktop`](../apps/desktop) indeholder kildekoden til skallen i MRNotes skrivebordsapp. Med den gratis komponent fra Releases åbner den Word-, Excel-, PowerPoint- og PDF-filer med login og AI; uden den kører den kun open source-editorerne. Efter `npm run build`: `npm run desktop`. **[Download skrivebordsappen (gratis) →](https://mr-note.com/da/office/download)**

## Sådan hænger delene sammen

```mermaid
flowchart LR
  subgraph OSS["Open source · AGPL-3.0"]
    direction LR
    core["@mrnote/core"] --> E["Fem editorer<br/>Dokumenter · Regneark · Præsentationer · PDF · Kode"]
    E --> PG["apps/playground"]
    E --> DS["apps/desktop"]
    E --> WS["workspace/web<br/>Arbejdsområdets frontend"]
    MCP["apps/mcp"]
  end
  COMP["Gratis komponenter: Office-filer · formelmotor · paginering · PDF-omskrivning"] -.-> DS
  SVC["MRNote-tjenesten: AI · agenter · samarbejde · konti"] -.-> WS
```

## Licens

Open source under GNU Affero General Public License v3.0 (LICENSE) med tillægsbetingelserne i NOTICE.md: behold angivelsen "MRNote" og linket til https://mr-note.com; der gives ingen rettigheder til navnene og logoerne MRNote og MR Office. Bidrag kræver bidragyderlicensaftalen i CONTRIBUTING.md. En kommerciel licens kan fås via support@mr-note.com. Software og data fra tredjeparter er opført i THIRD_PARTY_NOTICES.md.

## Mere

Websted: **https://mr-note.com** · Spørgsmål og feedback: support@mr-note.com

<p align="center">Hvis MRNote er nyttigt for dig, hjælper en ⭐ på GitHub andre med at finde det.</p>
