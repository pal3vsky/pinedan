import type { Site } from "../core/site.ts";
import { SourceError } from "../core/source.ts";
import { blankTheme, ensureTheme, fontValue, pruneFonts, readTheme, removeFont, setGoogleFont, setToken, setTokens, themeFile, type Theme } from "../core/theme.ts";

export type ThemeOp =
  | { op: "set"; tokens: Record<string, string | null> }
  | { op: "font"; token: string; family: string | null; fallback?: string; google?: boolean; weights?: number[] }
  | { op: "removeFont"; family: string };

export type ThemeRequest = ThemeOp & { page?: string };

export type ThemeResponse = Theme & { file: string; exists: boolean };

export type ThemeResult = ThemeResponse & { changed: string[] };

export function applyThemeOp(css: string, op: ThemeOp): string {
  switch (op.op) {
    case "set":
      return setTokens(css, op.tokens);
    case "font": {
      if (op.family === null) return pruneFonts(setToken(css, op.token, null));
      const loaded = op.google ? setGoogleFont(css, op.family, op.weights) : css;
      return pruneFonts(setToken(loaded, op.token, fontValue(op.family, op.fallback)));
    }
    case "removeFont":
      return removeFont(css, op.family);
    default:
      throw new SourceError("unknown theme op");
  }
}

async function current(site: Site): Promise<ThemeResponse> {
  const exists = await Bun.file(site.resolve(themeFile)).exists();
  const css = exists ? await site.read(themeFile) : blankTheme;
  return { ...readTheme(css), file: themeFile, exists };
}

export function routes(site: Site): Record<string, Partial<Record<"GET" | "POST", (req: Request) => Promise<Response>>>> {
  return {
    "/__pinedan/api/theme": {
      GET: async () => Response.json(await current(site)),
      POST: async (req) => {
        try {
          const { page, ...op } = (await req.json()) as ThemeRequest;
          const changed = await ensureTheme(site, { edit: (css) => applyThemeOp(css, op), page });
          return Response.json({ ...(await current(site)), changed } satisfies ThemeResult);
        } catch (error) {
          if (error instanceof SourceError) return Response.json({ error: error.message }, { status: 409 });
          throw error;
        }
      },
    },
  };
}
