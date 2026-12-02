#!/usr/bin/env bun
import { Site } from "./core/site.ts";
import { startServer } from "./server.ts";

const root = Bun.argv[2] ?? "site";
const port = Number(Bun.env.PORT ?? 8100);

const build = await Bun.build({ entrypoints: [`${import.meta.dir}/ui/overlay/overlay.ts`], target: "browser" });
if (!build.success) throw new AggregateError(build.logs, "overlay build failed");
const overlay = await build.outputs[0]!.text();

const server = startServer({
  site: new Site(root),
  port,
  inject: `<script type="module" src="/__pinedan/overlay.js"></script>`,
  assets: {
    "/__pinedan/overlay.js": async () => new Response(overlay, { headers: { "content-type": "text/javascript" } }),
  },
});

console.log(`pinedan editing ${root} at ${server.url}`);
if (!Bun.argv.includes("--no-open")) Bun.spawn(["open", server.url.href]);
