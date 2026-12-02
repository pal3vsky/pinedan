# Research: "pretext" for pinedan

Researched 2026-12-02. Sources: GitHub API (`gh api repos/chenglou/pretext ...`), the repo's README.md, CHANGELOG.md, TODO.md, DEVELOPMENT.md, `src/layout.ts`, issue tracker, npm downloads API.

## 1. Which "pretext"?

**Almost certainly `chenglou/pretext`** (https://github.com/chenglou/pretext, npm `@chenglou/pretext`, site https://chenglou.me/pretext/). It is by far the biggest project of that name, it is the one being talked about in web/UI circles in 2026, and it is the only one that is about text layout in a browser.

Other projects named "pretext" that turned up:

| Project | What it is | Relevant to pinedan? |
|---|---|---|
| chenglou/pretext (51.1k stars) | JS/TS text measurement and line layout without DOM reflow | The intended one |
| PreTeXtBook/pretext (469 stars), plus PreTeXtPlus/pretext-plus-editor | XML authoring system for math textbooks, with a visual editor | No. Different domain (scholarly XML to HTML/PDF) |
| L4bF0x/PhishingPretexts, pretext-project | Social-engineering "pretexts" | No |
| matthewjdenny/preText | R package for text preprocessing | No |
| "Pretext tasks" (ML self-supervised learning papers) | Research term | No |

Projects built on chenglou/pretext that are close to the editor space: `BaselAshraf81/layout-sans` (flex/grid engine on Pretext, 69 stars), `wingleeio/ori` (virtualized note editor), `molang-dev/pretext-editor` (canvas code editor), `asbjornenge/react-pretext-editor`, `JubaKitiashvili/expo-pretext` (React Native port), `tornikegomareli/swift-pretextkit` (Swift port), `vladartym/always-fit-resume` (auto-fit resume, a good example of the "does it fit" use).

## 2. What it is

Pretext is a pure JS/TS library that answers "how tall will this paragraph be at width W, and where do the lines break?" without asking the DOM. DOM reads like `getBoundingClientRect` / `offsetHeight` force layout reflow, which is slow when done repeatedly. Pretext measures text pieces once with Canvas `measureText` (the browser's own font engine), caches the widths, and then does line breaking as plain arithmetic. You can then paint the result into DOM, Canvas or SVG.

Credits: grows out of Sebastian Markbage's older `chenglou/text-layout` research.

Uses the README lists: virtualized lists with exact heights, masonry, shrink-wrapped chat bubbles, text flowing around shapes, line clamp/ellipsis, preventing layout shift, and **development-time checks that labels don't overflow** without a browser layout pass.

## 3. API surface (v1.0.0)

Entry `@chenglou/pretext`:

- `prepare(text, font, { whiteSpace?: 'normal'|'pre-wrap', wordBreak?: 'normal'|'keep-all', letterSpacing?: number })` -> opaque `PreparedText`. One-time: normalize whitespace, segment at break opportunities, measure segments with canvas.
- `layout(prepared, maxWidth, lineHeight)` -> `{ height, lineCount }`. Pure arithmetic, the hot path; rerun on resize, never re-prepare.
- `prepareWithSegments(...)` -> handle that also exposes `segments`, `kinds`, `widths`.
- `layoutWithLines(prepared, maxWidth, lineHeight)` -> `{ height, lineCount, lines: { text, width, start, end }[] }`.
- `measureLineStats(prepared, maxWidth)` -> `{ lineCount, maxLineWidth }`.
- `measureNaturalWidth(prepared)` -> width with only hard breaks (like max-content).
- `walkLineRanges(prepared, maxWidth, onLine)` -> line widths/cursors without building strings (for binary-searching widths, shrink-wrap, balanced text).
- `layoutNextLine` / `layoutNextLineRange(prepared, maxWidth, cursor?)` -> one line at a time with a varying width (flow around floats/images).
- `materializeLineRange(prepared, range)` -> line text from a range.
- `clearCache()`, `setLocale(locale?)`.

Entry `@chenglou/pretext/rich-inline` (mixed fonts, chips, inline images as `{ width }` boxes):
`prepareRichInline(items, options)`, `layoutNextRichInlineLineRange`, `walkRichInlineLineRanges`, `materializeRichInlineLineRange`, `measureRichInlineStats`. Fragments carry `sourceStart`/`sourceEnd` (UTF-16 offsets back into each item's text).

Cursors are segment/grapheme indexes, not string offsets. The README explicitly says rich inline "is not a general CSS inline formatting engine".

## 4. How it works inside

- `prepare` runs `analysis.ts` (whitespace handling, segmentation), then `prepare.ts`/`measurement.ts` (canvas `measureText` per segment, per-font caches, capped at 262,144 segments).
- Break opportunities come from **each browser engine's own data**: since 1.0 it ships Chromium's, Firefox's (`gecko-line-breaks.ts`) and WebKit's line-break and grapheme tables, and picks an "engine profile" at runtime so lines break where that browser breaks them. Han kerning, emoji width correction (reads one DOM span per font), and `<html lang>` are the only DOM touches.
- `layout` / `line-break.ts` walk the cached widths with that engine's fitting rules (e.g. Chrome's 1/64 px fit grid). No string work, no measurement.
- Correctness is checked by a large browser harness: a 30 MB catalog of cases bisected in real Chrome/Firefox/Safari, a ~500 KB unit test file, and a "platform bugs" ledger. The development method is "browser as ground truth", heavily AI-assisted (README says so; repo has AGENTS.md).
- Size: main entry about 40 KB gzipped (95 KB min), rich-inline about 44 KB gzipped. About 23 KB of that is the per-engine break data.

## 5. Maturity

- Created 2026-03-07. 51,129 stars, 2,763 forks, 9 contributors, ~256 merged PRs, 143 issues total (67 open). Last push 2026-11-25.
- Releases: 0.0.4 (Apr 2026) through 0.0.9 (Sep 2026), then **1.0.0 on 2026-10-14**, roughly monthly. 1.0 had breaking API changes (argument order of `layoutNextLine`). Unreleased fixes already on main.
- npm: ~11.5M downloads in the last month (2026-11-02 to 12-01). Likely inflated by transitive use, but clearly widely adopted.
- License: MIT (GitHub shows NOASSERTION because LICENSE also bundles BSD and Unicode notices for the engine data).
- TODO.md says nothing is queued; remaining items are API-review decisions held by the maintainer. Read: mature core, slow-moving now.
- Top open issues: usage guide (#8), WCAG measurement use (#59), pluggable measuring outside browsers (#34), SSR (#123), **HTML layout (#44, open, not planned)**, source offsets/carets for editors (#90, #198, open).

## 6. Demos

Live at https://chenglou.me/pretext/ and more at https://somnai-dreams.github.io/pretext-demos/. In repo `pages/demos/`: accordion, bubbles (shrink-wrap), dynamic-layout (text around shapes), editorial-engine, ellipsis (line clamp, middle truncation), justification-comparison, markdown-chat (virtualized chat with a written guide), masonry, rich-note (mixed fonts/chips), variable-typographic-ascii.

## 7. Limitations

- **Not a CSS/HTML layout engine.** It lays out one paragraph (or one rich-inline paragraph) at a given width. No block layout, flex, grid, floats, margins, padding, images in flow (unless you pass box widths yourself), tables, or cascade. You must tell it the font string, px size, line height and content width.
- **CSS features supported:** `white-space: normal | pre-wrap`; `word-break: normal | keep-all`; `overflow-wrap: break-word` (which you must also set in CSS, since it isn't the default); `line-break: auto`; numeric px `letter-spacing`; `tab-size: 8`.
- **Not supported / will diverge:** `text-wrap: balance | pretty`, `hyphens: auto`, `hanging-punctuation`, `text-rendering: optimizeLegibility`, non-default `font-kerning` or `word-spacing`, `font-feature-settings`, `font-variant-*`, `font-variation-settings` (beyond what the font shorthand can say), `em`/`rem`/`%`/`clamp()` sizes (resolve to px yourself), user minimum-font-size settings, `system-ui`/`-apple-system` on macOS.
- **Fonts:** must prepare after web fonts load (`document.fonts.load(font, text)`), and `clearCache()` after a font arrives or after zoom changes (emoji). Generic families and missing glyphs can fall back to a font Pretext didn't measure; list a named font per script.
- **i18n:** strong. Engine-accurate breaking for CJK, Thai/Lao/Khmer/Myanmar (needs `Intl.Segmenter`), Arabic etc. Uses `<html lang>` only, not per-element `lang`.
- **Bidi:** gives no bidi levels or visual order. For mixed RTL/LTR paint each paragraph as one DOM element and let the browser order it.
- **Runtime:** needs Canvas 2D. In Bun/Node/jsdom `prepare` throws unless you supply a fake `OffscreenCanvas` with your own `measureText`, and then results are estimates. So it can't give browser-accurate answers in a Bun server or `bun test` without a real browser.
- **Editing:** no caret/hit-testing/selection APIs; source-offset mapping for plain text is still an open design question (#90, #198).

## 8. Where it could help pinedan, and where it can't

Context: pinedan edits real HTML/CSS in place inside the live page, via an injected overlay. The page is already rendered by a real browser. That decides almost everything.

| Pinedan idea | Pretext useful? | Why |
|---|---|---|
| Selection boxes, hover outlines, handles | No | Just `getBoundingClientRect()` on the one selected element. One read per interaction is cheap; Pretext doesn't know about boxes anyway. |
| Inline text editing (`contenteditable`) | No | The browser lays out the text you're editing for free. Pretext has no caret, selection or hit-testing. |
| "Will this heading still fit on one line?" warnings while typing | Marginal | Possible (`measureLineStats` on the new text at the element's width), but the live DOM already shows the result instantly, and you can read `scrollWidth > clientWidth` or count lines from the element's height. |
| Preview at other widths (phone / tablet / desktop) | No, use iframes | Real responsive behavior depends on media queries, `clamp()`/`vw` font sizes (this site uses `clamp(24px, 3.2vw, 36px)`), padding, flex/grid. Pretext only knows one paragraph at a width you hand it. Side-by-side iframes at 375/768/1280 px are exact and simple. |
| Overflow audit of all 37 pages ("any button label wrapping? any title overflowing on mobile?") | Weak | This is the README's "dev-time verification" use, but it needs a real browser anyway (Canvas), and the site's text sits in CSS boxes Pretext doesn't model. A headless browser (Playwright) loading each page at a few widths and checking `scrollWidth`/line counts is more accurate and no harder. |
| Canvas-drawn overlay UI | No real need | Overlay is a handful of boxes and panels; plain DOM in a shadow root is simpler and accessible. |
| Fancy layout of pinedan's own UI (e.g. shrink-wrapped tooltips, virtualized long file list) | Tiny | 37 files and a few panels don't need virtualization. |
| Matches the site's text CSS? | Partly | Site uses Google Fonts Oxygen/Raleway (named fonts, good), but also `letter-spacing: -0.01em` (em, must convert), `font-size: 90%`, `clamp()` sizes, and Helvetica Neue/sans-serif fallbacks. Every one of those is extra glue code before Pretext's numbers are trustworthy. |

**Honest verdict:** Pretext is excellent, mature and well-tested, but it solves "know text height without asking the DOM, many times per frame" (chat lists, canvas/SVG text, games, masonry). Pinedan works inside a page the browser has already laid out, touches one element at a time, and cares about real CSS (cascade, media queries, `clamp()`), so the DOM is both cheaper to code against and more correct. Pretext adds ~40 KB and font/zoom/cache handling for little gain. It also does nothing for pinedan's hardest problem, writing minimal diffs back to HTML/CSS source.

Recommend: **do not adopt for v1.** Revisit only if pinedan grows a feature that must predict text layout without rendering it, e.g. a canvas "site map" of all pages with live text thumbnails, or a fast "fit text to box" helper (like always-fit-resume). For responsive previews use iframes at fixed widths; for overflow checks use the live DOM or a headless browser.

## Sources

- Repo: https://github.com/chenglou/pretext
- README: https://github.com/chenglou/pretext/blob/main/README.md
- Changelog (1.0.0 notes, sizes, speed): https://github.com/chenglou/pretext/blob/main/CHANGELOG.md
- TODO / open design questions: https://github.com/chenglou/pretext/blob/main/TODO.md
- Development and engine data: https://github.com/chenglou/pretext/blob/main/DEVELOPMENT.md
- Platform bugs ledger: https://github.com/chenglou/pretext/blob/main/PLATFORM_BUGS.md
- Source entry: https://github.com/chenglou/pretext/blob/main/src/layout.ts
- Demos: https://chenglou.me/pretext/ and https://somnai-dreams.github.io/pretext-demos/
- Markdown chat walkthrough: https://github.com/chenglou/pretext/blob/main/pages/demos/markdown-chat.md
- Issues: #44 HTML layout https://github.com/chenglou/pretext/issues/44, #90 source spans https://github.com/chenglou/pretext/issues/90, #198 carets/copy https://github.com/chenglou/pretext/issues/198, #59 WCAG https://github.com/chenglou/pretext/issues/59
- npm: https://www.npmjs.com/package/@chenglou/pretext (downloads via https://api.npmjs.org/downloads/point/last-month/@chenglou/pretext)
- Predecessor: https://github.com/chenglou/text-layout
- Other "pretext": https://github.com/PreTeXtBook/pretext, https://github.com/BaselAshraf81/layout-sans, https://github.com/vladartym/always-fit-resume
