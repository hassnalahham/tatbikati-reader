# DESIGN.md — Tatbikati Reader UI/UX Specification

> Companion to **PLAN.md**. This file defines how the app looks and behaves. When implementing, use the tokens in §3 as CSS variables in `src/styles/tokens.css` and reference them from Tailwind (`theme.extend.colors` → `var(--…)`).

---

## 1. Design principles

1. **The document is the hero.** Chrome (toolbars, panels) stays quiet, neutral, and compact; the page gets the space and the contrast.
2. **One click to the common jobs.** Open, Sign, Add text, Save are always visible in the toolbar.
3. **What you see is what you save.** Objects on screen land in exactly the same place in the saved PDF. No surprises.
4. **Forgiving.** Everything is undoable; nothing is written to disk until Save; unsaved changes are always flagged.
5. **Native-feeling on Windows.** Respect system fonts, scaling (125%/150%), keyboard shortcuts, and right-click menus.

---

## 2. Layout

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ■ Tatbikati Reader   [contract.pdf ●] [invoice.pdf] [+]                    ─  ☐  ✕ │  TitleBar + tabs (36px)
├──────────────────────────────────────────────────────────────────────────────┤
│ 📂 Open  💾 Save ▾ │ ↶ ↷ │ ➤ Select  T Text  ✎ Edit text  ✍ Sign  🖼 Image  │  Toolbar (48px)
│   ▢ Shapes ▾  ✏ Draw  ▤ Highlight  ▭ Whiteout  ✓ Stamps ▾ │ 🔍 │ − 100% + ▾  │
├────────┬────────────────────────────────────────────────────────┬────────────┤
│ ▣ ☰ 🔍 │                                                        │ PROPERTIES │
│────────│        ┌──────────────────────────────┐                │            │
│ ┌────┐ │        │                              │                │ Font  ▾    │
│ │ 1  │ │        │          PAGE 1              │                │ Size  12   │
│ └────┘ │        │                              │                │ Color ■    │
│ ┌────┐ │        │   [ text box selected ]      │                │ B I  ≡ ≡ ≡ │
│ │ 2  │ │        │                              │                │ Opacity ── │
│ └────┘ │        └──────────────────────────────┘                │            │
│ ┌────┐ │        ┌──────────────────────────────┐                │ [Delete]   │
│ │ 3  │ │        │          PAGE 2              │                │            │
│ └────┘ │        │                              │                │            │
├────────┴────────────────────────────────────────────────────────┴────────────┤
│ Page 1 / 12   ·   A4 · 210 × 297 mm   ·   Edits: 3 unsaved          100%  ◐  │  StatusBar (28px)
└──────────────────────────────────────────────────────────────────────────────┘
```

| Region | Size | Notes |
|---|---|---|
| TitleBar + tabs | 36px tall | Use native Windows title bar in v1 (simplest). Tabs live on a 36px strip under it. Optional v2: custom frameless title bar with `data-tauri-drag-region`. |
| Toolbar | 48px tall | Grouped with 1px dividers. Collapses labels → icons only below 1100px window width; overflow into "More ▾" below 800px. |
| Left sidebar | 200px (resizable 160–320), collapsible (Ctrl+B) | Icon tabs at top: Thumbnails ▣, Outline ☰, Search 🔍. |
| Viewer | flex | Canvas background `--viewer-bg`; pages centered with 24px gap and shadow. |
| Properties panel | 260px, right | Shown only when an object is selected or a tool with options is active. Slides in (150ms). |
| StatusBar | 28px | Page indicator (editable), page size, dirty state, zoom, theme toggle. |

Minimum window size: **900 × 600**. Default: **1280 × 800**, centered, remembers last size/position.

---

## 3. Design tokens

### 3.1 Colors — Tatbikati brand palette

Colors sampled from the tatbikati.ca website: a near-black violet background, plum-tinted cards and a deep-purple → magenta gradient for primary buttons and headings. **Dark is the default theme** (it matches the brand); light is the alternative.

**Brand reference**

| Token | Hex | Used on the site for |
|---|---|---|
| Brand purple (deep) | `#7C0092` | Gradient start (buttons, headings) |
| Brand purple | `#9000A8` | Solid primary, logo tile |
| Brand magenta | `#C714AE` | Gradient end |
| Brand magenta (bright) | `#D615B0` | Heading gradient end, stars, icon circles |
| Lilac | `#D296E4` | Small labels ("DAY 1"), link text, dividers glow |
| Background | `#0F0D11` | Page background |
| Surface | `#1A121F` | Cards, form panel |
| Surface raised | `#1F1223` | Service cards |
| Footer / sunken | `#151219` | Footer band |
| Border | `#302B32` | Card outlines |
| Text | `#FAFAFC` | Headings |
| Text muted | `#9E95AA` | Body copy |
| Text subtle | `#6E657A` | Captions, footer labels |

```css
:root {
  --brand-gradient: linear-gradient(90deg, #7C0092 0%, #9000A8 45%, #C714AE 100%);
  --brand-gradient-text: linear-gradient(90deg, #8A0AA0 0%, #D615B0 100%);
}

[data-theme="dark"] {           /* DEFAULT theme — matches tatbikati.ca */
  --bg:            #0F0D11;     /* app background */
  --bg-subtle:     #1A121F;     /* toolbar, sidebar, panels */
  --bg-muted:      #261A2C;     /* hover */
  --bg-sunken:     #151219;     /* status bar, tab strip */
  --viewer-bg:     #0B0A0D;     /* area behind pages */
  --border:        #302B32;
  --border-strong: #463A4D;
  --text:          #FAFAFC;
  --text-muted:    #9E95AA;
  --text-subtle:   #6E657A;

  --accent:        #B21AB0;     /* solid accent (icons, focus ring, selection) */
  --accent-hover:  #C714AE;
  --accent-soft:   #3A1340;     /* active tool bg, selected thumbnail */
  --accent-text:   #FFFFFF;
  --accent-link:   #D296E4;     /* links, small uppercase labels */

  --success:       #22C55E;
  --warning:       #F59E0B;
  --danger:        #F43F5E;
  --danger-soft:   #4A1626;

  --selection:       #C714AE;   /* object bounding box + handles */
  --text-hover-edit: #F59E0B;   /* outline of editable text runs (Edit text tool) */
  --snap-guide:      #22D3EE;   /* cyan, so guides never get confused with the brand magenta */
  --search-hit:      rgba(250, 204, 21, 0.45);
  --search-current:  rgba(249, 115, 22, 0.60);

  --page-shadow:    0 1px 3px rgba(0,0,0,.55), 0 6px 24px rgba(0,0,0,.5);
  --popover-shadow: 0 10px 30px rgba(0,0,0,.55);
  --glow:           0 0 24px rgba(199, 20, 174, .35);  /* brand glow on primary buttons / hero icons */
}

[data-theme="light"] {
  --bg:            #FFFFFF;
  --bg-subtle:     #F8F5FA;     /* faint lilac tint */
  --bg-muted:      #F0E8F4;
  --bg-sunken:     #F3EEF6;
  --viewer-bg:     #E9E4EC;
  --border:        #E3DAE8;
  --border-strong: #CDBFD5;
  --text:          #1A1220;
  --text-muted:    #5E5468;
  --text-subtle:   #8B8195;

  --accent:        #9000A8;
  --accent-hover:  #7C0092;
  --accent-soft:   #F5E1FA;
  --accent-text:   #FFFFFF;
  --accent-link:   #8A0AA0;

  --success:       #16A34A;
  --warning:       #D97706;
  --danger:        #DC2626;
  --danger-soft:   #FDE2E2;

  --selection:       #9000A8;
  --text-hover-edit: #F59E0B;
  --snap-guide:      #0891B2;
  --search-hit:      rgba(250, 204, 21, 0.45);
  --search-current:  rgba(249, 115, 22, 0.55);

  --page-shadow:    0 1px 3px rgba(26,18,32,.12), 0 4px 14px rgba(26,18,32,.08);
  --popover-shadow: 0 8px 24px rgba(26,18,32,.16);
  --glow:           0 0 18px rgba(144, 0, 168, .20);
}
```

**How the brand is applied**
- **Primary buttons** (Save in dialogs, "Use" signature, "Merge", empty-state "Open PDF…"): `background: var(--brand-gradient)`, white text, fully rounded pill (`border-radius: 999px`) like the site's CTAs, `box-shadow: var(--glow)` on hover.
- **Secondary buttons**: transparent with 1px `--border-strong`, pill-shaped, text `--text`; hover `--bg-muted`.
- **Active toolbar tool**: `--accent-soft` background + `--accent` icon (no gradient — keep the toolbar calm).
- **Big titles** (empty state, dialog hero text): gradient text via `background: var(--brand-gradient-text); -webkit-background-clip: text; color: transparent;`. Use sparingly.
- **Small uppercase labels** (sidebar section names, "QUICK LINKS"-style captions): 11px, letter-spacing .08em, `--accent-link`.
- **Cards / dialogs** in dark theme: `--bg-subtle` with 1px `--border`, 10–12px radius — same as the site's service cards.

Pages themselves are **always rendered as-is** (white paper) in both themes — never invert PDF content.

### 3.2 Annotation color palette (user-pickable)

Ink / text / shapes: `#000000` `#1F2937` `#2563EB` `#DC2626` `#16A34A` `#9000A8` (brand purple) `#EA580C` + custom.
Highlights: yellow `#FDE047`, green `#86EFAC`, blue `#93C5FD`, pink `#F9A8D4`, orange `#FDBA74` (applied at 35% opacity, multiply).
Signature ink: black `#111111`, blue `#1E3A8A` (default black).

### 3.3 Typography (UI)

- Font stack: `"Segoe UI Variable", "Segoe UI", system-ui, sans-serif` (native on Windows).
- Sizes: 12px (status bar, captions), **13px (default UI)**, 14px (dialog body), 16px (dialog titles), 20px (empty-state title).
- Weights: 400 regular, 600 semibold for titles and active tabs.
- Numbers in inputs use `font-variant-numeric: tabular-nums`.

### 3.4 Spacing, radius, motion

- Spacing scale (px): 2, 4, 8, 12, 16, 24, 32.
- Radius: 4px (inputs, small buttons), 6px (buttons, menus), 10px (dialogs, cards).
- Icon size 18px in toolbar, 16px elsewhere; stroke 1.75 (lucide).
- Toolbar buttons: 32px tall, 8px horizontal padding, icon + label (13px).
- Motion: 120–180ms `cubic-bezier(.2,.8,.2,1)`. Respect `prefers-reduced-motion` (disable slides/fades).

---

## 4. Components

### 4.1 Buttons
| Variant | Use | Style |
|---|---|---|
| Primary | Save in dialogs, "Place signature", "Merge" | `--accent` bg, white text |
| Secondary | Cancel, neutral actions | `--bg` bg, `--border` 1px |
| Ghost / toolbar | All toolbar tools | transparent; hover `--bg-muted`; active tool `--accent-soft` bg + `--accent` icon |
| Danger | Delete page, Discard changes | `--danger` text on ghost, or `--danger` bg in confirm dialogs |

All buttons: visible focus ring `2px solid var(--accent)` offset 2px; disabled at 40% opacity.

### 4.2 Toolbar groups (left → right)
1. **File**: Open, Save (split button ▾: Save, Save As…, Export pages…, Print)
2. **History**: Undo, Redo
3. **Tools** (mutually exclusive, radio behavior): Select (default), Add text, Edit text, Sign, Image, Shapes ▾ (Rectangle, Ellipse, Line, Arrow), Draw, Highlight, Whiteout, Stamps ▾ (✓ Check, ✗ Cross, 📅 Date)
4. **Pages ▾**: Rotate left/right, Insert blank page, Delete page, Merge PDFs…, Extract pages…
5. **View**: Find, Zoom out, zoom % dropdown (Fit width, Fit page, 50, 75, 100, 125, 150, 200, 300, 400), Zoom in

Each tool button has a tooltip: name + shortcut, e.g. "Add text (T)".

### 4.3 Tabs
- Shows filename; truncate middle at 24 chars (`contr…act.pdf`), full path in tooltip.
- Unsaved dot `●` replaces the close × until hover.
- Middle-click closes. Ctrl+Tab / Ctrl+Shift+Tab cycle. Ctrl+W closes. `+` opens file dialog.

### 4.4 Thumbnails sidebar
- Thumbnail width fits sidebar minus 24px; page number below (12px muted).
- Current page: 2px `--accent` border + `--accent-soft` label bg.
- Multi-select with Ctrl/Shift click. Drag to reorder: show a 2px accent insertion line between thumbnails.
- Right-click menu: Rotate right, Rotate left, Insert blank before/after, Duplicate, Extract…, Delete (danger).
- Pages with edits show a small 6px accent dot in the corner.

### 4.5 Properties panel (context-sensitive)

| Selection | Controls |
|---|---|
| Text box / replaced text | Font family (Sans, Serif, Mono, + bundled), Size (6–144, stepper), Color swatches, Bold, Italic, Align L/C/R, Line height, Opacity |
| Signature / image | Opacity, Lock aspect ratio toggle, Replace…, "Add date next to it" |
| Ink | Color, Thickness (1–12), Opacity |
| Shape | Stroke color, Fill color (none default), Stroke width, Opacity |
| Highlight | Color swatches |
| Whiteout | Fill color (default white, eyedropper) |
| Multiple | Align (left/center/right/top/middle/bottom), Delete |
| Nothing selected + Draw/Text tool active | Default settings for new objects of that tool (remembered) |

Footer of panel: `Bring forward` · `Send backward` · `Delete` (danger ghost).

### 4.6 Dialogs
- Centered modal, 10px radius, `--popover-shadow`, backdrop `rgba(0,0,0,.35)`.
- Width: small 400px (confirms), medium 560px (signature, merge), large 760px (extract with thumbnails).
- Title (16px semibold) + close ×. Footer right-aligned: Secondary then Primary. Esc = cancel, Enter = primary (except multiline fields).

### 4.7 Toasts
Bottom-center, above the status bar, auto-hide 3s (errors 6s with "Details"). Examples: "Saved contract.pdf", "Signature saved for reuse", "Couldn't save: file is open in another program".

### 4.8 Context menus
Right-click on object: Cut, Copy, Paste, Duplicate, Bring forward, Send backward, Lock, Delete.
Right-click on page background: Paste, Add text here, Add signature here, Rotate page, Delete page.

---

## 5. Viewer & on-page interaction

### 5.1 Z-order per page (bottom → top)
1. Page canvas (pdf.js render)
2. Text layer (transparent, for selection/search)
3. Form fields layer (native inputs, M9)
4. Edit overlay layer (user objects)
5. Interaction layer (selection handles, hover outlines, snapping guides)

When a creation tool (not Select/Highlight) is active, the text layer gets `pointer-events: none` so clicks go to the overlay.

### 5.2 Cursors
Select: default / `move` over objects. Add text: `text`. Draw: custom pen (crosshair fallback). Shapes/Whiteout: `crosshair`. Sign/Image/Stamps (placing): a ghost preview of the item follows the pointer at 60% opacity. Hand: `grab` / `grabbing` (Space held).

### 5.3 Selection handles
- Bounding box 1px `--selection`; 8 square handles 8×8px, white fill, 1px accent border; rotation handle 20px above top-center (circle).
- Shift while resizing = keep aspect (default ON for signatures/images; Shift toggles off).
- Arrow keys nudge 1pt; Shift+Arrow nudge 10pt.
- Snapping: to page edges, page center, and other objects' edges/centers within 4px screen distance; show 1px `--snap-guide` lines while snapping. Alt disables snapping.

### 5.4 Tool behaviors

| Tool | Behavior |
|---|---|
| **Select (V)** | Click selects object; drag empty area = marquee; double-click text box = edit text; Esc deselects. |
| **Add text (T)** | Click → creates auto-width text box with caret; drag → fixed-width box (wraps). Typing immediately. Click outside or Esc commits; empty box is removed. After commit, tool returns to Select (setting: "Stay in tool"). |
| **Edit text (E)** | Hover shows dashed `--text-hover-edit` outlines around text lines. Click → inline editor over the line with matched font size/color. Enter commits (Shift+Enter new line), Esc cancels. First use shows an info popover: "Edited text is placed over the original. The original stays in the file underneath — use real redaction tools for sensitive data." with "Got it". |
| **Sign (S)** | If saved signatures exist → small popover listing them (thumbnails) + "New signature…". Else opens SignatureDialog. After choosing → ghost follows cursor → click places at a default width of 160pt (drag to size). |
| **Image (I)** | Opens file dialog (png, jpg, jpeg, webp→converted to png) → ghost → click to place, fit within 50% page width. Also supports paste (Ctrl+V) of images from clipboard. |
| **Shapes (R)** | Drag to draw; Shift constrains (square/circle/45° lines). |
| **Draw (D)** | Press-drag-release = one stroke; strokes within 1.5s of each other group into one ink object. Pressure from pen tablets used if available. |
| **Highlight (H)** | Select text with pointer → highlight applied on release, using the text-layer quads. If on image-only area, falls back to drag-rectangle highlight. |
| **Whiteout (W)** | Drag rectangle; default white; eyedropper picks page background. |
| **Stamps** | ✓ / ✗ / Date place on click at 14pt default; Date uses format from settings (default `YYYY-MM-DD`). |
| **Hand (Space hold)** | Pan the viewer. |

### 5.5 Zoom & scroll
- Ctrl+wheel / pinch zooms around the pointer. Ctrl+0 fit page, Ctrl+1 actual size (100%), Ctrl+2 fit width, Ctrl+= / Ctrl+− steps.
- Default zoom on open: Fit width (capped at 150%). Remember per-file last page & zoom (setting).
- While zooming, scale the existing bitmap with CSS immediately, then re-render crisp after 150ms idle.

---

## 6. Key screens & flows

### 6.1 Empty state (no document)
Center of viewer:
```
          [ large document icon, 64px, --text-subtle ]
               Open a PDF to get started            (20px semibold)
        Drag & drop a file here, or                 (14px muted)
           [ Open PDF… ]  (primary)   [ Merge PDFs… ] (secondary)

        Recent files
        📄 contract.pdf       C:\Users\…\Documents    Yesterday
        📄 invoice-0412.pdf   C:\Users\…\Downloads    Dec 2
```
While dragging a file over the window: full-window overlay with 2px dashed accent border and "Drop PDF to open".

### 6.2 Signature dialog (560px)
```
┌ Create signature ─────────────────────────────────── ✕ ┐
│  [ Draw ]  [ Type ]  [ Upload ]          (segmented)   │
│ ┌────────────────────────────────────────────────────┐ │
│ │                                                    │ │
│ │          (drawing area 500×180, white,             │ │
│ │           baseline guide line at 70% height)       │ │
│ │  ───────────────────────────────────────────────   │ │
│ └────────────────────────────────────────────────────┘ │
│  Color ● ●   Thickness ──●──        [ Clear ]          │
│  ☑ Save this signature for later                       │
│                                   [ Cancel ] [ Use ]   │
└────────────────────────────────────────────────────────┘
```
- **Type tab**: text input "Your name", below it 4 preview cards in different script fonts; click to choose (selected = accent border).
- **Upload tab**: drop zone + "Choose image…"; after upload shows preview with checkbox "Remove background" (ON) and a sensitivity slider.
- Saved signatures appear as a row of cards above the tabs when ≥1 exists, each with a trash icon on hover.
- "Use" is disabled until something is drawn/typed/uploaded.

### 6.3 Save flow
- Ctrl+S on a file with a path → saves silently, toast "Saved". Title tab dot disappears.
- First save on a password-protected file → info dialog: "This PDF is password-protected. Tatbikati Reader will save an unprotected copy." [Cancel] [Save As…].
- Save failure (file locked, e.g. open in Acrobat) → error toast + dialog offering Save As.
- Closing a tab/window with unsaved changes:
```
┌ Save changes to "contract.pdf"? ───────────── ✕ ┐
│ Your changes will be lost if you don't save.     │
│            [ Don't save ] [ Cancel ] [ Save ]    │
└──────────────────────────────────────────────────┘
```

### 6.4 Merge dialog (560px)
List of files (icon, name, page count) with drag handles to reorder, "Add files…", remove ×. Option: "Merge into current document" / "Create new document". Primary: "Merge".

### 6.5 Extract pages dialog (760px)
Grid of thumbnails with checkboxes; range input ("1-3, 7, 9-12") stays in sync with selection; options: "Save as one PDF" / "One PDF per page"; ☐ "Delete extracted pages from this document". Primary: "Extract…" (opens save dialog / folder picker).

### 6.6 Find bar
Ctrl+F opens a floating bar at the top-right of the viewer (below toolbar): `[ 🔍 search…  ] 3 / 17  ↑ ↓  Aa  ✕`. Enter = next, Shift+Enter = previous, Esc closes and clears highlights. Results also listed in the sidebar Search tab with snippet + page number.

### 6.7 Password prompt
"This document is password-protected" + password field (show/hide eye) + [Cancel] [Open]. Wrong password → field shakes (respect reduced motion) and shows "Incorrect password" in `--danger`.

---

## 7. Keyboard shortcuts

| Action | Shortcut |
|---|---|
| Open | Ctrl+O |
| Save / Save As | Ctrl+S / Ctrl+Shift+S |
| Print | Ctrl+P |
| Close tab | Ctrl+W |
| Next / previous tab | Ctrl+Tab / Ctrl+Shift+Tab |
| Undo / Redo | Ctrl+Z / Ctrl+Y (also Ctrl+Shift+Z) |
| Cut / Copy / Paste / Duplicate | Ctrl+X / Ctrl+C / Ctrl+V / Ctrl+D |
| Delete selected | Delete / Backspace |
| Select all objects on page | Ctrl+A (when not editing text) |
| Find | Ctrl+F |
| Zoom in / out | Ctrl+= / Ctrl+− |
| Fit page / Actual size / Fit width | Ctrl+0 / Ctrl+1 / Ctrl+2 |
| Next / previous page | PageDown / PageUp (also → / ← when nothing selected) |
| First / last page | Home / End |
| Go to page | Ctrl+G (focuses page input in status bar) |
| Toggle sidebar | Ctrl+B |
| Tools | V Select · T Text · E Edit text · S Sign · I Image · R Shapes · D Draw · H Highlight · W Whiteout |
| Pan | Hold Space |
| Shortcut sheet | Ctrl+/ |

Single-letter tool shortcuts are disabled while typing in any input or text box.

---

## 8. States & feedback

| State | Treatment |
|---|---|
| Opening large file | Indeterminate progress bar (2px, accent) under toolbar; pages show skeleton (`--bg-muted` rectangle) until rendered |
| Saving | Save button shows spinner; app remains interactive but editing is locked (overlay cursor `progress`) until done |
| Unsaved changes | ● on tab, "Edits: N unsaved" in status bar, window title `● contract.pdf — Tatbikati Reader` |
| Corrupt / unsupported PDF | Empty-state area shows error icon + "This file couldn't be opened" + technical detail (collapsible) + [Open another file] |
| Scanned (image-only) PDF | Status bar chip "No selectable text" (info tooltip: OCR not available yet); Edit text tool disabled with tooltip explanation |
| Disabled tool | 40% opacity + tooltip explaining why |

---

## 9. Accessibility

- Every icon button has `aria-label` and tooltip.
- Full keyboard operation: Tab order TitleBar → Toolbar → Sidebar → Viewer → Properties → StatusBar. Toolbar uses roving tabindex with arrow keys.
- Objects on a page are focusable (Tab cycles through them when the viewer has focus); arrow keys nudge.
- Contrast: UI text ≥ 4.5:1 against its background in both themes.
- Respect Windows display scaling and `prefers-reduced-motion`; dark theme is the default, with `prefers-color-scheme` honored when the user picks "System" in settings.

---

## 10. Settings dialog (Ctrl+,)

- **General**: Theme (Dark (default) / Light / System); Default zoom (Fit width / Fit page / 100%); Remember last page & zoom per file; Stay in tool after placing.
- **Saving**: Keep a backup (.bak) on first save (ON); Flatten form fields on save (OFF); Date stamp format.
- **Signatures**: Manage saved signatures; default signature color.
- **About**: version, licenses (pdf.js, pdf-lib, fonts), link to project.

---

## 11. App icon & branding

- Icon: rounded square filled with the brand gradient (`#7C0092` → `#C714AE`, diagonal), white folded-corner page glyph with a small pen nib stroke across it. Provide a 1024×1024 PNG to `npm run tauri icon`.
- App name in title bar: "Tatbikati Reader". Installer name: "Tatbikati Reader Setup x.y.z.exe".
