# Blocks

The saved file is plain HTML. pinedan reads blocks straight out of it and edits it by splicing source ranges. There is no JSON model, sidecar, or build step.

A block is any element with a `data-block` attribute. Attributes, not classes, so blocks never collide with a site's existing CSS (Dan's site already uses `.text`, `.row`, `.grid`, `.stack`). Styling lives in `site.css` and the image lightbox in `site.js`; pinedan writes both into the site (`src/kit/`) so the site works without pinedan. Markup is produced by `src/kit/templates.ts`.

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
band > div[data-inner] > flow of: text | image | embed | grid | spacer | divider | tabs (header only)
grid > div[data-block=cell] × (rows × cols, max 3 × 3)
cell > flow of: text | image | embed | spacer | divider      (no nested grids in v1)
```

## Markup

```html
<header data-block="band" data-role="header" style="--band-h: 120px">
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
- Containers (band, `data-inner`, grid, cell, tabs, iframe embed) put the open tag, each child, and the close tag on their own lines. An empty container is one line: `<div data-inner></div>`.
- Leaf blocks (text, image, link embed, spacer, divider) are one line. Text inner HTML is written as given; captions, labels, titles and attributes are escaped.
- Attribute order: `data-block`, `data-role`/`data-kind`, `data-cols`, `data-align`, `data-src`/`href`, `style`. Custom properties in `style` are `--name: value` joined by `; `.

| Block | Element | Data | Notes |
|---|---|---|---|
| band | `header` / `section` / `footer` | `data-role`, `data-align`, `data-space` (`s` / `m` / `l` vertical padding), `style="--band-h"` (header, a min-height; content vertically centered), `--band-bg` | `data-inner` is the centered max-width container |
| text | `div` | `data-align` | inner HTML subset: `p h1 h2 h3 strong em u a br ul ol li`; edited in place with Tiptap |
| image | `figure` | `data-align` | `img` with `src alt loading`; optional wrapping `a`; optional `figcaption` |
| embed | `div` (iframe) or `a` (`data-kind="link"`) | `data-src` = URL the user pasted, `--ratio` | providers: YouTube, Vimeo, SoundCloud, Bandcamp, generic site |
| grid | `div` | `data-cols` 1–3, optional `style="--cell-ratio: 4/3"` | rows = cells / cols; collapses to 1 column on phones; `--cell-ratio` makes every cell image full-width and cropped (`object-fit: cover`) to that ratio |
| cell | `div` | `data-align` | |
| tabs | `nav` | | one `a` per page, same on every page; `aria-current="page"` on the current one |
| spacer | `div` | `style="--size"` | |
| divider | `hr` | | |

`data-align` = `left | center | right` on any block. Text: `text-align`. Containers: also aligns child blocks (flex `align-items`). Both inherit: a centered band centers the blocks in its grid cells until a cell sets its own `data-align`. Grids, iframe embeds, spacers and dividers always span the full width. Text blocks are capped at `--measure`.

## Pages

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page title</title>
<link rel="stylesheet" href="site.css">
<script src="site.js" defer></script>
</head>
<body>
…header, main, footer…
</body>
</html>
```

Links to `site.css`, `site.js`, images and other pages are relative (GitHub Pages project sites, and `scripts/check.ts` enforces it).

## Responsive

Built into `site.css`, never per page:
- theme tokens on `:root`: `--font-body`, `--font-heading`, `--color-text`, `--color-muted`, `--color-line`, `--color-bg`, `--color-accent`, `--max-width`, `--measure`, `--gutter`, `--gap`, spacing `--space-1`…`--space-6`, type `--text-sm`, `--text-base`, `--text-h1`…`--text-h3`
- every kit rule is wrapped in `:where()` (zero specificity), so a site overrides anything with a plain selector or by redefining tokens
- light by default; `<html data-theme="auto">` opts into dark tokens under `prefers-color-scheme: dark`
- fluid type with `clamp()`
- `[data-inner]` max-width container with side gutters
- grids collapse to one column at `max-width: 640px`
- images `max-width: 100%`, embeds keep `aspect-ratio: var(--ratio, 16/9)`

Preview presets: 1920×1080 (16:9 desktop), 1366×768 (laptop), 390×844 (iPhone 16e), 412×924 (Pixel 9).

## Lightbox

`site.js` (vanilla, no dependencies, about 2.7 KB minified) opens images fullscreen on a black backdrop in a native `<dialog data-kit="lightbox">`: Left/Right step through the image's set (wrapping), Esc or a backdrop click closes, on-screen prev/next/close buttons, swipe left/right on touch screens, an `n / total` counter, the caption from the `figcaption` or else the `alt`, neighbours preloaded, focus returned to the clicked image (or its link) on close, page scroll locked while open, and a fade-in only under `prefers-reduced-motion: no-preference`. Styles and the scroll lock live in `site.css`.

- **Which images**: images in `figure[data-block=image]`, plus legacy `a > img` whose link `href` ends in `.jpg .jpeg .png .gif .webp .avif`. An image wrapped in a link to anything else (a page) keeps its link. Unlinked block images get `tabindex="0"` so Enter/Space opens them.
- **Source**: the link `href` when there is one (full size), else the image's `src`. Without JS, links still open the file.
- **Set**: block images group by their nearest `[data-block=grid]`, else their `[data-block=band]`. Legacy images group by the nearest `.grid`, `.stack` or `.media`, else the closest `section`, `article` or `main`, else `body`.
- **Opt out**: `data-lightbox="off"` on the image or any ancestor.
- Modified clicks (Cmd/Ctrl/Shift/Alt, middle button) are left to the browser. The script does nothing when `<html>` has `data-pd-hash` (the pinedan editor iframe).

## Unknown HTML

Elements without `data-block` are **raw**: their text is editable, and they can be moved, deleted, and aligned like any block, but they get no layout controls. "Adopt" converts recognizable legacy markup into blocks.
