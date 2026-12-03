# Build plan

Two loops, one format: **(1) blank page** builds a site from nothing; **(2) edit existing** edits any HTML. The saved file is plain HTML written in the [block vocabulary](blocks.md); every edit, structural ones included, is a source splice. Dan's site must be rebuildable from a blank page.

Branches: integration branch `ben/editor`; one branch per milestone, `ben/m<N>-<name>`, merged into `ben/editor`.

| # | Milestone | Done when |
|---|---|---|
| M0 | Foundation: minimal Lucide toolbar, Cmd+K command palette, persistent focus ring + breadcrumb, device presets (1920×1080, 1366×768, 390×844, 412×924), keymap with no browser/extension clashes | always know what's selected; palette reaches everything |
| M1 | `site.css` kit + page/block templates per blocks.md | a hand-written kit page is right at all four presets |
| M2 | Structural ops as splices: insert, delete, duplicate, move, wrap; block registry; insert menu; drag to reorder; op-level undo | build a layout without code |
| M3 | Rich text in place (Tiptap): bold, italic, underline, links, alignment, line breaks, headings | no "only text can change" limit |
| M4 | Layout: 3×3 grid picker, left/center/right, drag-resizable header, spacing presets | every layout in the brief is reachable |
| M5 | Tabs first class: add / rename / reorder / delete, synced across every page, links rewritten | Dan's tabs managed without HTML |
| M6 | Media: embed-by-URL providers; image upload (resize, HEIC) into the repo; storage adapter (local, S3-compatible / R2) | images and video in without leaving the editor |
| M7 | Blank-page loop: `pinedan new`, New site; acceptance = scripted rebuild of danielfreder.com from blank, screenshots at 4 presets | Dan's site rebuildable from scratch |
| M8 | Existing-site loop: raw blocks + Adopt; migrate Dan's site to the kit | both loops edit the same files |
| M9 | Publish: check → commit → push button | Dan never opens a terminal |

Decisions: HTML is the source of truth (not JSON). Uploads: repo for images, Cloudflare R2 for video/large files once provisioned. References only: Puck (block config), GrapesJS (block/style/device managers), Webflow (UX), Moveable (stale since 2023; resize handles hand-rolled). Dependencies: Tiptap (MIT core only), pragmatic-drag-and-drop, Lucide. pretext: not now.
