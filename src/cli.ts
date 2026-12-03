#!/usr/bin/env bun
import { Site } from "./core/site.ts";
import { routes as adoptRoutes } from "./routes/adopt.ts";
import { routes as mediaRoutes } from "./routes/media.ts";
import { routes as publishRoutes } from "./routes/publish.ts";
import { routes as richtextRoutes } from "./routes/richtext.ts";
import { routes as structureRoutes } from "./routes/structure.ts";
import { routes as tabsRoutes } from "./routes/tabs.ts";
import { startServer } from "./server.ts";
import shell from "./ui/shell/index.html";

const root = Bun.argv[2] ?? "site";
const port = Number(Bun.env.PORT ?? 8100);
const site = new Site(root);
const server = startServer({ site, port, shell, routes: { ...publishRoutes(site), ...tabsRoutes(site), ...mediaRoutes(site), ...structureRoutes(site), ...richtextRoutes(site), ...adoptRoutes(site) } });
const url = `${server.url}__pinedan/`;

console.log(`pinedan editing ${root} at ${url}`);
if (!Bun.argv.includes("--no-open")) Bun.spawn(["open", url]);
