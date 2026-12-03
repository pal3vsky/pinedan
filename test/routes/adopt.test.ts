import { beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adoptPage, stepKinds } from "../../src/core/adopt.ts";
import { Site } from "../../src/core/site.ts";
import { hashSource } from "../../src/core/source.ts";
import { routes } from "../../src/routes/adopt.ts";

const fixtures = `${import.meta.dir}/../core/fixtures/adopt`;
const web = await Bun.file(`${fixtures}/classic-web.html`).text();
const pax = await Bun.file(`${fixtures}/work-pax.html`).text();

let site: Site;

beforeEach(async () => {
  const root = await mkdtemp(join(tmpdir(), "pinedan-adopt-"));
  await Bun.write(join(root, "web.html"), web);
  await Bun.write(join(root, "benslop/work/pax.html"), pax);
  site = new Site(root);
});

function get(query: string): Promise<Response> {
  return routes(site)["/__pinedan/api/adopt"]!.GET!(new Request(`http://localhost/__pinedan/api/adopt?${query}`));
}

function post(body: unknown): Promise<Response> {
  return routes(site)["/__pinedan/api/adopt"]!.POST!(new Request("http://localhost/__pinedan/api/adopt", { method: "POST", body: JSON.stringify(body) }));
}

describe("adopt.ts", () => {
  describe("routes", () => {
    it("plans the adoption without touching the file", async () => {
      const response = await get("file=benslop/work/pax.html");
      const body = await response.json();
      expect(body.file).toBe("benslop/work/pax.html");
      expect(body.hash).toBe(hashSource(pax));
      expect(body.kinds).toEqual([...stepKinds]);
      expect(body.steps).toEqual(adoptPage(pax, { file: "benslop/work/pax.html" }).steps);
      expect(await site.read("benslop/work/pax.html")).toBe(pax);
    });

    it("plans extra steps when asked", async () => {
      const body = await (await get("file=web.html&step=legacy-css")).json();
      expect(body.steps.map((step: { kind: string }) => step.kind)).toEqual(["legacy-css"]);
    });

    it("answers 409 for missing files and unknown steps", async () => {
      expect((await get("file=nope.html")).status).toBe(409);
      expect((await get("step=bogus")).status).toBe(409);
      const unknown = await post({ file: "web.html", hash: hashSource(web), steps: ["bogus"] });
      expect(await unknown.json()).toEqual({ error: "unknown adopt step" });
      expect((await post({ file: "web.html", hash: hashSource(web), steps: "assets" })).status).toBe(409);
    });

    it("applies the adoption as one undoable write", async () => {
      const response = await post({ file: "web.html", hash: hashSource(web) });
      const expected = adoptPage(web, { file: "web.html" });
      expect(await site.read("web.html")).toBe(expected.html);
      expect(await response.json()).toEqual({ file: "web.html", hash: hashSource(expected.html), steps: expected.steps });
      await site.undo();
      expect(await site.read("web.html")).toBe(web);
    });

    it("applies only the chosen steps", async () => {
      await post({ file: "web.html", hash: hashSource(web), steps: ["assets", "legacy-css"] });
      expect(await site.read("web.html")).toBe(adoptPage(web, { file: "web.html", steps: ["assets", "legacy-css"] }).html);
    });

    it("refuses stale hashes", async () => {
      const response = await post({ file: "web.html", hash: "stale" });
      expect(response.status).toBe(409);
      expect(await site.read("web.html")).toBe(web);
    });

    it("lets unexpected errors through", async () => {
      await expect(post(null)).rejects.toThrow(TypeError);
    });
  });
});
