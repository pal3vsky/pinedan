import {
  band,
  cell,
  divider,
  embed,
  grid,
  image,
  linkEmbed,
  page,
  spacer,
  tabs,
  text,
  type Align,
} from "../../../src/kit/templates.ts";

const pages = [
  { href: "showcase.html", label: "showcase" },
  { href: "showcase-short.html", label: "short header" },
  { href: "dan-pax.html", label: "pax rebuild" },
  { href: "#grids", label: "grids" },
  { href: "#embeds", label: "embeds & links" },
];

const frame = (ratio?: string) =>
  embed({ url: "https://youtu.be/dQw4w9WgXcQ", src: "embed-frame.html", title: "Example video", ratio });

const wide = image({ src: "images/wide.svg", alt: "Wide placeholder" });
const tall = image({ src: "images/tall.svg", alt: "Tall placeholder" });
const small = image({ src: "images/small.svg", alt: "Small placeholder" });

function header(current: string, height: number | undefined, align?: Align): string {
  return band({
    role: "header",
    height,
    align,
    inner: [text(`<p><strong><a href="showcase.html">pinedan kit</a></strong></p>`), tabs({ pages, current })],
  });
}

function grids(): string[] {
  const blocks: string[] = [text(`<h2 id="grids">Grids</h2><p>Every combination from 1×1 to 3×3.</p>`)];
  for (const cols of [1, 2, 3] as const) {
    for (const rows of [1, 2, 3]) {
      const cells = Array.from({ length: cols * rows }, (_, index) => {
        const label = text(`<p>${cols}×${rows} · cell ${index + 1}</p>`);
        return cell(index % 2 === 0 ? [[wide, tall, small][(index / 2) % 3]!, label] : [label]);
      });
      blocks.push(text(`<h3>${cols} column${cols > 1 ? "s" : ""}, ${rows} row${rows > 1 ? "s" : ""}</h3>`));
      blocks.push(grid({ cols, cells }));
    }
  }
  blocks.push(text(`<h3>3 columns, cropped to 1/1</h3>`));
  blocks.push(grid({ cols: 3, ratio: "1/1", cells: [wide, tall, small].map((block) => cell([block])) }));
  return blocks;
}

function alignments(): string[] {
  return (["left", "center", "right"] as const).map((align) =>
    band({
      align,
      background: "#f6f6f4",
      inner: [
        text(`<h2>Band aligned ${align}</h2><p>Text and child blocks follow the band. A short line.</p>`),
        small,
        linkEmbed({ url: "https://example.com/a/very/long/path/that/should/wrap", label: "example.com link card" }),
        tabs({ pages: pages.slice(0, 3), current: "showcase.html" }),
      ],
    }),
  );
}

function main(): string[] {
  return [
    band({
      inner: [
        text(
          `<h1>Every block, one page</h1><p>This page is built only from <strong>pinedan kit</strong> templates. It checks <em>text</em>, <u>underline</u>, <a href="#grids">links</a>, and lists:</p><ul><li>bands and alignment</li><li>grids 1×1 to 3×3</li><li>images, embeds, spacers, dividers</li></ul><p>Averyveryverylongwordwithoutanybreaksthatshouldwrapinsteadofscrollingonphones.</p>`,
        ),
        image({ src: "images/wide.svg", alt: "Wide placeholder", href: "images/wide.svg", caption: "A linked image with a caption" }),
        tall,
        image({ src: "images/small.svg", alt: "Small placeholder", align: "center", caption: "Image aligned center" }),
        image({ src: "images/small.svg", alt: "Small placeholder", align: "right", caption: "Image aligned right" }),
        text(`<p>Right-aligned text block inside a left band.</p>`, "right"),
        spacer(48),
        divider(),
      ],
    }),
    ...alignments(),
    band({ inner: grids() }),
    band({
      inner: [
        text(`<h2 id="embeds">Embeds</h2><p>16/9 by default, 4/3 when set, and inside a grid.</p>`),
        frame(),
        frame("4/3"),
        grid({
          cols: 3,
          cells: [cell([frame()]), cell([frame("1/1")]), cell([linkEmbed({ url: "https://example.com", label: "example.com" })], "center")],
        }),
      ],
    }),
  ];
}

const footer = band({ role: "footer", inner: [text(`<p>Montréal · freder [dot] daniel [at] gmail [dotcom]</p>`)] });

export function showcase(): string {
  return page({ title: "Kit showcase", cssHref: "site.css", jsHref: "site.js", header: header("showcase.html", 240), main: main(), footer });
}

export function showcaseShort(): string {
  return page({
    title: "Kit showcase, short header",
    cssHref: "site.css",
    jsHref: "site.js",
    header: header("showcase-short.html", undefined, "center"),
    main: main().slice(0, 2),
    footer,
  });
}

if (import.meta.main) {
  await Bun.write(`${import.meta.dir}/showcase.html`, showcase());
  await Bun.write(`${import.meta.dir}/showcase-short.html`, showcaseShort());
}
