import type { Site } from "../core/site.ts";
import { SourceError } from "../core/source.ts";
import { blankTheme, ensureTheme, fontValue, pageScope, pruneFonts, readTheme, removeFont, setGoogleFont, setToken, setTokens, themeFile, type Theme } from "../core/theme.ts";

export type ThemeOp =
  | { op: "set"; tokens: Record<string, string | null> }
  | { op: "font"; token: string; family: string | null; fallback?: string; google?: boolean; weights?: number[] }
  | { op: "removeFont"; family: string };

export type ThemeRequest = ThemeOp & { page?: string };

export type ThemeResponse = Theme & { file: string; exists: boolean; scope: string | null };

export type ThemeResult = ThemeResponse & { changed: string[] };

export function applyThemeOp(css: string, op: ThemeOp, scope: string | null = null): string {
  switch (op.op) {
    case "set":
      return setTokens(css, op.tokens, scope);
    case "font": {
      if (op.family === null) return pruneFonts(setToken(css, op.token, null, scope));
      const loaded = op.google ? setGoogleFont(css, op.family, op.weights) : css;
      return pruneFonts(setToken(loaded, op.token, fontValue(op.family, op.fallback), scope));
    }
    case "removeFont":
      return removeFont(css, op.family);
    default:
      throw new SourceError("unknown theme op");
  }
}

async function scopeOf(site: Site, page: string | null | undefined): Promise<string | null> {
  if (!page || !(await Bun.file(site.resolve(page)).exists())) return null;
  return pageScope(await site.read(page));
}

async function current(site: Site, scope: string | null): Promise<ThemeResponse> {
  const exists = await Bun.file(site.resolve(themeFile)).exists();
  const css = exists ? await site.read(themeFile) : blankTheme;
  return { ...readTheme(css, scope), file: themeFile, exists, scope };
}

export function routes(site: Site): Record<string, Partial<Record<"GET" | "POST", (req: Request) => Promise<Response>>>> {
  return {
    "/__pinedan/api/theme": {
      GET: async (req) => Response.json(await current(site, await scopeOf(site, new URL(req.url).searchParams.get("page")))),
      POST: async (req) => {
        try {
          const { page, ...op } = (await req.json()) as ThemeRequest;
          const scope = await scopeOf(site, page);
          const changed = await ensureTheme(site, { edit: (css) => applyThemeOp(css, op, scope), page });
          return Response.json({ ...(await current(site, scope)), changed } satisfies ThemeResult);
        } catch (error) {
          if (error instanceof SourceError) return Response.json({ error: error.message }, { status: 409 });
          throw error;
        }
      },
    },
  };
}
