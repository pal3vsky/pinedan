import type { PublishOptions } from "../core/publish.ts";
import type { Site } from "../core/site.ts";
import { routes as adoptRoutes } from "./adopt.ts";
import { routes as layoutRoutes } from "./layout.ts";
import { routes as mediaRoutes, type MediaRouteOptions } from "./media.ts";
import { routes as publishRoutes } from "./publish.ts";
import { routes as richtextRoutes } from "./richtext.ts";
import { routes as structureRoutes } from "./structure.ts";
import { routes as tabsRoutes } from "./tabs.ts";
import { routes as themeRoutes } from "./theme.ts";

export type RouteOptions = { media?: MediaRouteOptions; publish?: PublishOptions };

export function routes(site: Site, options: RouteOptions = {}): Record<string, Partial<Record<"GET" | "POST", (req: Request) => Promise<Response>>>> {
  return {
    ...publishRoutes(site, options.publish),
    ...tabsRoutes(site),
    ...mediaRoutes(site, options.media),
    ...structureRoutes(site),
    ...richtextRoutes(site),
    ...adoptRoutes(site),
    ...layoutRoutes(site),
    ...themeRoutes(site),
  };
}
