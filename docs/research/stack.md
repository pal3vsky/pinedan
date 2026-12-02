# pinedan: tech stack research

Date: 2026-12-02. Versions come from `npm view` and repo activity from `gh api`, both checked today. Bundle sizes and parser behaviour were measured locally with Bun 1.3.14 against the real `site/` folder. Latest Bun is 1.4.5; Ben's machine is still on 1.3.14. Anything marked **[unverified]** came from docs or secondary sources, or from memory, and was not tested here.

## TL;DR

**Build the editor as an editor shell page with the site in a same-origin iframe. Write the UI in Preact 11 + @preact/signals (TSX) and bundle it with Bun's own JSX transform, so no framework plugin is needed. On the server, use Bun.serve with parse5 (source locations) plus magic-string for HTML, postcss for CSS, `Bun.$` running system git, and `Bun.Image` for images.**

Runner-up: vanilla TS or Lit web components in the same iframe shell.

## 1. Architecture decision: iframe shell instead of injecting an overlay into the page

The brief assumes an overlay injected into the page. I recommend switching that around: put the editor at `/__pinedan/` and load the site in a **same-origin iframe** served by the same Bun server.

| Concern | Inject overlay into the page (Shadow DOM) | Editor shell + same-origin iframe |
|---|---|---|
| Page CSS leaking into the UI | Shadow DOM blocks selectors, but inherited properties (font, color, line-height) and `:root` custom properties still get through. Needs `:host{all:initial}` and care with `@font-face`. | None. The UI is a separate document. |
| UI CSS/JS leaking into the page | Shadow DOM CSS is contained, but global listeners, `z-index` wars, and the page's own scripts can still clash. | None. Only highlight boxes and `contenteditable` toggles touch the page. |
| DOM access | Direct | Direct as well, because same-origin `iframe.contentDocument` behaves like local DOM. |
| Selection outlines | Inside the shadow root, positioned over the page | Drawn in the shell over the iframe using `getBoundingClientRect()` plus the iframe offset, or inside the iframe in a tiny shadow host |
| Bundle size matters? | Yes, because it ships into every page | Hardly. It is a local tool and the page stays clean. |
| Responsive preview (phone width) | Hard | Free: resize the iframe |
| Prior art | Browser extensions, Storybook addons | Webflow, Builder.io, GrapesJS, Puck **[unverified that all use iframes]** |

This choice also makes the framework decision less critical, because style isolation comes from the iframe and no longer from the framework.

**Mapping DOM to source.** When the server serves a page into the iframe, it parses the file with parse5 and uses magic-string to insert `data-pd="<id>"` on every start tag, keeping an id → `{file, startTag, endTag, children offsets}` table. The id-tagged copy exists only in memory. Every write targets the original file text through the stored offsets. parse5 follows the WHATWG spec, so its tree has the same shape as the browser's DOM (implicit `<tbody>`, auto-closed `<p>`, and so on). htmlparser2's tree does not, so path-based mapping would break with it.

## 2. Editor UI framework comparison

Sizes are min+gzip for a hello-world counter rendered into a shadow root, built with `bun build --production --target browser`.

| Option | Version (npm) | Measured gz | Style isolation | Reactivity for panels/undo | Bun build/dev-loop | bun test | Ecosystem (palette/hotkeys/color) | Longevity / activity | AI codegen |
|---|---|---|---|---|---|---|---|---|---|
| Vanilla TS + DOM | n/a | **0.2 KB** | Manual shadow root | Manual: hand-rolled store + events | Perfect | Easy with happy-dom | Framework-agnostic libs only | Forever | Good but verbose; gets messy as panels grow |
| Lit (web components) | 3.3.3 (May 2026; 4.0 only `pre`) | **5.9 KB** | Best in class: native shadow DOM + `static styles` | Reactive properties; signals via `@lit-labs/signals` **[unverified current]** | Works out of the box (decorators optional) | OK; shadow DOM makes queries more verbose | Web-component ecosystem (vanilla-colorful) | Google-backed, slower release cadence | Good |
| **Preact 11 + Signals** | preact 11.2.0, @preact/signals 2.11.4 | **8.5 KB** | Render into a shadow root or iframe; any CSS approach | **Excellent**: signals give an undo/redo history store and fine-grained panel updates | **Zero plugins**: Bun transpiles JSX natively (`jsxImportSource: preact`) | `@testing-library/preact` 3.2.6 + happy-dom 21 | React ecosystem via `preact/compat` **[unverified per lib]**, and tinykeys/vanilla-colorful | Very active (pushed today, 39k stars) | **Excellent**: JSX/React idioms are what models know best |
| React 19 | 19.3.1 | 67.8 KB | Same as Preact | Hooks; needs a store (zustand etc.) for undo | Zero plugins | Testing Library | Largest (cmdk, radix, react-colorful) | Safest long-term | Excellent |
| Vue 3.5 (Vapor) | 3.5.46 stable; 3.6 still `rc.17`, Vapor **not stable** | 26.8 KB (runtime + `h()`, no SFC) | Same | Refs are great | SFCs need a plugin: `bun-plugin-vue` 1.0.0 (Jan 2025, stale); `unplugin-vue` 8.0.1 targets Vite/Rollup **[unverified in Bun]** | OK | Good | Active | Good |
| Svelte 5 (runes) | 5.60.0 | 22.8 KB (precompiled component, Bun bundler) **[likely smaller with Vite; unverified]** | Scoped CSS by default | Runes are pleasant | Official `bun-plugin-svelte` 0.0.6, last published Mar 2025: **stale** | Must precompile `.svelte` for bun test | Medium | Very active | Medium: runes vs Svelte 4 confusion |
| Solid 2.x | solid-js 2.0.4 (stable, Nov 2026), DOM in `@solidjs/web` | 19.4 KB with `@solidjs/h` hyperscript **[compiled JSX probably much smaller; unverified]** | Same | Best-in-class fine-grained | JSX needs `babel-preset-solid`; `bun-plugin-solid` 1.0.0 is from 2023. Latest preset on npm is 1.9.19, **unclear whether it supports Solid 2** | Needs a transform | Small | Active; 2.0 is a major break | **Poor right now**: the package's own CHEATSHEET warns that models confuse 2.0 with 1.x and React |

**Why Preact wins here.** It is the only option that is all of the following:

- JSX compiled by Bun itself (no plugin, no Babel, and `bun build` / `bun test` / Bun HTML imports just work)
- small
- equipped with a first-class signals store, which suits undo/redo (an op log of `{file, range, before, after}` in a signal)
- easy for AI codegen

React costs about 60 KB more for no gain in a single-user local tool. Svelte, Vue SFCs and Solid all depend on bundler plugins that are stale or unofficial in Bun. Lit is a credible alternative but has weaker ergonomics for app-like panel state.

### UI building blocks

| Need | Pick | Version / activity | Notes |
|---|---|---|---|
| Hotkeys | **tinykeys** | 4.0.1 (Sep 2026), 1.0 KB gz measured | `$mod+K` maps to Cmd on macOS. Bind on both the shell `window` and `iframe.contentWindow`. |
| Command palette | **Hand-roll** (about 150 lines of Preact plus a small fuzzy matcher) | cmdk 1.1.1, last release Aug 2025 (React-only); ninja-keys 1.2.2, dead since 2022 | No framework-agnostic option is actively maintained. |
| Color picker | Native `<input type=color>` (macOS system picker), with **vanilla-colorful** as an upgrade | vanilla-colorful 0.7.2 (no release since 2022, repo touched Oct 2026), 2.9 KB gz measured | Native has no alpha channel. Add vanilla-colorful only if Dan needs alpha. |
| DOM for tests | **happy-dom** + `@happy-dom/global-registrator` | 21.0.4 (Oct 2026) | Officially documented with bun test **[docs claim, unverified for v21]** |

## 3. Server-side pieces

| Concern | Recommendation | Version | Alternatives and why not |
|---|---|---|---|
| Server | `Bun.serve()` with `routes`. Serve the shell via an HTML import (`import shell from "./ui/index.html"`) so Bun bundles the Preact UI on demand and gives HMR while developing pinedan. Serve site files with `{ dir }` routes (new in 1.4). | Bun 1.4.5 | Bun's fullstack dev server is documented as "work in progress". **[unverified]**: HTML imports from inside `node_modules/pinedan` when installed as a git dependency. Fallback is to `Bun.build()` the UI at startup. |
| HTML parse | **parse5** with `sourceCodeLocationInfo: true` | 8.1.1 (Nov 2026). Note that `github.com/parse5/parse5` is **archived** and active development is at `github.com/inikulin/parse5` (pushed Nov 30 2026). | htmlparser2 12.0.0 is fast and has `startIndex`/`endIndex`, but it is not spec-compliant, so its tree does not match the live DOM. Bun's `HTMLRewriter` streams and has no offsets or tree, but it is ideal for the read-only injection step. |
| HTML patch | **magic-string** applying edits at parse5 offsets (the original file is never re-serialized) | 1.4.5 (Oct 2026) | Re-serializing with parse5 would normalize quotes, attributes and whitespace, which causes big diffs. Plain `string.slice` also works, but magic-string handles many edits against the original offsets. |
| CSS | **postcss** (preserves `raws`) | 8.5.34 (Nov 2026; no v9 tag) | **lightningcss 1.33.0 does not preserve source**: it reprints everything. |
| File watching / live reload | `fs.watch(dir, {recursive:true})` (FSEvents on macOS) plus one WebSocket on `Bun.serve` that pushes "reload file X". Ignore echoes of pinedan's own writes using a short write-token set. | built-in | chokidar is unnecessary. |
| Git | **`Bun.$` shelling out to system `git`** (status, add, commit, push). It uses Dan's existing macOS keychain or `gh` credential helper. | built-in | isomorphic-git 1.45.0 is active, but it needs its own HTTP auth/token handling for push and is slower. simple-git 4.1.0 adds nothing over `Bun.$`. **Risk:** Dan needs Xcode Command Line Tools for `git` (he already pushes to main, so probably fine). |
| Images | **`Bun.Image`** (`Bun.file(p).image().resize(w,h,{fit:"inside"}).jpeg({quality})`): decode, resize, rotate and encode JPEG/PNG/WebP/GIF, plus HEIC/AVIF on macOS | Bun ≥1.3.14 (Bun.Image appeared in 1.3.14 per secondary source; stable in 1.4) | sharp 0.35.6 is mature, but it is a native addon and dependency. Use it only if Bun.Image falls short. HEIC input matters because iPhone photos arrive as HEIC. |
| Tests | `bun test --coverage`, with fixture copies of real site files and golden-diff assertions (edit → `git diff` line count) | built-in | — |
| Optional | `Bun.WebView` (new in 1.4: headless WebKit on macOS) for end-to-end tests of the shell without Playwright **[unverified for this use]** | 1.4 | Playwright is heavier. |

### Fidelity experiment on the real site (measured)

- **parse5 locations:** across all 37 HTML files in `site/`, parse5 returned a `sourceCodeLocation` for all 1,796 elements (0 missing). Replacing the first text node in each file with magic-string at those offsets succeeded in 37/37 files, and only the targeted range changed.
- **postcss:** `parse(css).toString()` is byte-identical for `site/classic.css`. Appending one declaration changed 1 line.
- **lightningcss:** a round trip of the same file (non-minified) changed 226 lines. It is unsuitable for write-back.

## 4. Recommendation

**pinedan v1 stack:**

- **Runtime:** Bun ≥1.4 (Ben is on 1.3.14; Bun.Image works there too, but `{dir}` routes and WebView need 1.4).
- **Shell:** `/__pinedan/` editor shell with the site in a same-origin iframe.
- **UI:** Preact 11 + @preact/signals, TSX via Bun's native transform, plain CSS in the shell document.
- **UI libraries:** tinykeys for hotkeys, a hand-rolled command palette, and the native color input.
- **HTML:** parse5 locations + magic-string splices, with `data-pd` ids injected only in served copies.
- **CSS:** postcss.
- **Watch and reload:** `fs.watch` + WebSocket.
- **Git:** `Bun.$` running git.
- **Images:** `Bun.Image`.
- **Tests:** bun test + happy-dom + golden-diff fixtures.

Runtime dependencies total about 5: preact, @preact/signals, tinykeys, parse5, magic-string, postcss.

**Reasoning.** Surgical source edits are the core risk, and the parse5 + magic-string + postcss trio is proven here on Dan's actual files. The iframe shell solves style isolation structurally, so the UI framework can be chosen for ergonomics. Preact + signals is the most ergonomic option that needs no plugins, stays tiny, and is the easiest for AI-assisted development.

**Runner-up:** the same server stack with **Lit 3** web components in the shell (or vanilla TS for the overlay parts). It has fewer concepts and is standards-only, but panel state and undo wiring need more code.

## 5. Risks

1. **The fullstack dev server and HTML imports are labelled WIP** in Bun docs. Pin the Bun version and keep a `Bun.build()` fallback for the UI bundle.
2. **Git-dependency install** (`github:pal3vsky/pinedan`): Bun runs no build step for git deps by default **[unverified for current Bun]**, so ship TS source and let Bun transpile at runtime (fine for Bun), or commit built output.
3. **parse5 repo move:** the canonical repo is now `inikulin/parse5`. It is still actively maintained but effectively has a single maintainer.
4. **Script-generated DOM:** anything the page creates at runtime has no `data-pd` id. These elements must be shown as read-only.
5. **Repeated markup** (nav/footer across 37 files, issue #8) is not solved by any library. It needs a "same snippet in N files" multi-patch feature.
6. **Preact compat gaps:** React-only libraries (cmdk, radix) may not work under `preact/compat` **[unverified]**. The plan avoids depending on them.
7. **Bun 1.4 is a Rust rewrite** (Aug 2026). Some community doubt was reported, but 1.4.1–1.4.5 shipped many fixes. Pin a known-good version.
8. **Measured bundle sizes are Bun-bundler hello-worlds.** Svelte and Solid figures may be overstated relative to their native toolchains.

## Sources

- npm registry (`npm view`), checked 2026-12-02: bun 1.4.5, parse5 8.1.1, htmlparser2 12.0.0, magic-string 1.4.5, postcss 8.5.34, lightningcss 1.33.0, lit 3.3.3, preact 11.2.0, @preact/signals 2.11.4, react 19.3.1, vue 3.5.46 (3.6.0-rc.17), svelte 5.60.0, solid-js 2.0.4, sharp 0.35.6, isomorphic-git 1.45.0, simple-git 4.1.0, tinykeys 4.0.1, cmdk 1.1.1, ninja-keys 1.2.2, vanilla-colorful 0.7.2, happy-dom 21.0.4, @testing-library/preact 3.2.6, bun-plugin-svelte 0.0.6, bun-plugin-solid 1.0.0, bun-plugin-vue 1.0.0, babel-preset-solid 1.9.19
- GitHub activity (`gh api repos/...`): https://github.com/oven-sh/bun, https://github.com/inikulin/parse5, https://github.com/parse5/parse5 (archived), https://github.com/fb55/htmlparser2, https://github.com/Rich-Harris/magic-string, https://github.com/postcss/postcss, https://github.com/parcel-bundler/lightningcss, https://github.com/lit/lit, https://github.com/preactjs/preact, https://github.com/preactjs/signals, https://github.com/vuejs/core, https://github.com/vuejs/vue-vapor (archived), https://github.com/sveltejs/svelte, https://github.com/solidjs/solid, https://github.com/lovell/sharp, https://github.com/isomorphic-git/isomorphic-git, https://github.com/jamiebuilds/tinykeys, https://github.com/web-padawan/vanilla-colorful, https://github.com/pacocoursey/cmdk, https://github.com/capricorn86/happy-dom
- Bun 1.4 release notes: https://bun.com/blog/bun-v1.4
- Bun fullstack dev server / HTML imports: https://bun.com/docs/bundler/fullstack
- Bun.Image docs: https://bun.com/docs/runtime/image and https://bun.sh/reference/bun/Image/resize
- Bun.Image vs sharp (secondary, performance claims unverified): https://www.geeky-gadgets.com/bun-image-api-replaces-sharp/
- Bun 1.4 Rust rewrite coverage (secondary): https://alternativeto.net/news/2026/8/bun-1-4-lands-rust-rewrite-and-zero-external-dependencies-mark-major-milestone-for-devs/
- Vue 3.6 / Vapor status (conflicting secondary sources; npm dist-tags are authoritative): https://dev.to/aloisseckar/new-in-vue-november-2026-4l2m, https://0.vuetifyjs.com/guide/integration/vapor
- Solid 2.0 AI-codegen warning: `node_modules/solid-js/CHEATSHEET.md` in solid-js@2.0.4
- pinedan open design issues #1–#11: https://github.com/pal3vsky/pinedan/issues
