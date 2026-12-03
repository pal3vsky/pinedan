import { beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Site } from "../../src/core/site.ts";
import { routes } from "../../src/routes/publish.ts";

let base: string;
let remote: string;
let work: string;
let handlers: ReturnType<typeof routes>;

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "pinedan-routes-")));
  remote = join(base, "remote.git");
  work = join(base, "work");
  await Bun.$`git init -q --bare -b main ${remote}`.quiet();
  await Bun.write(join(work, "site/index.html"), "<title>dan freder</title>\n");
  await Bun.$`git init -q -b main && git config user.name t && git config user.email t@t && git add -A && git commit -qm base && git remote add origin ${remote} && git push -q -u origin main`
    .cwd(work)
    .quiet();
  handlers = routes(new Site(join(work, "site")));
});

function call(path: string, method: "GET" | "POST", body?: unknown): Promise<Response> {
  const init = body === undefined ? { method } : { method, body: JSON.stringify(body) };
  return handlers[path]![method]!(new Request(`http://localhost${path}`, init));
}

describe("publish.ts", () => {
  describe("routes", () => {
    it("reports status", async () => {
      const response = await call("/__pinedan/api/publish/status", "GET");
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ ok: true, branch: "main", files: [] });
    });

    it("publishes with the typed message", async () => {
      await Bun.write(join(work, "site/index.html"), "<title>dan freder</title>\nnew\n");
      const response = await call("/__pinedan/api/publish", "POST", { message: "Update home" });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ ok: true, message: "Update home" });
    });

    it("returns failures as conflicts", async () => {
      const response = await call("/__pinedan/api/publish", "POST");
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ ok: false, step: "nothing" });
    });

    it("passes the other-branch permission through", async () => {
      await Bun.$`git checkout -q -b draft && git push -q -u origin draft`.cwd(work).quiet();
      await Bun.write(join(work, "site/index.html"), "changed\n");
      expect(await (await call("/__pinedan/api/publish", "POST", {})).json()).toMatchObject({ step: "branch" });
      expect(await (await call("/__pinedan/api/publish", "POST", { allowOtherBranch: true })).json()).toMatchObject({ ok: true });
    });

    it("syncs", async () => {
      const response = await call("/__pinedan/api/publish/sync", "POST");
      expect(await response.json()).toEqual({ ok: true, pulled: 0 });
    });
  });
});
