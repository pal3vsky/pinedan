# Pinegrow Web Editor: research for "pinedan"

Researched 2026-12-02. Current version is **Pinegrow Web Editor 10.1 (13 Oct 2026)**; 10.0 shipped 1 Oct 2026 ([release notes index](https://pinegrow.com/release_notes/)). Marks used below: **[verified]** means read on a vendor page or forum thread, **[unverified]** means a third-party claim or my inference, and **[gap]** means I looked and found nothing.

---

## 0. TL;DR for pinedan

- Pinegrow is a professional tool for developers (NW.js/Chromium desktop app, plus a browser version). It has about 15 panels, framework add-ons, WordPress export and AI. Its reviews keep reporting a steep learning curve, even for developers. Dan is not its audience.
- For ten years, formatting preservation was the main source of forum anger. The default was a parse-and-reformat round-trip. Only in **10.1 (Oct 2026)** did Pinegrow say that with *Auto-format HTML* **off**, "untouched code keeps its layout … small edits produce small changes in files and version control", and even then "saving may still normalize quotes or spaces inside tags" ([10.1 notes](https://pinegrow.com/release_notes/pinegrow-web-editor-10-1/)). For pinedan, surgical diffs are the default and the only mode, so Pinegrow's history is a good argument for that choice.
- The newest Pinegrow work fits Dan well: the **Content workspace** (click a thing, edit its text/image/link fields in a form, with no tree), **visual revisions** (a rendered before/after diff), **Page Health**, **spell check**, and **GitHub publish with a commit message** (all in [10.0](https://pinegrow.com/release_notes/pinegrow-web-editor-10/)).

---

## 1. Architecture

### Runtime
- Desktop app built on an SDK build of **NW.js** (Node + Chromium); plugins are JS with Node access ([PinegrowDevelopersDocumentation](https://github.com/Pinegrow/PinegrowDevelopersDocumentation)) [verified].
- **Pinegrow Online** is the same editor running in a browser. It stores projects in the cloud and can also "open a folder on your computer and edit its files directly" ([Online docs](https://pinegrow.com/docs/pinegrow-online/)) [verified]. The docs don't say how it reaches local files; the File System Access API is my guess [unverified].

### Dual model: source tree and page DOM
- The plugin API docs say each selected element is handed to plugins as a **`pgParserNode`**, "the source-code representation of the current DOM node". Plugins read and modify this node, not the live DOM ([Custom Actions.md, Components.md, Sections and Fields.md](https://github.com/Pinegrow/PinegrowDevelopersDocumentation)) [verified]. Pinegrow therefore keeps **its own parsed source tree** and maps it to the rendered DOM in the page iframe/webview.
- In that tree, `pgel.tagName` "will always return lowercase, irrespective of the case in the document" [verified]. That explains the old bugs where attributes were lowercased on save (`*ngFor` becoming `*ngfor`) ([forum, 2017](https://forum.pinegrow.com/t/how-to-keep-pinegrow-from-reformatting-my-code/379)).
- To map nodes, Pinegrow historically injected **`data-pg-id`** on every element in the page view. Users saw it in their files, and the vendor said it gets stripped on the live server ([forum](https://forum.pinegrow.com/t/data-pg-id-why-is-it-in-the-end-html-file/2981)) [verified that the complaint and reply exist; current behaviour is a gap].
- The Tree panel can show "Source code structure (default)" or "DOM structure" ([Tree panel docs](https://pinegrow.com/docs/master-pinegrow/the-tree-panel/)). This openly admits the two can differ, for example with browser-inserted `<tbody>` or JS-created nodes [verified].
- 10.1 shipped an "improved HTML parser" that "reads HTML more like browsers do, so selected elements match what you see" ([10.1](https://pinegrow.com/release_notes/pinegrow-web-editor-10-1/)) [verified]. The source/DOM mismatch was a real problem until late 2026.

### Opening and saving
- You open a single file or a **project** (File > Open project, i.e. a folder). Projects are required for master pages and components ([master pages docs](https://pinegrow.com/docs/pinegrow-pro/master-pages/)) [verified].
- Changes are held in memory; a dot marks unsaved files. Since 9.2, hovering the dot shows whether HTML, CSS or another part changed ([9.2](https://pinegrow.com/release_notes/pinegrow-web-editor-9-2/)) [verified].
- Pinegrow **requires valid structure** and blocks or warns on save for malformed HTML. A vendor reply in 2022: Pinegrow needs a valid document structure for its features ([forum thread, Sept 2022](https://forum.pinegrow.com/t/i-hand-edit-code-save-my-page-pinegrow-moves-elements-around-will-not-undo-unacceptable/6953)) [verified]. In that thread the user reported elements moved "down three divs" after saving, with no undo, and quit. Probable cause: a misnested tag was reparsed differently [unverified].
- External-change handling: Pinegrow watches the HTML and attached CSS/LESS files. On an external save it patches the changed elements "selectively" when it can and otherwise reloads the whole page ([VS Code docs](https://pinegrow.com/docs/master-pinegrow/using-external-code-editors/visual-studio-code/)) [verified]. Spurious "file was changed outside of Pinegrow" prompts are a long-running complaint, including on 9.2 in 2026 ([thread](https://forum.pinegrow.com/t/constant-this-files-been-edited-outside-of-pinegrow-popup/11569), [thread](https://forum.pinegrow.com/t/file-was-changed-outside-of-pinegrow-but-it-wasnt/9981)) [verified that the threads exist]. One user's reading of the prompt: "Do you want to replace all of the changes recorded in Pinegrow but not saved with the unknown contents of the file?"

### Formatting preservation (the key question)
| Era | Behaviour | Source |
|---|---|---|
| 2016 | Reformatted everything; vendor: "that's how Pinegrow works at the moment, working on preserving user formatting" | [forum 379](https://forum.pinegrow.com/t/how-to-keep-pinegrow-from-reformatting-my-code/379) |
| 4.8 (May 2018) | "Auto-format HTML" setting added. With it off, Pinegrow "only auto-formats the elements that are added to the page visually" | same thread |
| 2018 | Users still saw lowercasing and dropped `</body></html>` with the setting off | same thread |
| 2024–25 | The formatter "combines bunches of my code into one long line"; "a disaster"; the vendor calls the built-in editor "a very basic … stripped-down" Monaco | [forum 8932](https://forum.pinegrow.com/t/code-formating-review/8932) |
| Other | Saving minified `<style>` blocks; trailing whitespace added | [forum 7785](https://forum.pinegrow.com/t/is-there-anyway-to-turn-off-the-auto-minify-function/7785), [forum 2750](https://forum.pinegrow.com/t/pinegrow-shouldnt-add-but-strip-trailing-whitespace-when-auto-format-html-is-on/2750) |
| 10.1 (Oct 2026) | With auto-format **off**: "saves HTML as you wrote it. Untouched code keeps its layout, including attributes split across lines … small edits produce small changes in files and version control. **Saving may still normalize quotes or spaces inside tags.**" With it **on** (the default), only non-rendering whitespace changes, and the result is idempotent | [10.1](https://pinegrow.com/release_notes/pinegrow-web-editor-10-1/) |

Takeaway: Pinegrow serializes its own tree and has slowly added "remember original text for untouched nodes". The default is still auto-format **on**, so a first save of a hand-written file can produce a large diff [inference from the docs, unverified in practice].

### Live view and code view sync
- Built-in code editor (Monaco-based, "very basic") stays in sync with the page view. Since 9.01 it can sit to the right of the page ([9 notes](https://pinegrow.com/release_notes/pinegrow-web-editor-9/)). Selecting a CSS rule can highlight it in code, but "this is a text search and isn't always exact" ([Style docs](https://pinegrow.com/docs/master-pinegrow/style/)) [verified].
- **Pinegrow Live Sync** VS Code extension: "All edits are live-synced between VS Code and Pinegrow, without having to save changes first" ([VS Code docs](https://pinegrow.com/docs/master-pinegrow/using-external-code-editors/visual-studio-code/)). The vendor's own lead (Emmanuel) says he uses VS Code, not the built-in editor ([forum 6953](https://forum.pinegrow.com/t/i-hand-edit-code-save-my-page-pinegrow-moves-elements-around-will-not-undo-unacceptable/6953)) [verified].
- **Live Preview** (9.0): an external browser updates as you edit, with synced scrolling, multiple previews, and a QR code to open a preview on a phone through the built-in server ([9 notes](https://pinegrow.com/release_notes/pinegrow-web-editor-9/)) [verified].

### Multi-page, master pages, components
- **Master pages**: mark the `<html>` of any page as master (Element properties > Components > "Create a master page"; `master.html` is a naming convention only), then mark **editable areas** with a unique Field Id. An area can cover inner content, specific attributes (e.g. `<meta content>`), images or classes. Child pages are created from the master. Changes propagate with the update icon or **Cmd/Ctrl+U** ([master pages](https://pinegrow.com/docs/pinegrow-pro/master-pages/)) [verified]. The "Use master page" path on an existing page "fully replaces the existing page's content" [verified].
- **Components**: same mechanism. Define a component (Id, display name, thumbnail "photo"), mark editable areas, and it appears in the **Library** panel. Every project is its own library, and other projects can be loaded as libraries. Updates are **manual**: Cmd+U for open pages, Shift+Cmd+U for the whole project. "Edits to non-editable parts of an instance are lost on the next update." The docs recommend Git because one definition change touches the whole project ([components](https://pinegrow.com/docs/pinegrow-pro/components/)) [verified].
- **Markup cost**: instances carry `data-pgc`, `data-pgc-edit`, `data-pgc-no-update` and similar attributes. Unused edits are stored in HTML comments ("Pinegrow components saved data") ([editable areas](https://pinegrow.com/docs/pinegrow-pro/editable-areas/)). Users call this "a totally ridiculous weight". The only removal is Components > "Remove component information…", which is one-way and loses the settings ([forum 6419](https://forum.pinegrow.com/t/remove-pinegrow-tags-psg/6419)) [verified]. The exact attribute grammar is a [gap]; no docs page shows a markup example.
- Other editor-state attributes: `data-pg-name` (element names, which persist into production) and `data-pg-hidden` / `data-pg-collapsed` (stripped on save unless "Remember collapsed and hidden elements" is on) ([Tree docs](https://pinegrow.com/docs/master-pinegrow/the-tree-panel/)) [verified].
- Complaints: editable areas reset or blanked when the master updates ([forum 1567](https://forum.pinegrow.com/t/editable-areas-reverting-to-fixed-master-page-settings/1567)). Users find it unintuitive that a shared nav needs a component at all ([forum 8229](https://forum.pinegrow.com/t/challenges-for-new-pinegrow-users/8229)) [verified that the threads exist].

---

## 2. Feature inventory

### Element tree
- Click to select, Cmd+click to multi-select, Shift+click to select a same-level range. Drag to move within the tree or onto the page; **Alt-drag clones**. Hover between rows and click the insertion line to open the Quick-insert library. Hide/show (`data-pg-hidden`). Collapse, with Alt+click for the whole level. A search box matches text or CSS selectors (a `$` prefix means selector-only), with select-all-results buttons. The context menu (AI Assistant, Insert, Edit, Delete, Duplicate, Copy, Paste, Create CSS rule) opens on right-click **without changing the selection**. You can toggle between source and DOM view. Warning from the docs: "Selecting more than about 10 elements at once can slow or crash Pinegrow" ([Tree docs](https://pinegrow.com/docs/master-pinegrow/the-tree-panel/)) [verified].

### Selection on the page
- Click on the page selects; selections in the tree and page stay in sync. 9.0 "Smart components": clicking inside a component definition selects the component, and an Editing mode with a **Done** button updates instances ([9 notes](https://pinegrow.com/release_notes/pinegrow-web-editor-9/)) [verified]. Detailed hover/breadcrumb behaviour: [gap].

### Text editing
- Double-click (or an action) enters inline edit mode: a yellow border plus a top toolbar (bold, italic, link…). It relies on the browser's `contenteditable`, which the old docs admit "sometimes behaves incorrectly" ([old text docs](https://pinegrow.com/docs/editing/editing.text.html), marked outdated) [verified].
- 8.6: Tab/Shift+Tab jumps between text elements while editing ([8.6](https://pinegrow.com/release_notes/pinegrow-web-editor-8-6/)).
- 9.2: you can edit a whole container's content flow; caret, Tab, Enter and Backspace behave better in paragraphs, headings and lists; a **`/` slash command on an empty line** inserts or changes element types; you can drag from Insert while typing ([9.2](https://pinegrow.com/release_notes/pinegrow-web-editor-9-2/)) [verified].
- Capterra reviewer: "basic text handling unpredictable and unreliable" (via search snippet of [Capterra](https://www.capterra.com/p/201850/Pinegrow/reviews); the page returned 403 to me) [unverified quote].
- 10.0 **Content workspace**: "Click an element on the page to open its editable fields, without working through an element tree". It covers text, rich HTML, images, background images, links, alt text and page metadata. You can add, duplicate, reorder or remove repeatable items where a component allows, and search the outline on long pages. "Available fields depend on the page and its component definitions" ([10.0](https://pinegrow.com/release_notes/pinegrow-web-editor-10/)) [verified]. This is the closest Pinegrow comes to Dan's use case.
- 10.0 **Spell check** covers the page, the selection or all open pages, including alt/title/placeholder text, with project and global dictionaries [verified].

### Properties / attributes
- An "Element properties" panel with framework-specific sections (Bootstrap, Tailwind, WordPress actions) plus generic attributes and an Info/HTML section for naming ([plugin docs: Sections and Fields](https://github.com/Pinegrow/PinegrowDevelopersDocumentation)) [verified that it exists; full field list is a gap]. 8.6 added search for elements by attribute value with substring matching, for link and ARIA audits ([8.6](https://pinegrow.com/release_notes/pinegrow-web-editor-8-6/)).

### CSS / Style panel (which rule gets edited)
Source: [Style docs](https://pinegrow.com/docs/master-pinegrow/style/) [verified unless noted]
- **Active tab** lists the rules that match the selected element (the *last* one selected if several are). Stylesheets set to "Ignore in Active" are hidden behind "Show more". State buttons (:hover/:focus/:active/:visited) force the state so its rules appear.
- **The user picks the rule.** Pinegrow does not auto-pick a "winning" rule; the docs don't explain ranking at all. A **"Style attribute" row** at the top always edits inline `style=""`, and its save icon moves those declarations into a new rule.
- **Creating rules**: a Quick-create field takes a selector and offers to add the class to the element. New rules go to a **default stylesheet** (asked the first time; right-click > "Set as default for new rules"). A **selector maker** builds a selector by clicking parts of the element path and shows **how many page elements match**, then you choose a media query and a target sheet.
- **Media queries/breakpoints**: buttons generated from the page's breakpoints (Page > Manage breakpoints) plus free text, highlighted when they apply to the current view width.
- **Big foot-gun**: putting a media query on an existing rule **moves** the rule into the query (it is not copied). The unconditional base style disappears and other widths change. The workaround is Duplicate first, keep the original above it, then add the query to the copy ([forum 5187](https://forum.pinegrow.com/t/massive-problem-with-managing-applying-breakpoints/5187), April 2021; confirmed again Sept 2022). New users still report "edits sometimes landed at the wrong breakpoint" ([forum 8229](https://forum.pinegrow.com/t/challenges-for-new-pinegrow-users/8229), July 2023).
- Visual editor: grouped sections with a filter that jumps to defined props; numeric scrubbing with Up/Down ±1 and Shift ±10; a linked margin/padding control; multi-entry shadows and transitions; a color picker with a **screen eyedropper**. Properties without a control fall back to the CSS list editor or "Edit rule code" (a floating editor for one rule).
- 8.6: a **VARS tab** for CSS custom properties grouped by stylesheet with live feedback ([8.6](https://pinegrow.com/release_notes/pinegrow-web-editor-8-6/)).
- 10.0: AI CSS editing "inspects the cascade and computed styles … edits the correct source (CSS file, style block or inline declaration)" ([10.0](https://pinegrow.com/release_notes/pinegrow-web-editor-10/)). So the AI path now gets automatic rule targeting while the manual path still makes the user choose [verified].

### Images and media
- Inserting an image historically dropped in a random placeholder that you then relink ([forum 8229](https://forum.pinegrow.com/t/challenges-for-new-pinegrow-users/8229)). 8.6: replace an image via the OS file dialog or a **project image browser** ([8.6](https://pinegrow.com/release_notes/pinegrow-web-editor-8-6/)). 9.1: image presets (resize/crop) and an experimental "Optimize Images" that generates responsive variants ([9.1](https://pinegrow.com/release_notes/pinegrow-web-editor-9-1/)). 9.2: move files in the Project panel and **auto-update links and references** to them ([9.2](https://pinegrow.com/release_notes/pinegrow-web-editor-9-2/)). 10.0: SVG preview/replace with sanitized previews [verified].

### Drag-and-drop insertion
- An Insert/Library panel of framework blocks (Bootstrap, Tailwind, plain), your own components, and other projects loaded as libraries. You drag onto the page or tree with a placeholder showing the drop point; Cmd-drag targets grid cells. 8.6 **Quick Insert**: append and insert-after icons on the selected element ([8.6](https://pinegrow.com/release_notes/pinegrow-web-editor-8-6/)). 8.6 also added a structure-first table editor [verified]. Users say visual DnD layout is harder than in Bootstrap Studio or Breakdance and that they "couldn't center a div visually" ([forum 8229](https://forum.pinegrow.com/t/challenges-for-new-pinegrow-users/8229)).

### Undo / redo / history
- Standard undo exists. A History feature exists too: a March 2026 thread is titled "History Feature Crashes Pinegrow" ([bug reports index](https://forum.pinegrow.com/c/general/bug-reports/32)). Its UI is a [gap]. Undo does **not** survive save ([forum 6953](https://forum.pinegrow.com/t/i-hand-edit-code-save-my-page-pinegrow-moves-elements-around-will-not-undo-unacceptable/6953)).
- 9.1: **revisions and snapshots**, manual or automatic, "stored as Git repositories outside the project folder". You can compare, restore files, or export a revision ([9.1](https://pinegrow.com/release_notes/pinegrow-web-editor-9-1/)) [verified].
- 10.0: **visual change review** shows a source diff plus **rendered before/after side by side**, lets you step through each added/modified/removed element, and restores single files or a whole revision. A safety revision is saved before a full restore ([10.0](https://pinegrow.com/release_notes/pinegrow-web-editor-10/)) [verified].

### Hotkeys
- No complete current list exists. Staff admit the "official" list is from the v4 era and still needs a validation pass ([forum 11454](https://forum.pinegrow.com/t/where-is-the-complete-list-of-up-to-date-keyboard-shortcuts-and-emmet-not-working/11454)) [verified]. Known shortcuts: Cmd+U (update components), Shift+Cmd+U (update project), Cmd+E (open/close code editor, [8.6](https://pinegrow.com/release_notes/pinegrow-web-editor-8-6/)), Alt+Tab (toggle panels), Cmd+Alt+R (reload page), Esc (cancel drag). User-reported and [unverified]: Ctrl+L class panel, Ctrl+H code, Ctrl+G grid ([forum 8298](https://forum.pinegrow.com/t/shortkeys-productivity/8298/4)).

### Command palette / search
- No dedicated command palette is documented [gap]. Closest match: 9.2 made the **context-menu search box** run a command, or forward the text to the AI Assistant for the selected element if no command matches ([9.2](https://pinegrow.com/release_notes/pinegrow-web-editor-9-2/)). There is also tree search by text or selector and element search by attribute value.

### AI features ("Mr. Pine Cone")
- Bring your own key (OpenAI, Anthropic, Gemini, OpenRouter) or buy Pinegrow AI credits ([homepage](https://pinegrow.com/), [10.1](https://pinegrow.com/release_notes/pinegrow-web-editor-10-1/)).
- **Smart HTML editing** makes targeted edits "without regenerating the whole document or section" ([docs](https://docs.pinegrow.com/docs/ai-assistant/smart-html-editing-with-ai/)) and is the default since 9.1. Other modes: Smart Insert, "Continue my edits", "You decide!", and accessibility presets ([8.6](https://pinegrow.com/release_notes/pinegrow-web-editor-8-6/)). There are global system instructions (9.1), "Create with AI" whole sites (9.1), image editing and prompt presets (9.3), and AI CSS editing that respects the cascade (10.0).
- 10.0 **AI review**: Pinegrow snapshots the project before a task, diffs it afterwards with the visual review tool, and lets you keep, partially restore or revert. Also an **MCP server** so Claude Code or Codex can inspect and edit through Pinegrow's tools, WebMCP in Online, Codex sign-in, and local Whisper voice input ([10.0](https://pinegrow.com/release_notes/pinegrow-web-editor-10/)) [verified].
- 10.0 Page Health: malformed structure, duplicate IDs, broken references, each fixable and undoable. Axe-based WCAG 2.2 AA checks [verified].

### Tailwind / Bootstrap
- Tailwind Visual Editor is an add-on (bundled in the installer, license-gated) with visual controls for Tailwind classes, a built-in Tailwind compiler (updated in 9.2), a Class Inspector, and v3-to-v4 upgrade helpers ([TVE page](https://pinegrow.com/tailwind-visual-editor/), [8.6](https://pinegrow.com/release_notes/pinegrow-web-editor-8-6/)). 8.0 added a visual CSS grid editor ([8.0](https://pinegrow.com/release_notes/pinegrow-8/)). Bootstrap gets a dedicated properties panel and a block library [verified].

### WordPress
- Converts static HTML into a classic or block theme, or Gutenberg blocks, by attaching "WordPress actions" to elements, and exports PHP. WooCommerce Shop Builder add-on; Blocks v3 export (9.3); a Pinegrow WordPress plugin exists separately ([homepage](https://pinegrow.com/), [9.3](https://pinegrow.com/release_notes/pinegrow-web-editor-9-3/)) [verified]. Irrelevant to pinedan.

### Vue / Svelte / React
- **Vue Designer** is a separate product, a visual IDE for Vite/Nuxt/Iles Vue apps (last release 1.6, Dec 2024) ([release index](https://pinegrow.com/release_notes/)). **Piny** handles React/Next/Tailwind inside VS Code-style editors ([homepage](https://pinegrow.com/)). I found **no Svelte support** [gap]. 10.1's getting-started flow warns if you open a React or Vue app folder [verified].

### Publishing
- 10.0: publish to **GitHub (repo, branch, folder, commit message)**, Netlify, Cloudflare Pages, SFTP, or Pinegrow Online. A **preflight review** lists uploads, remote deletions, exclusions and warnings; after the first publish only changed files are sent. Online and Desktop sync is explicit, with a transfer plan and conflict detection ([10.0](https://pinegrow.com/release_notes/pinegrow-web-editor-10/)) [verified]. No general Git UI (status, branches, pull) is described [gap]. 10.1 adds sitemap.xml generation and title/description length checks [verified].

---

## 3. UX: praise, complaints, non-developer pain

**Praise**
- "superior replacement for devtools in many ways"; components and master pages built visually ([forum 8874](https://forum.pinegrow.com/t/experienced-devs-what-do-you-like-about-pinegrow-pro/8874), Apr 2024).
- Fast for markup and styling: "I can do it one handed" (same thread, May 2024). Pairs well with VS Code.
- It outputs plain files with no dependency or lock-in. The homepage says projects stay "ordinary HTML, CSS and JavaScript files that you own" ([10.0](https://pinegrow.com/release_notes/pinegrow-web-editor-10/)).
- Dreamweaver refugees like the three-pane workflow and the code checker (G2, via search snippet; [G2](https://www.g2.com/products/pinegrow-web-editor/reviews) returned 403) [unverified quote].
- Ratings: G2 4.3/5 (36 reviews), Capterra 4.4/5 (8 reviews) per search snippets [unverified; pages blocked].

**Complaints**
- **Learning curve**: "an exceptionally high learning curve"; unclear which of the Properties, Visual editor and Code views has the control you need; you must already know Grid, Flexbox and Bootstrap ([forum 8229](https://forum.pinegrow.com/t/challenges-for-new-pinegrow-users/8229), Jul 2023). "Your average professional dev would not like PG because of the learning curve" ([forum 8874](https://forum.pinegrow.com/t/experienced-devs-what-do-you-like-about-pinegrow-pro/8874)). G2: "visual, but the structure and terms are based on coding". WebsitePlanet: dashboard "incredibly difficult to navigate" ([websiteplanet](https://websiteplanet.com/website-builders/pinegrow)) [snippets].
- **Formatting rewrites, strictness and moved elements**: see section 1.
- **Breakpoint editing moves rules** (section 2).
- **False "changed outside" prompts** and warnings about non-existent unsaved changes (2026 threads, [bug index](https://forum.pinegrow.com/c/general/bug-reports/32)).
- **Crashes and slowness**: crash when pasting or moving between sections (Aug 2026), history crash (Mar 2026), "Pinegrow Desktop Painfully Slow and Sluggish" (Jul 2025) (titles on the [bug reports index](https://forum.pinegrow.com/c/general/bug-reports/32); thread bodies not read) [partly verified]. CSS autocomplete takes about 5 s ([forum 8932](https://forum.pinegrow.com/t/code-formating-review/8932)).
- **Built-in code editor is weak**, and even the vendor recommends VS Code.
- **Support responsiveness**: one 2026 user says a bug report was never acknowledged ([forum 11623](https://forum.pinegrow.com/t/css-issue-when-loading-a-bootstrap-5-template/11623)) [snippet].
- **Panel and tab sprawl**: the tabbed layout is hard to navigate ([forum 8229](https://forum.pinegrow.com/t/challenges-for-new-pinegrow-users/8229)). 9.0's "Smart mode" workspace and 10.1's guided playground tours are the vendor's response.

**Non-developer verdict**: Pinegrow assumes you think in elements, classes, rules and breakpoints. The 10.0 Content workspace and 10.1 tours are the first serious attempt at a "just edit the words and pictures" mode, and that mode depends on a developer first defining components and editable fields.

---

## 4. Pricing and licensing (as of Dec 2026)

From [pinegrow.com](https://pinegrow.com/) and [/subscribe](https://pinegrow.com/subscribe); a Black Friday banner was live when I checked, so prices are in flux:
- **Annual subscription**: list price $99/yr, shown at $49.50/yr (50% off). Access ends if the subscription lapses.
- **Monthly**: PRO Personal $6.50/mo, PRO Company $15/mo; PRO+WP Personal $9/mo, Company $20/mo (the /subscribe page shows $99 and $149 beside the personal tiers, unexplained).
- **One-time license** includes 1 year of updates; renewal is half the new price.
- **Perpetual fallback**: after 12 or more months of subscription you keep the release from 6 months before you cancelled.
- **Add-ons**: Interactions $50/yr, WordPress Builder $25/yr, WooCommerce Shop Builder $25/yr. Tailwind Visual Editor is a licensed add-on; its price is not stated in what I read [gap]. All-Inclusive company package $960/yr ([all-inclusive](https://pinegrow.com/all-inclusive.html)) [snippet].
- **Pinegrow Online**: $20/mo or $180/yr; 10 GB, 10k documents ([signup](https://pinegrow.com/online/signup.html)).
- **Free**: no free desktop tier. There is a **full-feature trial** (email plus trial key). Its length is inconsistent: the docs title says 7 days and the FAQ says 14 ([trial docs](https://pinegrow.com/docs/licensing-questions/how-to-try-pinegrow-for-free-for-7-days/), [FAQ](https://pinegrow.com/faq/)) [unverified which is current]. **Pinegrow Online free editor** at pinegrow.online/edit saves to browser storage with download; no upload, no Interactions export ([signup](https://pinegrow.com/online/signup.html)) [verified].
- Refunds: 30-day guarantee on yearly and one-time purchases, not monthly.
- Closed source, proprietary.

---

## 5. Steal this / avoid this (for pinedan)

### Steal this (ranked for fit with pinedan's scope)
1. **Content workspace: click on the page, get a small form of fields** (text, image, link, alt) and no tree ([10.0](https://pinegrow.com/release_notes/pinegrow-web-editor-10/)). This is the main mode Dan needs. Pinedan can infer fields from the element (a `<p>` gets text, an `<img>` gets src/alt, an `<a>` gets href/text) without requiring component definitions.
2. **Visual before/after review before commit**: rendered side-by-side, plus a step-through of each changed element, plus the source diff. Pinedan should show this on "Publish" right before `git commit && git push`, using git itself instead of a snapshot store.
3. **Preflight on publish** that lists exactly which files will change, with warnings (broken links, missing alt), followed by a commit message box ([10.0](https://pinegrow.com/release_notes/pinegrow-web-editor-10/)). Pre-fill the message from the edit log.
4. **Safety snapshot before any destructive restore** ([10.0](https://pinegrow.com/release_notes/pinegrow-web-editor-10/)), e.g. `git stash`, or a WIP commit on a side ref before "discard all changes".
5. **Per-file unsaved indicator that tells you what changed** (HTML vs CSS) on hover ([9.2](https://pinegrow.com/release_notes/pinegrow-web-editor-9-2/)).
6. **Image replace via a project image browser and the OS file picker**, with a move or rename that **rewrites references** across the 37 pages ([8.6](https://pinegrow.com/release_notes/pinegrow-web-editor-8-6/), [9.2](https://pinegrow.com/release_notes/pinegrow-web-editor-9-2/)). Optional resize presets on import (Dan's jpgs) ([9.1](https://pinegrow.com/release_notes/pinegrow-web-editor-9-1/)).
7. **Page Health-lite and spell check**: duplicate IDs, broken internal links, missing images, missing alt, spelling over text and alt. All cheap, all useful to an artist ([10.0](https://pinegrow.com/release_notes/pinegrow-web-editor-10/)).
8. **Selector maker's "N elements match" count**: whenever pinedan edits a CSS rule, tell Dan "this changes 14 things on 6 pages" before he commits to it ([Style docs](https://pinegrow.com/docs/master-pinegrow/style/)).
9. **Inline text editing niceties**: Tab/Shift+Tab to the next text block, and sane Enter/Backspace in paragraphs and lists ([8.6](https://pinegrow.com/release_notes/pinegrow-web-editor-8-6/), [9.2](https://pinegrow.com/release_notes/pinegrow-web-editor-9-2/)). Writes should touch only the inner text range of that element in the source.
10. **External-change watching with selective patching**: if Ben edits a file in VS Code while the editor is open, patch or reload quietly when nothing is dirty, and prompt only on a real conflict ([VS Code docs](https://pinegrow.com/docs/master-pinegrow/using-external-code-editors/visual-studio-code/)). Pinegrow's spurious-prompt bugs show what happens when this is done loosely.

Honorable mentions: the **context-menu search box** that falls through to AI ([9.2](https://pinegrow.com/release_notes/pinegrow-web-editor-9-2/)); a **QR code** to open the live preview on Dan's phone ([9.0](https://pinegrow.com/release_notes/pinegrow-web-editor-9/)); an **MCP server** so Claude Code can drive the same edit primitives ([10.0](https://pinegrow.com/release_notes/pinegrow-web-editor-10/)).

### Avoid this
1. **Parse-and-reserialize saving with auto-format on by default.** It took Pinegrow ten years to reach "small edits produce small diffs", and that holds only with a non-default setting and with quote and space normalization remaining. Pinedan should splice byte ranges (from parse5 or similar source locations) and never re-emit untouched text.
2. **Editor bookkeeping in the user's files**: `data-pg-id`, `data-pg-name`, `data-pgc-*`, and "saved data" HTML comments. Keep all editor state outside the HTML (a sidecar file or in memory).
3. **Refusing or "fixing" malformed HTML on save**, and moving elements because of reparse. If the source is odd, edit around it and leave it as is.
4. **"Add media query" that moves the rule.** Media-query handling should never silently delete a base declaration. For pinedan's scope, consider no breakpoint UI at all, or "edit this rule as it applies at this width", which writes only into an existing `@media` block.
5. **Making the user choose which CSS rule to edit from a cascade list.** Dan won't know. Default to the most specific rule that already sets the property, as the 10.0 AI path does, and show the impact count.
6. **Component and master-page systems with manual Cmd+U propagation** and "edits to locked parts lost on next update". With 37 pages, a shared header is better handled as "find identical blocks across pages and apply the same splice to all" than with template markup.
7. **Panel sprawl**: Properties, Visual editor, CSS list, code, tree, library, components, VARS, Active, Stylesheets… Reviewers name this the core onboarding failure.
8. **Framework add-ons** (Tailwind/Bootstrap visual editors, WordPress, WooCommerce, Interactions, Vue). None apply.
9. **A weak built-in code editor.** Either skip a code view entirely or link out to the user's real editor.
10. **A cloud store or proprietary sync.** Git and GitHub Pages already are the sync and publish layer (and project memory says hosting stays on GitHub Pages).

### Not verified / gaps
- Exact `data-pgc-*` attribute grammar and whether `data-pg-id` still leaks in 10.x.
- Whether Pinegrow preserves CSS file formatting the same way as HTML in 10.1. The notes mention HTML only, and a separate CSS auto-format toggle exists ([forum 8932](https://forum.pinegrow.com/t/code-formating-review/8932)).
- History panel UI and depth of undo.
- Current trial length (7 vs 14 days) and Tailwind Visual Editor add-on price.
- G2 and Capterra review texts (HTTP 403); quotes come from search snippets.
- Videos: I did not review YouTube descriptions.
