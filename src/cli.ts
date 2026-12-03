#!/usr/bin/env bun
import { relative } from "node:path";
import { Site } from "./core/site.ts";
import { adoptSite, describeAdoption, parseAdoptArgs } from "./kit/adopt.ts";
import { ScaffoldError, createSite, parseNewArgs, updateKit } from "./kit/scaffold.ts";
import { routes as adoptRoutes } from "./routes/adopt.ts";
import { routes as layoutRoutes } from "./routes/layout.ts";
import { routes as mediaRoutes } from "./routes/media.ts";
import { routes as publishRoutes } from "./routes/publish.ts";
import { routes as richtextRoutes } from "./routes/richtext.ts";
import { routes as structureRoutes } from "./routes/structure.ts";
import { routes as tabsRoutes } from "./routes/tabs.ts";
import { routes as themeRoutes } from "./routes/theme.ts";
import { startServer } from "./server.ts";
import shell from "./ui/shell/index.html";

async function newSite(args: string[]) {
  const { dir, name } = parseNewArgs(args);
  const created = await createSite(dir, name);
  const nearby = relative(process.cwd(), created.root);
  const shown = nearby.startsWith("..") ? created.root : nearby || ".";
  console.log(`created ${shown}: ${created.files.join(", ")}`);
  if (created.git === "initialized") console.log(`initialized a git repository in ${shown}`);
  console.log(`\nstart editing:\n  pinedan ${shown}\n\nyour colours and fonts go in ${shown}/theme.css; site.css is the kit (pinedan update-kit replaces it)`);
}

async function refreshKit(args: string[]) {
  const dir = args.find((arg) => !arg.startsWith("--"));
  if (!dir) throw new ScaffoldError("usage: pinedan update-kit <siteDir>");
  for (const { file, status } of await updateKit(dir)) console.log(`${status.padEnd(9)} ${file}`);
}

async function adopt(args: string[]) {
  const { dir, ...options } = parseAdoptArgs(args);
  for (const line of describeAdoption(await adoptSite(dir, options), !!options.plan)) console.log(line);
}

function serve(root: string) {
  const port = Number(Bun.env.PORT ?? 8100);
  const site = new Site(root);
  const server = startServer({ site, port, shell, routes: { ...publishRoutes(site), ...tabsRoutes(site), ...mediaRoutes(site), ...structureRoutes(site), ...richtextRoutes(site), ...adoptRoutes(site), ...layoutRoutes(site), ...themeRoutes(site) } });
  const url = `${server.url}__pinedan/`;
  console.log(`pinedan editing ${root} at ${url}`);
  if (!Bun.argv.includes("--no-open")) Bun.spawn(["open", url]);
}

const [command, ...args] = Bun.argv.slice(2);
try {
  if (command === "new") await newSite(args);
  else if (command === "update-kit") await refreshKit(args);
  else if (command === "adopt") await adopt(args);
  else serve(command && !command.startsWith("--") ? command : "site");
} catch (error) {
  if (!(error instanceof ScaffoldError)) throw error;
  console.error(error.message);
  process.exit(1);
}
