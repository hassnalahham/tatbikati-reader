# CLAUDE.md
This repo is Tatbikati Reader, a Tauri 2 + React + TS desktop PDF editor.
- Source of truth: docs/PLAN.md (architecture, milestones) and docs/DESIGN.md (UI/UX). Read both before coding.
- Build one milestone at a time (PLAN.md §8). Don't start the next milestone until the current one's ✅ checks pass.
- After each change run: `npm run typecheck` and `npm test`. With `npm run dev` running, `npm run e2e` drives the UI in headless Edge.
- Keep edits non-destructive (PLAN.md §5, §6.1). All coordinates go through `src/lib/pdf/coords.ts` (mirrors pdf.js PageViewport).
- On-screen overlays and the exporter share geometry/fonts (`lib/geometry.ts`, `lib/pdf/fonts.ts`) — change both sides together.
- Dev shortcut: http://localhost:1420/?open=/tests/fixtures/sample.pdf opens a fixture in the browser build.
- Windows is the target OS. Run the app with `npm run tauri dev` (needs Rust).
- When a milestone is done, update the checklist at the bottom of docs/PLAN.md.
