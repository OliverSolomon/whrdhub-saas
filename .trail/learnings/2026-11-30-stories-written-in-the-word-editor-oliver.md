---
title: "Stories written in the Word editor are stored in the normal story body and shown to readers in an isolated box, so they look exactly as designed"
author: Oliver
date: 2026-11-30
branch: feat/permanent-file-links
cost: { minutes: 20, tokens: 226453 }
id: l-1a050255
scope: repo
status: active
src: agent
touches:
  - lib/word-story.ts
  - components/blog/word-story-view.tsx
  - components/editor/word-story-dialog.tsx
  - components/editor/story-body.tsx
  - components/editor/rich-text.tsx
  - "app/blog/[slug]/page.tsx"
  - app/actions/content.ts
  - next.config.ts
---

## Decided
A story can be written in the simple editor or the Word editor (WordCraft, @gamine/wordcraft-react). A Word story is kept in blogs.body as one wrapper: <div data-word-story data-source="<saved .docx>"><style>…</style><div class="wc-page">…HTML…</div></div>, and blogs.body_format is set to "word". The .docx is kept so the story reopens exactly; the HTML is what readers see. Readers get it inside a shadow root (declarative on the server, attached on the client), so the site's styles cannot change it. No database change was needed: body_format already existed (006).

In the code: lib/word-story.ts (format, sanitising, text), components/editor/story-body.tsx (the choice), components/editor/word-story-dialog.tsx (the editor, loaded only when opened), components/blog/word-story-view.tsx (reader).

## Tried and ruled out
- Showing readers the editor itself in view mode: a 12 MB download per reader, drawn on a canvas, so no search indexing or accessibility.
- A new column for the .docx address: migrations here are applied by hand, so a missing column would break saving.

## Watch out
- The editor needs 'wasm-unsafe-eval' in script-src and cdn.jsdelivr.net in connect-src (fonts); both are in next.config.ts.
- Anything stripping HTML to count words must drop <style> blocks first: use storyText().
- The package is kept current by .github/workflows/wordcraft-update.yml (weekly). It needs Actions write permission and "allow Actions to create pull requests" in the repo settings.
