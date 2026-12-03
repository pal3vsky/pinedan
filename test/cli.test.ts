import { afterEach, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = join(import.meta.dir, "../src/cli.ts");
const made: string[] = [];

async function run(args: string[], cwd: string) {
  const proc = Bun.spawn(["bun", cli, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { stdout, stderr, code };
}

afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe("cli.ts", () => {
  describe("new", () => {
    it("creates a site, initializes git and says how to start editing", async () => {
      const cwd = await mkdtemp(join(tmpdir(), "pinedan-cli-"));
      made.push(cwd);
      const { stdout, code } = await run(["new", "mysite", "--name", "dan freder"], cwd);
      expect(code).toBe(0);
      expect(stdout).toContain("created mysite: index.html, site.css, site.js, theme.css, favicon.svg");
      expect(stdout).toContain("initialized a git repository in mysite");
      expect(stdout).toContain("pinedan mysite");
      expect(await Bun.file(join(cwd, "mysite/index.html")).text()).toContain("<title>dan freder</title>");
    });

    it("exits 1 with a message for a non-empty folder", async () => {
      const cwd = await mkdtemp(join(tmpdir(), "pinedan-cli-"));
      made.push(cwd);
      await Bun.write(join(cwd, "mysite/x.txt"), "x");
      const { stderr, code } = await run(["new", "mysite"], cwd);
      expect(code).toBe(1);
      expect(stderr).toContain("mysite is not empty");
    });
  });

  describe("update-kit", () => {
    it("lists each kit file with what happened to it", async () => {
      const cwd = await mkdtemp(join(tmpdir(), "pinedan-cli-"));
      made.push(cwd);
      await run(["new", "mysite"], cwd);
      await Bun.write(join(cwd, "mysite/site.js"), "old");
      const { stdout, code } = await run(["update-kit", "mysite"], cwd);
      expect(code).toBe(0);
      expect(stdout).toBe("unchanged site.css\nupdated   site.js\n");
    });

    it("exits 1 without a folder", async () => {
      const { stderr, code } = await run(["update-kit"], tmpdir());
      expect(code).toBe(1);
      expect(stderr).toContain("usage: pinedan update-kit");
    });
  });
});
