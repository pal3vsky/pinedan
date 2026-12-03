import { afterEach, describe, expect, it } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Site } from "../src/core/site.ts";
import { SourceError } from "../src/core/source.ts";
import { routes } from "../src/routes/index.ts";
import { errorResponse, startServer } from "../src/server.ts";

const servers: { stop: (force?: boolean) => void }[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true);
});

async function serve() {
  const root = await mkdtemp(join(tmpdir(), "pinedan-server-"));
  await Bun.write(join(root, "index.html"), "<!doctype html>\n<html>\n<body>\n<p>hi</p>\n</body>\n</html>\n");
  const site = new Site(root);
  const server = startServer({ site, port: 0, routes: routes(site) });
  servers.push(server);
  return server;
}

describe("server.ts", () => {
  describe("errorResponse", () => {
    it("maps stale or missing source to 409, malformed input to 400 and anything else to 500", async () => {
      expect(errorResponse(new SourceError("stale")).status).toBe(409);
      expect(errorResponse(new SyntaxError("bad json")).status).toBe(400);
      expect(errorResponse(new TypeError("x is undefined")).status).toBe(400);
      const other = errorResponse("boom");
      expect(other.status).toBe(500);
      expect(await other.json()).toEqual({ error: "boom" });
    });
  });

  describe("startServer", () => {
    it("answers malformed bodies on every api route with a JSON error, never a bare 500", async () => {
      const server = await serve();
      const posts = ["layout", "structure", "inner", "edit", "edits", "tabs", "theme", "adopt", "embed"];
      for (const name of posts) {
        for (const body of ["not json", "{}", JSON.stringify({ file: "index.html", hash: "x", ops: "nope" })]) {
          const response = await fetch(`${server.url}__pinedan/api/${name}`, { method: "POST", body });
          expect([400, 409].includes(response.status) ? "client error" : `${name} ${body} ${response.status}`).toBe("client error");
          expect(typeof ((await response.json()) as { error: string }).error).toBe("string");
        }
      }
    });

    it("still serves good requests", async () => {
      const server = await serve();
      const response = await fetch(`${server.url}__pinedan/api/pages`);
      expect(response.status).toBe(200);
    });
  });
});
