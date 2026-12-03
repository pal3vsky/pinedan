# Blocks

The saved file is plain HTML. pinedan reads blocks straight out of it and edits it by splicing source ranges. There is no JSON model, sidecar, or build step.

A block is any element with a `data-block` attribute. Attributes, not classes, so blocks never collide with a site's existing CSS (Dan's site already uses `.text`, `.row`, `.grid`, `.stack`). Styling lives in `site.css`, which pinedan writes into the site so the site works without pinedan.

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
    <div data-block="grid" data-cols="3">
      <div data-block="cell">
        <figure data-block="image"><img src="images/x/a.jpg" alt="…" loading="lazy"></figure>
      </div>
      <div data-block="cell">
        <div data-block="embed" data-src="https://youtu.be/ID" style="--ratio: 16/9">
          <iframe src="https://www.youtube-nocookie.com/embed/ID" title="…" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
        </div>
      </div>
      <div data-block="cell"><a data-block="embed" data-kind="link" href="https://example.com">example.com</a></div>
    </div>
    <div data-block="spacer" style="--size: 48px"></div>
    <hr data-block="divider">
  </div>
</section>
</main>
<footer data-block="band" data-role="footer"><div data-inner><div data-block="text"><p>Montréal</p></div></div></footer>
```

| Block | Element | Data | Notes |
|---|---|---|---|
| band | `header` / `section` / `footer` | `data-role`, `data-align`, `style="--band-h"` (header), `--band-bg` | `data-inner` is the centered max-width container |
| text | `div` | `data-align` | inner HTML subset: `p h1 h2 h3 strong em u a br ul ol li`; edited in place with Tiptap |
| image | `figure` | `data-align` | `img` with `src alt loading`; optional wrapping `a`; optional `figcaption` |
| embed | `div` (iframe) or `a` (`data-kind="link"`) | `data-src` = URL the user pasted, `--ratio` | providers: YouTube, Vimeo, SoundCloud, Bandcamp, generic site |
| grid | `div` | `data-cols` 1–3 | rows = cells / cols; collapses to 1 column on phones |
| cell | `div` | `data-align` | |
| tabs | `nav` | | one `a` per page, same on every page; `aria-current="page"` on the current one |
| spacer | `div` | `style="--size"` | |
| divider | `hr` | | |

`data-align` = `left | center | right` on any block. Text: `text-align`. Containers: also aligns child blocks (flex `align-items`).

## Pages

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page title</title>
<link rel="stylesheet" href="site.css">
</head>
<body>
…header, main, footer…
</body>
</html>
```

Links to `site.css`, images and other pages are relative (GitHub Pages project sites, and `scripts/check.ts` enforces it).

## Responsive

Built into `site.css`, never per page:
- theme tokens on `:root`: `--font-body`, `--font-heading`, `--color-text`, `--color-bg`, `--color-accent`, `--max-width`, `--gap`
- fluid type with `clamp()`
- `[data-inner]` max-width container with side gutters
- grids collapse to one column at `max-width: 640px`
- images `max-width: 100%`, embeds keep `aspect-ratio: var(--ratio, 16/9)`

Preview presets: 1920×1080 (16:9 desktop), 1366×768 (laptop), 390×844 (iPhone 16e), 412×924 (Pixel 9).

## Unknown HTML

Elements without `data-block` are **raw**: their text is editable, and they can be moved, deleted, and aligned like any block, but they get no layout controls. "Adopt" converts recognizable legacy markup into blocks.
