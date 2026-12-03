# Blocks

The saved file is plain HTML. pinedan reads blocks straight out of it and edits it by splicing source ranges. There is no JSON model, sidecar, or build step.

A block is any element with a `data-block` attribute. Attributes, not classes, so blocks never collide with a site's existing CSS (Dan's site already uses `.text`, `.row`, `.grid`, `.stack`). Styling lives in `site.css` and the image lightbox in `site.js`; pinedan writes both into the site (`src/kit/`) so the site works without pinedan. A site's own look lives in `theme.css` (see [Theme](#theme)). Markup is produced by `src/kit/templates.ts`.

## Tree

```
body
├─ header[data-block=band][data-role=header]   first; height draggable; holds text/image + tabs
├─ main
│  └─ section[data-block=band]                  any number
└─ footer[data-block=band][data-role=footer]   last
```

Every band has exactly one inner wrapper, which is a **flow**: its children stack top to bottom.

```
band > div[data-inner] > flow of: text | image | embed | grid | gallery | spacer | divider | tabs (header only)
grid > div[data-block=cell] × (rows × cols, max 3 × 3)
cell > flow of: text | image | embed | gallery | spacer | divider      (no nested grids in v1)
gallery > figure[data-block=image] × any number
```

## Markup

```html
<header data-block="band" data-role="header" data-layout="split" style="--band-h: 120px">
  <div data-inner>
    <div data-block="text"><p><a href="./">dan freder</a></p></div>
    <nav data-block="tabs">
      <a href="./" aria-current="page">installation</a>
      <a href="photo--video.html">photo &amp; video</a>
    </nav>
  </div>
</header>
<main>
<section data-block="band" data-align="center">
  <div data-inner>
    <div data-block="text"><h2>Title</h2><p>Body with <strong>rich</strong> text.</p></div>
    <div data-block="grid" data-cols="3" style="--cell-ratio: 4/3">
      <div data-block="cell">
        <figure data-block="image"><a href="images/x/a.jpg"><img src="images/x/a.jpg" alt="…" loading="lazy"></a><figcaption>Caption</figcaption></figure>
      </div>
      <div data-block="cell">
        <div data-block="embed" data-src="https://youtu.be/ID" style="--ratio: 16/9">
          <iframe src="https://www.youtube-nocookie.com/embed/ID" title="…" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
        </div>
      </div>
      <div data-block="cell">
        <a data-block="embed" data-kind="link" href="https://example.com">example.com</a>
      </div>
    </div>
    <div data-block="gallery" data-cols="4" style="--cell-ratio: 4/3">
      <figure data-block="image"><a href="images/x/b.jpg"><img src="images/x/b.jpg" alt="…" loading="lazy"></a></figure>
      <figure data-block="image"><a href="images/x/c.jpg"><img src="images/x/c.jpg" alt="…" loading="lazy"></a></figure>
    </div>
    <div data-block="spacer" style="--size: 48px"></div>
    <hr data-block="divider">
  </div>
</section>
</main>
<footer data-block="band" data-role="footer">
  <div data-inner>
    <div data-block="text"><p>Montréal</p></div>
  </div>
</footer>
```

Formatting (what `templates.ts` writes, so structural edits can splice predictably):
- Two spaces per nesting level. Children of `body` and `main` are not indented; everything inside a band is.
- Containers (band, `data-inner`, grid, cell, gallery, tabs, iframe embed) put the open tag, each child, and the close tag on their own lines. An empty container is one line: `<div data-inner></div>`.
- Leaf blocks (text, image, link embed, spacer, divider) are one line. Text inner HTML is written as given; captions, labels, titles and attributes are escaped.
- Attribute order: `data-block`, `data-role`/`data-kind`, `data-layout`, `data-cols`, `data-stack`, `data-align`, `data-gutter`, `data-tone`, `data-src`/`href`, `style`. Custom properties in `style` are `--name: value` joined by `; `.

| Block | Element | Data | Notes |
|---|---|---|---|
| band | `header` / `section` / `footer` | `data-role`, `data-layout="split"`, `data-align`, `data-gutter="none"`, `data-space` (`s` / `m` / `l` vertical padding), `style="--band-h"` (header, a min-height; content vertically centered), `--band-bg` | `data-inner` is the max-width container, centered unless the band's `data-align` is `left` or `right`; `data-gutter="none"` drops its side padding (a band inside a body the theme already pads) |
| text | `div` | `data-align`, `data-tone="muted"` | inner HTML subset: `p h1 h2 h3 strong em u small a br ul ol li`; edited in place with Tiptap |
| image | `figure` | `data-align` | `img` with `src alt loading`; optional wrapping `a`; optional `figcaption` |
| embed | `div` (iframe) or `a` (`data-kind="link"`) | `data-src` = URL the user pasted, `--ratio` | providers: YouTube, Vimeo, SoundCloud, Bandcamp, generic site |
| grid | `div` | `data-cols` 1–3, `data-stack="never"`, `style="--cell-ratio: 4/3; --columns: 3fr 2fr"` | rows = cells / cols; collapses to 1 column on phones unless `data-stack="never"`; `--cell-ratio` makes every cell image full-width and cropped (`object-fit: cover`) to that ratio; `--columns` replaces the equal columns with any `grid-template-columns` value (`3fr 2fr`, `1fr 2fr`, `repeat(4, minmax(0, 1fr))`) above phone width |
| gallery | `div` | `data-cols` 2–4 (default 3), `style="--cell-ratio: 1"` | any number of image blocks and nothing else; goes in flows and in cells; every image fills its column; `--cell-ratio` crops all to that shape (`object-fit: cover`); 3 and 4 columns become 2 at `max-width: 640px`, and every gallery is 1 column at `max-width: 360px` |
| cell | `div` | `data-align` | |
| tabs | `nav` | | one `a` per page, same on every page; `aria-current="page"` on the current one |
| spacer | `div` | `style="--size"` | |
| divider | `hr` | | |

`data-align` = `left | center | right` on any block. Text: `text-align`. Containers: also aligns child blocks (flex `align-items`). Both inherit: a centered band centers the blocks in its grid cells until a cell sets its own `data-align`. On a band, `left` and `right` also pin the `data-inner` container to that side of a wide screen instead of centering it (a page whose content hugs the left edge: give every band `data-align="left"`). Grids, iframe embeds, spacers and dividers always span the full width. Text blocks are capped at `--measure`.

Patterns:
- **Header with the name left and tabs right**: `data-layout="split"` on the header band lays its blocks out in a row, spread to both ends and vertically centered; at `max-width: 640px` they stack. Works on any band (a footer with two lines left and right).
- **Meta lines** (a year, a credit): a text block with `data-tone="muted"` uses `--color-muted`; `<small>` anywhere uses `--text-sm`.
- **Prev / next pager**: a 2-column grid with `data-stack="never"`, the previous link in the first cell and the next link in a `data-align="right"` cell (`pager()` in `templates.ts`). It stays one row on phones.
- **Uneven columns** (media 60 / text 40): `--columns: 3fr 2fr` on the grid.
- **Photo set**: a gallery, not a grid; the grid is for layout and stops at 3 × 3. A project row (video and photos left, text right) is a 2-column grid whose media cell holds the embed and a gallery.

## Pages

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page title</title>
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="site.css">
<link rel="stylesheet" href="theme.css">
<script src="site.js" defer></script>
</head>
<body>
…header, main, footer…
</body>
</html>
```

Links to `site.css`, `theme.css`, `site.js`, images and other pages are relative (GitHub Pages project sites, and `scripts/check.ts` enforces it). The `description` meta and the icon link are optional.

## Theme

`pinedan new <dir> [--name "Site Name"]` writes `index.html`, `site.css`, `site.js`, `theme.css` and `favicon.svg`, and runs `git init` unless the folder is already inside a repository. It refuses a folder that has anything in it.

- `site.css` and `site.js` are the kit. `pinedan update-kit <siteDir>` overwrites both with the current kit and prints `created`, `updated` or `unchanged` for each. It never touches `theme.css`.
- `theme.css` is the site's own: linked after `site.css`, it redefines tokens on `:root` (same specificity, later wins) and can hold any extra rules. The kit's rules are all `:where()`, so a plain selector in the theme beats them.
- Fonts: put `@import` first in `theme.css`, then point the tokens at the family:

```css
@import url("https://fonts.googleapis.com/css2?family=Oxygen:wght@400;700&family=Raleway:ital,wght@0,400;0,700;1,400&display=swap");

:root {
  --font-body: "Raleway", sans-serif;
  --font-heading: "Oxygen", sans-serif;
}
```

  Self-hosted fonts work the same way with `@font-face { font-family: "Name"; src: url("fonts/name.woff2") format("woff2"); font-display: swap; }`; the URL is relative to `theme.css`.
- Several looks in one site: a page whose `<body>` has `data-theme="name"` takes its tokens from `[data-theme="name"] { … }` in `theme.css`, laid over `:root`. The theme panel reads and writes the tokens of the open page's look (in `[data-theme="name"]` rules that hold only declarations; it adds one when missing). Rules for one look go under its selector too.
- Dark tokens for `<html data-theme="auto">` live in `site.css` under `:root[data-theme="auto"]`, which outranks a plain `:root`; a theme that wants its own dark colours writes the same selector inside `@media (prefers-color-scheme: dark)`.

## Adopting a legacy site

`pinedan adopt <siteDir> [--plan] [--drop-legacy-css] [--theme <name|file.css>]` adopts every page (the same steps as the editor's Adopt command), writes `site.css` and `site.js`, creates `theme.css` when missing (from `--theme`: a bundled theme in `src/kit/themes/` by name, or any css file) and links it on every page, then prints each page's steps. `--plan` prints only. `--drop-legacy-css` removes each page's own local stylesheets (remote fonts stay). When the pages use more than one legacy stylesheet, each page's `<body>` is marked `data-theme="<look>"`, named after its stylesheet (`classic.css` → `classic`, `benslop/style.css` → `benslop`). Running it again changes nothing.

Besides blocks, adopt keeps what the legacy markup says about layout: `row wide` / `row third` / `about` columns become `--columns`, a body header or footer with two or three children becomes `data-layout="split"`, `.meta` / `.quiet` lines become `data-tone="muted"` text, the classic header is centered, and a `nav` of ← / → links becomes the pager grid.

## Responsive

Built into `site.css`, never per page:
- theme tokens on `:root` (defaults in `site.css`, overrides in `theme.css`): `--font-body`, `--font-heading`, `--color-text`, `--color-muted`, `--color-line`, `--color-bg`, `--color-accent`, `--max-width`, `--measure`, `--gutter`, `--gap`, spacing `--space-1`…`--space-6`, type `--text-sm`, `--text-base`, `--text-h1`…`--text-h3`, line height `--leading`
- every kit rule is wrapped in `:where()` (zero specificity), so a site overrides anything with a plain selector or by redefining tokens
- light by default; `<html data-theme="auto">` opts into dark tokens under `prefers-color-scheme: dark`
- fluid type with `clamp()`
- `[data-inner]` max-width container with side gutters
- grids collapse to one column at `max-width: 640px`; galleries drop to 2 columns there and 1 at `max-width: 360px`
- images `max-width: 100%`, embeds keep `aspect-ratio: var(--ratio, 16/9)`

Preview presets: 1920×1080 (16:9 desktop), 1366×768 (laptop), 390×844 (iPhone 16e), 412×924 (Pixel 9).

## Lightbox

`site.js` (vanilla, no dependencies, about 2.7 KB minified) opens images fullscreen on a black backdrop in a native `<dialog data-kit="lightbox">`: Left/Right step through the image's set (wrapping), Esc or a backdrop click closes, on-screen prev/next/close buttons, swipe left/right on touch screens, an `n / total` counter, the caption from the `figcaption` or else the `alt`, neighbours preloaded, focus returned to the clicked image (or its link) on close, page scroll locked while open, and a fade-in only under `prefers-reduced-motion: no-preference`. Styles and the scroll lock live in `site.css`.

- **Which images**: images in `figure[data-block=image]`, plus legacy `a > img` whose link `href` ends in `.jpg .jpeg .png .gif .webp .avif`. An image wrapped in a link to anything else (a page) keeps its link. Unlinked block images get `tabindex="0"` so Enter/Space opens them.
- **Source**: the link `href` when there is one (full size), else the image's `src`. Without JS, links still open the file.
- **Set**: block images group by their nearest `[data-block=gallery]` or `[data-block=grid]`, else their `[data-block=band]`. Legacy images group by the nearest `.grid`, `.stack` or `.media`, else the closest `section`, `article` or `main`, else `body`.
- **Opt out**: `data-lightbox="off"` on the image or any ancestor.
- Modified clicks (Cmd/Ctrl/Shift/Alt, middle button) are left to the browser. The script does nothing when `<html>` has `data-pd-hash` (the pinedan editor iframe).

## Unknown HTML

Elements without `data-block` are **raw**: their text is editable, and they can be moved, deleted, and aligned like any block, but they get no layout controls. "Adopt" converts recognizable legacy markup into blocks.
