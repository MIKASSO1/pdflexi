# PDFlexi

**Your document. A clearer next step.**

A React/TypeScript PDF workspace: a simple upload-and-request card opens into chat alongside a real manual annotation editor, with Supabase accounts, plans and a workspace. The conversational capabilities are a planned AI workflow, not an automatic execution engine; the manual editor is real local work.

## Working now

- One entry card contains document upload/thumbnail and the first request. All tools are available on demand, instead of filling both sides of the page.
- Uploading alone does not open the studio. A first request with a file opens full-height chat and document panels; they stack on phones.
- PDF.js renders all PDF pages locally. Documents open in **Fit page**, showing the entire page. Explicit minus/plus, fit-width and percentage/actual-100% controls are available.
- Seven manual modes: select/move, add text, freehand pen, translucent rectangle highlighting, rectangle, arrow and eraser.
- Added text supports font family, point size, bold, italic, underline, alignment, color and multiple lines. Select existing added text, click the text tool, change properties and Apply.
- Eraser/Delete remove **additions only**. They do not erase, redact or rewrite original PDF content.
- Undo/Redo and selection movement. Histories are kept per attachment and shared with the expanded canvas. Removing unsaved edits asks for confirmation; leaving the tab with unsaved edits triggers the browser warning.
- **Download edited PDF** exports a separate copy with additions. The original download remains byte-for-byte unchanged. Exported additions are flattened transparent images; added text is not selectable PDF text. Existing document signatures may become invalid.
- File/image previews, duplicate/extension/size checks, PDF-header validation, explicit errors and original-file downloads.
- Exactly 41 capabilities in `src/data/capabilities.json`: 25 free + 16 Pro. The 25 free tools work as a guest without an account; Pro tools and the "More AI Tools" entry lead to plans and the sign-in sheet.
- Accounts through Supabase (email/password and Google), a three-stage onboarding, company/workspace settings, API keys, billing and notifications pages. The anon key is injected at build time from Vault; the service-role key is never used in `src/`.
- English, Arabic and French catalogues in `src/i18n`, with Arabic set as the right-to-left locale (`dir="rtl"`). The catalogue is complete for the migrated keys; there is no language switcher in the UI yet.
- Scripted sample walkthrough, capability browser, pricing/how/privacy dialogs and confirmation before resetting chat.
- No document upload to a server, AI request, advertising, analytics, remote font service or card payment. Accounts, profiles and settings are stored in Supabase.

## Important boundaries

AI inference, automatic PDF conversions/merge/split/OCR, true original-text rewriting and secure redaction are not implemented. Chat acknowledges requests without pretending they executed. Manual annotations are real local operations, independent of AI. Accounts, profiles, company/workspace settings and API keys are stored in Supabase; billing and notifications pages exist, but card payment is not wired.

Files, conversations and edits live in memory in the current tab. **Download to keep edits.** There is no document/cloud auto-save or draft persistence after reload. Only preferences such as language may use localStorage. New documents always start in Fit page.

Up to 10 attachments of 20 MiB each: PDF, DOCX, XLSX, JPG/JPEG and PNG. Office files can be attached, not converted or edited by the PDF annotation tools. Metadata checks are not malware detection or proof that an Office/PDF file is valid. Password-protected or damaged PDFs can be downloaded as originals; private password handling is not implemented.

## Development

Node.js 22+ and npm are required; no API key is needed.

```bash
npm ci
npm run dev
```

The local URL is normally `http://localhost:5173`. Installation/build copies the PDF renderer’s fonts, CMaps and image-decoder assets to ignored `public/pdfjs/`, which Vite includes in production output.

```bash
npm run typecheck
npm test
npm run build
npm run preview
npm run format:check
```

## Browser tests

With the development server running:

```bash
npx playwright install chromium
npm run test:e2e
# Or use installed system Chromium:
CHROMIUM_PATH=/path/to/chromium npm run test:e2e
```

The suite creates its own PDF fixtures. It exercises entry layout, capability selection, validation, full-page fitting, zoom, real page counts/navigation, drawing/highlighting/shapes, formatted text, movement/eraser/undo/redo, download and re-render of edited PDFs, byte-identical originals, shared per-file state, removal confirmation, rotated/cropped export alignment, corrupt-file errors, RTL and phone widths. Results and screenshots are in ignored `artifacts/qa/`. The older `qa-studio.mjs` and `qa-experience.mjs` commands are aliases to the current suite.

## Portable preview

```bash
npm run package:preview
```

Produces `artifacts/pdflexi-preview.html`, a self-contained frontend review artifact with embedded PDF worker/assets. It is separate from the production build and its stricter CSP.

## Deployment and security

`.github/workflows/ci.yml` runs on every pull request and on `main`: `npm ci`, `npm run typecheck`, `npm test`, `npm run build` and `npm run format:check`. A change is green only when all five pass.

Deployments build with `npm ci && npm run build` and publish **`dist/`**; `vercel.json` declares the framework, install command, build command and output directory for the connected Vercel project.

`public/_headers` supplies a security baseline for compatible hosts, including local workers and narrowly scoped WebAssembly support. Configure equivalent headers on other hosts. A static host does not add AI inference, cloud storage, authentication, payments or unlimited PDF capacity. Review [SECURITY.md](SECURITY.md) before commercial release.

## Structure

- `src/App.tsx`, `src/providers/AppProviders.tsx`: composition root.
- `src/features/shell/`: `AppShell`, `AppRoutes`, the right rail and the desktop/mobile chrome (`useChrome`, `useAuthFlow`, `useNotifications`).
- `src/features/home/`: entry card, capability browser and the first request.
- `src/features/workspace/`: the editor — `Workspace.tsx`, `components/WorkspaceMain.tsx`, the document/chat/queue panels and one hook per concern in `hooks/` (`document`, `tools`, `chat`, `annotations`, `export`, `queue`, `layout`).
- `src/features/auth/`: `AuthProvider`, the sign-in sheet (`modal/`), auth actions and guards; `src/features/account/` holds the settings pages.
- `src/app/router.ts`: URL-driven views (hash-based, static hosting).
- `src/data/toolCatalog.ts`: the 41 capabilities as one catalog — identity and order from `capabilities.json` through the order contract, labels from `src/i18n`.
- `src/data/capabilities.json`: canonical 25 free + 16 Pro conversational capabilities.
- `src/data/copy.ts`, `src/data/editor.ts`, `src/data/languages.ts`: localized copy and availability.
- `src/i18n/`: the translation foundation — `types.ts` (`Locale`, `TranslationKey`, `Messages`), `locales/en|ar|fr.ts` (flat dotted keys), `index.ts` (`t()`, `setLocale`, `useTranslation`) and `rtl.ts` (`RTL_LOCALES`, `directionOf`, `applyDirection`).
- `src/core/`: the capability contract (`core/capabilities/contract.mjs`), engines and providers.
- `src/ui/theme.ts`: `colors` tokens for the structural colours and the light/dark palette that reads from them.

## Languages and RTL

Every new string goes through `t("some.key")` from `src/i18n`; the English wording is the reference catalogue and `tests/i18n.test.mjs` fails if `ar` or `fr` misses a key or leaves one empty. A missing value falls back to English, then to the key, so a half-finished translation never renders a blank label.

Arabic is the right-to-left locale: `directionOf("ar")` is `rtl`, and `ThemeProvider` writes `dir` and `lang` on `<html>` whenever the active locale changes, so no component decides direction itself. There is no language switcher in the UI yet; `setLocale()` is the seam it will use.

See [architecture](docs/ARCHITECTURE.md), [roadmap](docs/ROADMAP.md) and [Arabic handoff](docs/HANDOFF.ar.md). An optional CI template is supplied in `docs/ci-template.yml`; enabling it is a separate repository-owner action.
