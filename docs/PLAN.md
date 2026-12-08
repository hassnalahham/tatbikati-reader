# PLAN.md — Tatbikati Reader (Tauri desktop PDF editor)

> Working name: **Tatbikati Reader**. Rename freely (update `productName` and `identifier` in `src-tauri/tauri.conf.json`).
> Read this file together with **DESIGN.md** (UI/UX spec). This file says *what to build and in what order*; DESIGN.md says *how it should look and behave*.

---

## 1. Goal

A fast, lightweight Windows desktop app (installer `.exe`) that can:

1. **Read** PDF files: open, view, zoom, scroll, search text, thumbnails, print.
2. **Annotate / add content**: text boxes, images, highlights, freehand drawing, shapes.
3. **Sign**: draw / type / upload a signature, place it on any page, reuse saved signatures.
4. **Edit existing text** (practical approach — see §6.4).
5. **Organize pages**: rotate, delete, reorder, insert blank, merge PDFs, extract pages.
6. **Fill forms** (AcroForm fields).
7. **Save / Save As**, producing a standard PDF that opens correctly in Acrobat, Edge, Chrome.

Non-goals for v1: OCR, true content-stream text reflow, certificate-based digital signatures (planned as v2, see §10), collaboration, cloud sync.

---

## 2. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Desktop shell | **Tauri 2.x** | Small exe (~5–15 MB), uses Windows WebView2 |
| Frontend | **React 18+ + TypeScript + Vite** | Standard Tauri template |
| PDF rendering | **pdfjs-dist** (Mozilla PDF.js) | Best-in-class rendering + text extraction + search |
| PDF writing | **pdf-lib** + **@pdf-lib/fontkit** | Pure JS; add text/images/drawings, page ops, forms, merge |
| Overlay / editing canvas | Absolutely-positioned HTML/SVG layer per page (no heavy canvas lib) | Simple hit-testing, crisp at any zoom |
| Freehand + signature pad | **perfect-freehand** (stroke smoothing) → SVG path | Natural-looking ink |
| State | **Zustand** (+ immer) | Simple store, easy undo/redo |
| Styling | **Tailwind CSS** + CSS variables from DESIGN.md | Fast, themeable (light/dark) |
| Icons | **lucide-react** | Clean, consistent |
| Tauri plugins | `dialog`, `fs`, `store`, `single-instance`, `opener` (optional) | Open/save dialogs, file IO, settings, file associations |
| Tests | **Vitest** (unit), **Playwright** (optional e2e against `vite` dev server) | |

Do **not** pin versions in this doc — install latest stable of each and record them in `package.json` / `Cargo.toml`.

---

## 3. Prerequisites (Windows PC)

1. **Node.js** LTS (20+) and npm.
2. **Rust** via `rustup` (stable, `x86_64-pc-windows-msvc` toolchain).
3. **Microsoft C++ Build Tools** (Visual Studio Build Tools → "Desktop development with C++").
4. **WebView2 Runtime** (preinstalled on Windows 10/11; the installer can bootstrap it).
5. Verify: `node -v`, `rustc -V`, `cargo -V`.

---

## 4. Project structure

```
tatbikati-reader/
├─ PLAN.md
├─ DESIGN.md
├─ CLAUDE.md                  # short pointer file for Claude Code (see §12)
├─ package.json
├─ vite.config.ts
├─ index.html
├─ src/
│  ├─ main.tsx
│  ├─ App.tsx
│  ├─ styles/
│  │  ├─ tokens.css           # CSS variables from DESIGN.md
│  │  └─ index.css
│  ├─ lib/
│  │  ├─ pdf/
│  │  │  ├─ loader.ts         # pdf.js init, worker setup, open document
│  │  │  ├─ render.ts         # render page → canvas, render queue, cache
│  │  │  ├─ text.ts           # getTextContent, text runs, search
│  │  │  ├─ coords.ts         # screen ⇄ PDF coordinate conversion (rotation aware)
│  │  │  ├─ export.ts         # apply edit model with pdf-lib → Uint8Array
│  │  │  ├─ pages.ts          # rotate/delete/reorder/insert/merge/extract
│  │  │  ├─ forms.ts          # read/fill AcroForm fields
│  │  │  └─ fonts.ts          # font embedding (fontkit), font matching
│  │  ├─ files.ts             # Tauri open/save/read/write wrappers
│  │  ├─ signatures.ts        # saved-signature persistence (plugin-store)
│  │  └─ history.ts           # undo/redo command stack
│  ├─ store/
│  │  ├─ documentStore.ts     # open docs, pages, edits, dirty flag
│  │  ├─ uiStore.ts           # active tool, zoom, sidebar, theme
│  │  └─ types.ts             # Edit/annotation types (see §6.1)
│  ├─ components/
│  │  ├─ layout/ (TitleBar, Toolbar, Sidebar, StatusBar, PropertiesPanel)
│  │  ├─ viewer/ (Viewer, PageView, PageCanvas, OverlayLayer, TextLayer)
│  │  ├─ overlays/ (TextBox, ImageBox, InkPath, Highlight, Shape, SignatureBox, TextEditPatch, SelectionHandles)
│  │  ├─ sidebar/ (Thumbnails, Outline, SearchResults)
│  │  ├─ dialogs/ (SignatureDialog, MergeDialog, ExtractDialog, UnsavedChangesDialog, PasswordDialog, AboutDialog)
│  │  └─ common/ (Button, IconButton, Tooltip, ColorPicker, Slider, Toast, Menu)
│  └─ hooks/ (useShortcuts, useZoom, useDragResize, useFileDrop)
├─ src-tauri/
│  ├─ Cargo.toml
│  ├─ tauri.conf.json
│  ├─ capabilities/default.json
│  ├─ icons/
│  └─ src/
│     ├─ main.rs
│     └─ lib.rs              # plugins, commands (read_file/write_file fallback, get_launch_file)
├─ public/fonts/             # bundled TTFs (e.g. Noto Sans, Noto Serif, a script font for typed signatures)
└─ tests/
```

---

## 5. Architecture overview

```
 ┌─────────────── React UI ────────────────┐
 │ Toolbar · Sidebar · Viewer · Properties │
 └───────┬─────────────────────┬───────────┘
         │ actions             │ render
 ┌───────▼────────┐    ┌───────▼─────────┐
 │ Zustand stores │    │ pdf.js (worker) │  ← renders ORIGINAL bytes + text layer
 │ edit model +   │    └─────────────────┘
 │ undo/redo      │
 └───────┬────────┘
         │ on Save
 ┌───────▼────────────────────────┐
 │ export.ts (pdf-lib + fontkit)  │  ← original bytes + edits → new PDF bytes
 └───────┬────────────────────────┘
         │ Uint8Array
 ┌───────▼────────────────────────┐
 │ Tauri plugin-fs / dialog       │  ← write to disk
 └────────────────────────────────┘
```

**Key principle — non-destructive editing:** the original PDF bytes are never modified while editing. All user changes live in an **edit model** (a list of typed objects per page) drawn as an overlay above the pdf.js-rendered page. Only on **Save** are edits "burned in" using pdf-lib. This makes undo/redo trivial and keeps rendering fast.

**Page operations** (rotate/delete/reorder/insert/merge) are also stored in the model as a `pageOrder` array of `{ sourceDocId, sourcePageIndex, rotation }`. The viewer renders from this list; export builds the output document from it with `PDFDocument.copyPages`.

---

## 6. Core design decisions

### 6.1 Edit model (store/types.ts)

All coordinates are stored in **PDF user space (points, origin bottom-left, unrotated page)** so they're zoom-independent.

```ts
type Id = string;

interface BaseEdit {
  id: Id;
  pageKey: string;        // stable key of the page in pageOrder (not index!)
  rect: { x: number; y: number; w: number; h: number }; // PDF points
  rotation?: number;      // object rotation in degrees
  opacity?: number;
  locked?: boolean;
  createdAt: number;
}

type Edit =
  | (BaseEdit & { kind: 'text'; text: string; fontFamily: string; fontSize: number; color: string; bold?: boolean; italic?: boolean; align: 'left'|'center'|'right'; lineHeight: number })
  | (BaseEdit & { kind: 'image'; dataUrl: string; mime: 'image/png'|'image/jpeg' })
  | (BaseEdit & { kind: 'signature'; dataUrl: string; signatureId?: Id })   // PNG with transparency
  | (BaseEdit & { kind: 'ink'; paths: { points: [number, number, number][] }[]; color: string; width: number })
  | (BaseEdit & { kind: 'highlight'; quads: number[][]; color: string })    // from text selection
  | (BaseEdit & { kind: 'shape'; shape: 'rect'|'ellipse'|'line'|'arrow'; stroke: string; fill?: string; strokeWidth: number })
  | (BaseEdit & { kind: 'whiteout'; color: string })
  | (BaseEdit & { kind: 'textReplace'; original: TextRunRef; newText: string; fontFamily: string; fontSize: number; color: string; coverColor: string })
  | (BaseEdit & { kind: 'checkmark' | 'cross' | 'date'; value?: string; color: string });

interface PageRef { key: string; sourceDocId: Id; sourceIndex: number; rotation: 0|90|180|270; blank?: { w: number; h: number } }

interface DocumentState {
  id: Id;
  filePath: string | null;
  fileName: string;
  sources: Record<Id, Uint8Array>;   // original bytes of this doc + any merged docs
  pageOrder: PageRef[];
  edits: Record<Id, Edit>;
  formValues: Record<string, string | boolean>;
  dirty: boolean;
}
```

### 6.2 Coordinates (lib/pdf/coords.ts)

- pdf.js `page.getViewport({ scale, rotation })` gives `viewport.convertToPdfPoint(x, y)` and `viewport.convertToViewportPoint(x, y)` — **always use these**, never hand-roll the math. Handles page rotation and CropBox offsets.
- Write unit tests for all 4 rotations and a non-zero CropBox origin.

### 6.3 Rendering (lib/pdf/render.ts)

- Set the pdf.js worker via Vite: `import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'; GlobalWorkerOptions.workerSrc = workerUrl;`
- **Virtualize pages**: only render pages within viewport ± 2 pages (IntersectionObserver). Placeholders keep scroll height.
- Render at `scale * devicePixelRatio` for crispness; cancel in-flight `RenderTask` when zoom changes.
- Thumbnails rendered at low scale, cached as `ImageBitmap`/object URLs, lazily.
- Use pdf.js `TextLayer` for selection/search/highlight; keep it above canvas and below overlays (z-order in DESIGN.md).
- Must handle 300+ page documents smoothly.

### 6.4 Editing existing text (the honest approach)

PDFs don't store paragraphs; they store positioned glyph runs. True in-place editing is very hard. v1 uses **"cover-and-replace"**:

1. **Edit Text** tool: hovering shows outlines around text runs (from `getTextContent()` items: `str`, `transform`, `width`, `height`, `fontName`). Merge adjacent items on the same baseline into lines.
2. Clicking a line opens an inline editor prefilled with the existing text, positioned/sized to match.
3. Detect original style: font size from transform matrix; family guess from `fontName` / `styles[fontName].fontFamily` (map to serif / sans / mono bundled fonts); color = sample from rendered canvas pixels inside the glyph box (darkest pixel cluster); cover color = sample from the background around the box (most common pixel on the border).
4. Stored as a `textReplace` edit. On export: draw a filled rect in `coverColor` over the original bbox (slightly padded), then draw the new text at the original baseline.
5. Show a one-time tooltip explaining that the original text is covered, not removed (matters for copy/paste and redaction). **Never market this as redaction.**

v2 option (out of scope): true content-stream editing in Rust via `lopdf` or `pdfium-render`.

### 6.5 Fonts (lib/pdf/fonts.ts)

- pdf-lib standard fonts only support WinAnsi (no accents beyond Latin-1, no Arabic, CJK etc.). Always embed bundled TTFs with `pdfDoc.registerFontkit(fontkit)` + `embedFont(bytes, { subset: true })`.
- Bundle: Noto Sans (Regular/Bold/Italic/BoldItalic), Noto Serif, Noto Sans Mono, and one script font (e.g. *Dancing Script* or *Great Vibes*, OFL licensed) for typed signatures. If Arabic/RTL is needed, add Noto Naskh Arabic and note that pdf-lib doesn't shape RTL text — shape it first or render that text as an image (decision deferred, flag as risk).
- Font licenses (OFL) go in `public/fonts/LICENSES/`.

### 6.6 Signatures (lib/signatures.ts, SignatureDialog)

- Three tabs: **Draw** (perfect-freehand on a canvas, pen color & thickness), **Type** (name + choose from 3–4 script fonts), **Upload** (PNG/JPG; auto-remove near-white background via threshold → transparent PNG; trim to bounding box).
- Output always a trimmed transparent **PNG data URL** (+ aspect ratio).
- Saved signatures (max ~5) persisted with `@tauri-apps/plugin-store` in app data dir (`signatures.json`). Option "Save for later" checkbox; manage/delete in dialog.
- Placing: click-to-place, then drag/resize (aspect locked by default). Optional "Add date" auto-stamp next to it.
- Export: `page.drawImage(embeddedPng, …)`.
- Label clearly in UI: "Electronic signature (visual)". Digital certificate signing is v2 (§10).

### 6.7 Saving & export (lib/pdf/export.ts)

```
1. out = await PDFDocument.create(); register fontkit
2. load each source with PDFDocument.load(bytes, { updateMetadata: false })
3. for each PageRef in pageOrder: copyPages from source (or addPage for blank), apply rotation (setRotation(degrees(...)))
4. fill forms (getForm(), field.setText / check …) — copy forms carefully: if pageOrder == original order with no merges, prefer editing the ORIGINAL doc in place (keeps AcroForm intact) instead of copying pages
5. for each edit: transform rect into the page's coordinate space (account for page rotation) and draw:
   text → drawText (multi-line via manual wrapping with font.widthOfTextAtSize)
   image/signature → embedPng/embedJpg + drawImage
   ink → drawSvgPath (convert stroke outline from perfect-freehand to SVG path)
   shape → drawRectangle / drawEllipse / drawLine (+ arrow head path)
   highlight → drawRectangle with opacity 0.35, blendMode Multiply
   whiteout / textReplace → drawRectangle cover + drawText
6. optional "Flatten form" checkbox → form.flatten()
7. bytes = await out.save({ useObjectStreams: true })
```

Rules:
- **Save** overwrites: write to `<file>.tmp` first, then rename (atomic). Keep `.bak` of the original on first save of a session (setting, default ON).
- **Save As** uses dialog `save()` with `.pdf` filter.
- After save, reload the saved bytes as the new source and clear the edit list (edits are now baked in), preserving undo only up to the save point (simplest: clear history; show toast "Saved").
- Encrypted PDFs: pdf.js can open with password (PasswordDialog). pdf-lib cannot write encrypted PDFs reliably → on save, warn "This file is password-protected. Tatbikati Reader will save an unprotected copy." and force Save As.

### 6.8 Undo / redo (lib/history.ts)

Command pattern with snapshots of the changed slice: `{ do(), undo(), label }`. Coalesce drags/resizes into one entry (commit on pointer-up). Limit 200 entries. Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z.

### 6.9 File access (lib/files.ts + Tauri)

- `@tauri-apps/plugin-dialog` `open({ filters: [{ name: 'PDF', extensions: ['pdf'] }], multiple: true })` and `save(...)`.
- `@tauri-apps/plugin-fs` `readFile` / `writeFile`. Configure `src-tauri/capabilities/default.json` with `dialog:default`, `fs:default`, `fs:allow-read-file`, `fs:allow-write-file`, `fs:allow-rename`, `fs:allow-exists`, and an fs scope of `["**"]` **or** (preferred, safer) add Rust commands `read_pdf(path) -> tauri::ipc::Response` (raw bytes) and `write_pdf(path, bytes)` and skip fs scope headaches. Pick the Rust-command approach if plugin-fs scope errors appear.
- Drag & drop: Tauri 2 window `onDragDropEvent` → open dropped `.pdf` paths.
- **Open with / double-click .pdf**: `bundle.fileAssociations` in `tauri.conf.json` (ext `pdf`, role `Editor`). Read launch path from `std::env::args()` in Rust and expose via `get_launch_file` command. Use `tauri-plugin-single-instance` so double-clicking another PDF while the app is open sends the path to the running instance (opens as new tab).
- **Default app / Open with (implemented)**: ProgID `TatbikatiReader.Document` (fileAssociations name). NSIS hook `src-tauri/windows/hooks.nsh` also registers `RegisteredApplications` + `Capabilities` (so Tatbikati Reader is listed in Settings > Default apps) and `Classes\Applications\tatbikati-reader.exe` (Open with list). Windows 10/11 forbid apps from setting the default themselves (UserChoice is hash-protected), so Settings > General and the start screen offer *Make default...*, which opens `ms-settings:defaultapps?registeredAppUser=Tatbikati%20Reader`; `is_default_pdf_app` reads UserChoice / UserChoiceLatest to show the current state. The MSI target gets Open with only (no hook).
- Recent files list (max 10) in plugin-store.
- Window close with unsaved changes → intercept `onCloseRequested`, show UnsavedChangesDialog.

### 6.10 Multiple documents

Tabs (like a browser). Each tab = one `DocumentState`. Max ~10 open. Memory: release pdf.js `PDFDocumentProxy` (`destroy()`) on tab close.

---

## 7. Feature list with priorities

| # | Feature | Priority |
|---|---|---|
| F1 | Open PDF (dialog, drag-drop, double-click/file association, recent) | P0 |
| F2 | Viewer: continuous scroll, zoom (fit width/page, %, Ctrl+wheel), page nav, thumbnails | P0 |
| F3 | Text selection & copy, Find (Ctrl+F) with highlight + next/prev | P0 |
| F4 | Add text box | P0 |
| F5 | Signature: draw/type/upload, saved signatures, place/resize | P0 |
| F6 | Save / Save As (with edits burned in) | P0 |
| F7 | Undo/redo | P0 |
| F8 | Select / move / resize / delete any added object; properties panel | P0 |
| F9 | Edit existing text (cover-and-replace) | P1 |
| F10 | Add image | P1 |
| F11 | Page ops: rotate, delete, reorder (drag thumbnails), insert blank | P1 |
| F12 | Merge PDFs, extract pages to new PDF | P1 |
| F13 | Highlight (from selection), freehand ink, shapes, whiteout, ✓ / ✗ / date stamps | P1 |
| F14 | Fill AcroForm fields (+ flatten on save option) | P1 |
| F15 | Tabs (multiple docs) | P1 |
| F16 | Print (render pages to images → hidden iframe → `window.print()`; or open in system viewer) | P2 |
| F17 | Outline/bookmarks panel | P2 |
| F18 | Dark mode, settings dialog | P2 |
| F19 | Password-protected PDF open | P2 |
| F20 | Auto-update (tauri-plugin-updater) — done: GitHub Releases + latest.json, signed; startup prompt (Update now / Remind me later (24h) / Skip this version), Settings › About › Check for updates; release via .github/workflows/release.yml on v* tags | P3 |

---

## 8. Milestones (build in this order)

Each milestone ends with: app runs via `npm run tauri dev`, `npm run typecheck` and `npm test` pass, and the acceptance checks below are verified manually.

### M0 — Scaffold
- `npm create tauri-app@latest tatbikati-reader -- --template react-ts`
- Add Tailwind, Zustand, lucide-react, pdfjs-dist, pdf-lib, @pdf-lib/fontkit, perfect-freehand, Vitest.
- Add Tauri plugins: dialog, fs, store, single-instance (JS + Rust sides), capabilities file.
- Add `tokens.css` from DESIGN.md; app shell layout (TitleBar/Toolbar/Sidebar/Viewer/StatusBar) with empty state.
- Scripts: `dev`, `build`, `typecheck` (`tsc --noEmit`), `test`, `lint`, `tauri`.
- ✅ Empty-state window opens with correct layout and theme.

### M1 — Open & view (F1, F2)
- files.ts open dialog + drag-drop; loader.ts; virtualized Viewer; PageView with canvas; zoom controls; page number input; thumbnails sidebar; status bar (page x / n, zoom).
- ✅ Opens a 300-page PDF; scrolling stays smooth; zoom 25–400% sharp; thumbnails click to navigate.

### M2 — Text layer & search (F3)
- pdf.js TextLayer, selection/copy, Find bar with match count & highlighting, Enter/Shift+Enter.
- ✅ Can select and copy text; search finds all matches across pages.

### M3 — Edit model, selection, undo (F7, F8)
- store types, OverlayLayer per page, coords.ts (+ tests for all rotations), SelectionHandles (move/resize/rotate), Delete key, PropertiesPanel skeleton, history.ts.
- ✅ Dummy rectangle objects can be created, moved, resized, undone/redone, at any zoom.

### M4 — Text boxes + Save (F4, F6)
- TextBox overlay (inline contentEditable, font/size/color/bold/italic/align), fonts.ts, export.ts (text only), Save/Save As, dirty indicator, unsaved-changes dialog, atomic write + .bak.
- ✅ Added text appears at the exact same spot/size in Acrobat/Edge after save; accents (é, ü, ñ) render.

### M5 — Signatures (F5)
- SignatureDialog (Draw/Type/Upload), background removal, trimming, saved signatures store, placement, export as image, date stamp.
- ✅ Sign a document, reopen in Edge: signature crisp & transparent, correct position on rotated pages too.

### M6 — Annotation tools (F10, F13)
- Image, ink, highlight (from selection quads), shapes, whiteout, ✓/✗/date stamps; export for each.
- ✅ Each object type round-trips correctly to saved PDF.

### M7 — Edit existing text (F9)
- Text-run grouping, hover outlines, inline editor, style detection, textReplace export, info tooltip.
- ✅ Editing a line in a typical invoice/letter PDF looks natural on white backgrounds.

### M8 — Page organization, merge, extract (F11, F12)
- pageOrder model, thumbnail drag-reorder, context menu (rotate L/R, delete, insert blank before/after, extract), MergeDialog (add files, order), export via copyPages.
- ✅ Reorder/rotate/delete then save → result matches the thumbnail order; merging 3 files works; edits on moved pages stay attached to their page.

### M9 — Forms (F14)
- Detect AcroForm fields (pdf.js `getFieldObjects()` / annotationLayer for positions; pdf-lib `getForm()` for writing). Render native inputs over fields. Flatten option.
- ✅ Fill a government-style form, save, reopen: values shown in Acrobat/Edge.

### M10 — Tabs, recent files, file association, single instance (F15, F1 completion)
- ✅ Double-click a .pdf in Explorer opens it; with app already open, it opens in a new tab.

### M11 — Polish (F16–F19)
- Print, outline panel, dark mode, settings (default zoom, .bak on/off, theme), password dialog, keyboard shortcut sheet, About dialog, error boundaries + toasts, accessibility pass (focus rings, aria labels, tab order).

### M12 — Packaging & release
- Icons: `npm run tauri icon path/to/icon-1024.png`.
- `tauri.conf.json`: `productName`, `version`, `identifier` (e.g. `ca.tatbikati.reader`), `bundle.targets: ["nsis", "msi"]`, `bundle.windows.webviewInstallMode: { "type": "downloadBootstrapper" }`, NSIS `installMode: "currentUser"` (no admin needed), fileAssociations.
- Build: `npm run tauri build` → outputs in `src-tauri/target/release/bundle/nsis/*.exe` and `.../msi/*.msi`. The raw portable binary is `src-tauri/target/release/tatbikati-reader.exe` (needs WebView2 present).
- **Code signing** (recommended before distribution, otherwise SmartScreen warns): configure `bundle.windows.certificateThumbprint` + `digestAlgorithm: "sha256"` + `timestampUrl`, or use Azure Trusted Signing via `signCommand`.
- ✅ Fresh Windows VM: install, open PDF by double-click, sign, save, uninstall cleanly.

---

## 9. Testing strategy

- **Unit (Vitest)**: coords.ts (rotations, crop boxes), export.ts (generate PDF, re-parse with pdf-lib / pdf.js and assert text/images present at expected coordinates), history.ts, text-run grouping, signature trimming.
- **Fixtures** in `tests/fixtures/`: simple 1-page, 300-page, rotated pages (90/180/270), non-zero CropBox, AcroForm form, scanned image-only PDF, password-protected, non-Latin text, mixed page sizes (A4 + Letter).
- **Round-trip check**: every saved PDF must be re-openable by pdf.js and pdf-lib without errors.
- **Manual QA checklist** per milestone (see acceptance criteria).

---

## 10. v2 roadmap (not now)

- **Digital (certificate) signatures** — PAdES via a `.pfx`/`.p12` file: do it in Rust (e.g. a crate supporting CMS/PKCS#7 signing) or JS (`@signpdf/signpdf` + `node-forge`), with incremental save so the signature stays valid. Show signature validation panel.
- True text editing via `pdfium-render` (Rust) or `lopdf`.
- OCR (Tesseract) for scanned docs.
- Real redaction (remove content, not cover it).
- Compress PDF, convert images ⇄ PDF, PDF → images.
- macOS/Linux builds (Tauri supports them with minor changes).

---

## 11. Risks & mitigations

| Risk | Mitigation |
|---|---|
| Edited-text look doesn't match original font | Font-family heuristic + bundled serif/sans/mono; let user override font in properties panel |
| Covered text still extractable (privacy) | Clear UI note; never call it redaction; real redaction is v2 |
| pdf-lib loses form fields / structure when copying pages | Edit original doc in place when page order unchanged; test with form fixtures |
| Encrypted PDFs can't be re-saved encrypted | Warn + force Save As unprotected |
| Large files & memory | Virtualized rendering, cancel tasks, destroy proxies on tab close, cap thumbnail cache |
| RTL / complex scripts | Defer; flag; consider rendering such text as image |
| SmartScreen warnings | Code signing in M12 |
| Tauri fs scope/permission errors | Use custom Rust read/write commands (§6.9) |

---

## 12. Working with Claude Code (CLI)

1. Create the project folder, put **PLAN.md** and **DESIGN.md** in the root.
2. Add a short **CLAUDE.md** in the root:

```md
# CLAUDE.md
This repo is Tatbikati Reader, a Tauri 2 + React + TS desktop PDF editor.
- Source of truth: PLAN.md (architecture, milestones) and DESIGN.md (UI/UX). Read both before coding.
- Build one milestone at a time (PLAN.md §8). Don't start the next milestone until the current one's ✅ checks pass.
- After each change run: `npm run typecheck` and `npm test`.
- Keep edits non-destructive (PLAN.md §5, §6.1). Use pdf.js viewport conversion for all coordinates.
- Windows is the target OS. Run the app with `npm run tauri dev`.
- When a milestone is done, update the checklist at the bottom of PLAN.md.
```

3. Run `claude` in the folder and prompt milestone by milestone, e.g.:
   - "Read PLAN.md and DESIGN.md. Do milestone M0 only."
   - "Do M1. Then tell me exactly what to test manually."
   - "M4 acceptance failed: text is offset down by ~10px on rotated pages. Fix it and add a unit test."
4. Commit to git after each milestone (`git init` at M0).

---

## 13. Progress checklist

Status 2026-12-08: frontend for M0–M11 implemented and verified in the browser build (unit tests + headless-Edge e2e).
Rust/Tauri side is written but **not yet compiled** (Rust toolchain not installed on the dev machine), so the
Tauri-specific ✅ checks (native dialogs, atomic save/.bak, file association, single instance) are still open.

- [x] M0 Scaffold (Tauri compile pending)
- [x] M1 Open & view
- [x] M2 Text layer & search
- [x] M3 Edit model, selection, undo — not yet: rotation handle, marquee select
- [x] M4 Text boxes + Save
- [x] M5 Signatures
- [x] M6 Annotation tools
- [x] M7 Edit existing text
- [x] M8 Pages, merge, extract
- [x] M9 Forms
- [ ] M10 Tabs, file association, single instance — tabs done; association/single-instance code written, untested
- [x] M11 Polish — not yet: roving tabindex in toolbar, Tab-cycling objects on a page
- [ ] M12 Packaging & release (.exe)
