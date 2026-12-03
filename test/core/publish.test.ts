import { beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  actionsUrl,
  check,
  commitMessage,
  pageName,
  publish,
  status,
  summarize,
  sync,
  type FileChange,
  type Published,
  type Status,
} from "../../src/core/publish.ts";

const page = (title: string) => `<!doctype html>\n<html>\n<head><title>${title}</title></head>\n<body>\n<h1>${title}</h1>\n</body>\n</html>\n`;
const passing = `console.log("all good");\n`;
const failing = `console.log("broken link in index.html");\nprocess.exit(1);\n`;

let base: string;
let remote: string;
let work: string;
let siteRoot: string;
let other: string;

async function gitIn(cwd: string, command: string): Promise<string> {
  return (await Bun.$`sh -c ${command}`.cwd(cwd).quiet()).stdout.toString().trim();
}

async function setup(checkScript = passing) {
  base = await realpath(await mkdtemp(join(tmpdir(), "pinedan-publish-")));
  remote = join(base, "remote.git");
  work = join(base, "work");
  other = join(base, "other");
  siteRoot = join(work, "site");
  await Bun.$`git init -q --bare -b main ${remote}`.quiet();
  await Bun.write(join(siteRoot, "index.html"), page("dan freder"));
  await Bun.write(join(siteRoot, "pax.html"), page("dan freder - PAX"));
  await Bun.write(join(siteRoot, "web.html"), page("dan freder - web"));
  await Bun.write(join(work, "package.json"), JSON.stringify({ scripts: { check: "bun check.ts" } }));
  await Bun.write(join(work, "check.ts"), checkScript);
  await Bun.write(join(work, "README.md"), "readme\n");
  await gitIn(work, `git init -q -b main && git config user.name t && git config user.email t@t && git add -A && git commit -qm base && git remote add origin ${remote} && git push -q -u origin main`);
  await gitIn(base, `git clone -q ${remote} other && cd other && git config user.name o && git config user.email o@o`);
}

async function pushFromOther(file: string, content: string) {
  await Bun.write(join(other, file), content);
  await gitIn(other, `git add -A && git commit -qm upstream && git push -q`);
}

function ok<T extends { ok: boolean }>(result: T | { ok: false; message: string }): T {
  if (!result.ok) throw new Error((result as { message: string }).message);
  return result as T;
}

describe("publish.ts", () => {
  describe("pageName", () => {
    it("takes the part of the title after the site name", () => {
      expect(pageName("pax.html", "<title>dan freder - photo &amp; video</title>")).toBe("photo & video");
    });

    it("calls the top index page home", () => {
      expect(pageName("index.html", "<title>dan freder</title>")).toBe("home");
    });

    it("names a folder index page after its folder", () => {
      expect(pageName("classic/index.html")).toBe("classic");
    });

    it("uses a plain title as is", () => {
      expect(pageName("a.html", "<title> Shows </title>")).toBe("Shows");
    });

    it("falls back to the file name", () => {
      expect(pageName("bio--contact.html")).toBe("bio / contact");
    });
  });

  describe("summarize", () => {
    it("groups images by folder and keeps other files as they are", () => {
      const files: FileChange[] = [
        { path: "pax.html", kind: "modified", label: "Edited PAX page" },
        { path: "images/pax/a.jpg", kind: "untracked", label: "" },
        { path: "images/pax/b.png", kind: "untracked", label: "" },
        { path: "images/pax/c.webp", kind: "added", label: "" },
        { path: "logo.svg", kind: "modified", label: "" },
        { path: "images/old/a.jpg", kind: "deleted", label: "" },
      ];
      expect(summarize(files)).toEqual([
        "Edited PAX page",
        "Added 3 images to images/pax",
        "Replaced an image in the site",
        "Removed an image from images/old",
      ]);
    });
  });

  describe("commitMessage", () => {
    it("uses a single change as the subject", () => {
      expect(commitMessage(["Edited PAX page"])).toBe("Edited PAX page");
    });

    it("lists every change under a subject", () => {
      expect(commitMessage(["a", "b"])).toBe("a and 1 more change\n\n- a\n- b");
      expect(commitMessage(["a", "b", "c"])).toStartWith("a and 2 more changes\n");
    });
  });

  describe("actionsUrl", () => {
    it("derives the actions page from github remotes", () => {
      expect(actionsUrl("https://github.com/DanFreder/danielfreder.com.git")).toBe("https://github.com/DanFreder/danielfreder.com/actions");
      expect(actionsUrl("git@github.com:DanFreder/site.git\n")).toBe("https://github.com/DanFreder/site/actions");
      expect(actionsUrl("ssh://git@github.com/DanFreder/site")).toBe("https://github.com/DanFreder/site/actions");
    });

    it("returns null for other hosts", () => {
      expect(actionsUrl("/tmp/remote.git")).toBeNull();
    });
  });

  describe("status", () => {
    beforeEach(() => setup());

    it("fails plainly outside a git repository", async () => {
      const result = await status(tmpdir());
      expect(result).toMatchObject({ ok: false, step: "repo" });
    });

    it("fails plainly instead of reporting no changes when git status breaks", async () => {
      await Bun.write(join(work, ".git/index"), "broken");
      expect(await status(siteRoot)).toMatchObject({ ok: false, step: "status", message: "Couldn't read the list of changes." });
    });

    it("reports a clean site", async () => {
      const result = ok(await status(siteRoot)) as Status;
      expect(result).toMatchObject({ repoRoot: work, site: "site", branch: "main", upstream: "origin/main", remote: "origin", online: true, ahead: 0, behind: 0, files: [], summary: [] });
    });

    it("lists only changed site files with plain summaries", async () => {
      await Bun.write(join(siteRoot, "pax.html"), page("dan freder - PAX").replace("<h1>", "<h1>New "));
      await rm(join(siteRoot, "web.html"));
      for (const name of ["a.jpg", "b.jpg", "c.jpg"]) await Bun.write(join(siteRoot, "images/pax", name), "x");
      await Bun.write(join(siteRoot, "shows.html"), page("dan freder - shows"));
      await Bun.write(join(work, "README.md"), "changed\n");
      const result = ok(await status(siteRoot)) as Status;
      expect(result.files.map((file) => [file.path, file.kind]).sort()).toEqual([
        ["images/pax/a.jpg", "untracked"],
        ["images/pax/b.jpg", "untracked"],
        ["images/pax/c.jpg", "untracked"],
        ["pax.html", "modified"],
        ["shows.html", "untracked"],
        ["web.html", "deleted"],
      ]);
      expect(result.files.find((file) => file.path === "images/pax/a.jpg")?.label).toBe("Added image images/pax/a.jpg");
      expect(result.summary.sort()).toEqual(["Added 3 images to images/pax", "Added shows page", "Deleted web page", "Edited PAX page"]);
    });

    it("counts commits ahead of and behind GitHub", async () => {
      await pushFromOther("site/web.html", page("dan freder - web 2"));
      await Bun.write(join(work, "README.md"), "changed\n");
      await gitIn(work, "git commit -qam local");
      expect(await status(siteRoot)).toMatchObject({ ahead: 1, behind: 1 });
    });

    it("handles a branch with no upstream", async () => {
      await gitIn(work, "git checkout -q -b draft");
      expect(await status(siteRoot)).toMatchObject({ ok: true, branch: "draft", upstream: null, remote: null, online: null });
    });

    it("keeps working when GitHub can't be reached", async () => {
      await gitIn(work, `git remote set-url origin ${join(base, "missing.git")}`);
      expect(await status(siteRoot)).toMatchObject({ ok: true, online: false, ahead: 0, behind: 0 });
    });

    it("works when the site is the whole repository", async () => {
      await Bun.write(join(siteRoot, "pax.html"), "changed");
      const result = ok(await status(work)) as Status;
      expect(result.site).toBe("");
      expect(result.files.map((file) => file.path)).toEqual(["site/pax.html"]);
    });
  });

  describe("check", () => {
    beforeEach(() => setup());

    it("passes when there is no package.json", async () => {
      expect(await check(base)).toEqual({ ok: true, output: "" });
    });

    it("passes when there is no check script", async () => {
      await Bun.write(join(base, "package.json"), "{}");
      expect(await check(base)).toEqual({ ok: true, output: "" });
    });

    it("runs a passing check script", async () => {
      expect(await check(work)).toMatchObject({ ok: true, output: expect.stringContaining("all good") });
    });

    it("returns the output of a failing check script", async () => {
      await Bun.write(join(work, "check.ts"), failing);
      expect(await check(work)).toMatchObject({ ok: false, output: expect.stringContaining("broken link") });
    });

    it("stops a check that takes too long", async () => {
      await Bun.write(join(work, "check.ts"), "await Bun.sleep(5000);\n");
      expect(await check(work, { timeout: 300 })).toMatchObject({ ok: false, output: expect.stringContaining("too long") });
    });
  });

  describe("publish", () => {
    beforeEach(() => setup());

    it("commits only site files and pushes them to GitHub", async () => {
      await Bun.write(join(siteRoot, "pax.html"), page("dan freder - PAX").replace("<h1>", "<h1>New "));
      await Bun.write(join(siteRoot, "images/pax/a.jpg"), "x");
      await Bun.write(join(work, "README.md"), "changed\n");
      await Bun.write(join(work, "notes.txt"), "staged elsewhere\n");
      await gitIn(work, "git add notes.txt");
      const result = ok(await publish(siteRoot)) as Published;
      expect(result.message).toBe("Edited PAX page and 1 more change\n\n- Edited PAX page\n- Added an image to images/pax");
      expect(result.url).toBeNull();
      expect(await gitIn(remote, "git rev-parse main")).toBe(result.commit);
      expect((await gitIn(remote, "git show --name-only --format= main")).split("\n").sort()).toEqual(["site/images/pax/a.jpg", "site/pax.html"]);
      expect(await gitIn(work, "git status --porcelain")).toBe("M README.md\nA  notes.txt");
    });

    it("uses the message the user typed", async () => {
      await Bun.write(join(siteRoot, "pax.html"), "changed");
      const result = ok(await publish(siteRoot, { message: "  New PAX dates " })) as Published;
      expect(result.message).toBe("New PAX dates");
      expect(await gitIn(remote, "git log -1 --format=%s main")).toBe("New PAX dates");
    });

    it("links to the GitHub Actions page", async () => {
      await Bun.write(join(siteRoot, "pax.html"), "changed");
      await gitIn(work, "git config remote.origin.url https://github.com/DanFreder/danielfreder.com.git");
      await gitIn(work, `git config url.${remote}.insteadOf https://github.com/DanFreder/danielfreder.com.git`);
      const result = ok(await publish(siteRoot)) as Published;
      expect(result.url).toBe("https://github.com/DanFreder/danielfreder.com/actions");
    });

    it("pushes earlier commits even with no new edits", async () => {
      await Bun.write(join(siteRoot, "pax.html"), "changed");
      await gitIn(work, "git commit -qam earlier");
      const result = ok(await publish(siteRoot)) as Published;
      expect(await gitIn(remote, "git log -1 --format=%s main")).toBe("earlier");
      expect(result.files).toEqual([]);
    });

    it("refuses when there is nothing to publish", async () => {
      expect(await publish(siteRoot)).toMatchObject({ ok: false, step: "nothing" });
    });

    it("refuses when the site check fails", async () => {
      await Bun.write(join(work, "check.ts"), failing);
      await gitIn(work, "git commit -qam 'failing check'");
      const before = await gitIn(remote, "git rev-parse main");
      await Bun.write(join(siteRoot, "pax.html"), "changed");
      const result = await publish(siteRoot);
      expect(result).toMatchObject({ ok: false, step: "check", detail: expect.stringContaining("broken link") });
      expect(await gitIn(remote, "git rev-parse main")).toBe(before);
      expect(await gitIn(work, "git status --porcelain")).toBe("M site/pax.html");
    });

    it("refuses when GitHub has newer changes", async () => {
      await pushFromOther("site/web.html", "upstream");
      await Bun.write(join(siteRoot, "pax.html"), "changed");
      expect(await publish(siteRoot)).toMatchObject({ ok: false, step: "behind", message: expect.stringContaining("1 newer change ") });
    });

    it("refuses on a branch that does not go live", async () => {
      await gitIn(work, "git checkout -q -b draft && git push -q -u origin draft");
      await Bun.write(join(siteRoot, "pax.html"), "changed");
      expect(await publish(siteRoot)).toMatchObject({ ok: false, step: "branch", message: expect.stringContaining(`"draft"`) });
    });

    it("publishes another branch when explicitly allowed", async () => {
      await gitIn(work, "git checkout -q -b draft && git push -q -u origin draft");
      await Bun.write(join(siteRoot, "pax.html"), "changed");
      const result = ok(await publish(siteRoot, { allowOtherBranch: true })) as Published;
      expect(await gitIn(remote, "git rev-parse draft")).toBe(result.commit);
    });

    it("honours a configured live branch", async () => {
      await gitIn(work, "git checkout -q -b live && git push -q -u origin live");
      await Bun.write(join(siteRoot, "pax.html"), "changed");
      expect(await publish(siteRoot, { branch: "live" })).toMatchObject({ ok: true });
    });

    it("refuses with a detached head", async () => {
      await gitIn(work, "git checkout -q --detach");
      expect(await publish(siteRoot)).toMatchObject({ ok: false, step: "branch" });
    });

    it("refuses when the branch is not connected to GitHub", async () => {
      await gitIn(work, "git branch -q --unset-upstream");
      expect(await publish(siteRoot)).toMatchObject({ ok: false, step: "upstream" });
    });

    it("refuses when offline", async () => {
      await gitIn(work, `git remote set-url origin ${join(base, "missing.git")}`);
      await Bun.write(join(siteRoot, "pax.html"), "changed");
      expect(await publish(siteRoot)).toMatchObject({ ok: false, step: "fetch" });
    });

    it("reports a commit blocked by a git hook", async () => {
      await Bun.write(join(work, ".git/hooks/pre-commit"), "#!/bin/sh\necho nope\nexit 1\n");
      await gitIn(work, "chmod +x .git/hooks/pre-commit");
      await Bun.write(join(siteRoot, "pax.html"), "changed");
      expect(await publish(siteRoot)).toMatchObject({ ok: false, step: "commit", detail: expect.stringContaining("nope") });
    });

    it("reports a push that GitHub rejects", async () => {
      await Bun.write(join(remote, "hooks/pre-receive"), "#!/bin/sh\necho denied\nexit 1\n");
      await gitIn(remote, "chmod +x hooks/pre-receive");
      await Bun.write(join(siteRoot, "pax.html"), "changed");
      expect(await publish(siteRoot)).toMatchObject({ ok: false, step: "push", detail: expect.stringContaining("denied") });
    });

    it("refuses outside a git repository", async () => {
      expect(await publish(tmpdir())).toMatchObject({ ok: false, step: "repo" });
    });
  });

  describe("sync", () => {
    beforeEach(() => setup());

    it("does nothing when already up to date", async () => {
      expect(await sync(siteRoot)).toEqual({ ok: true, pulled: 0 });
    });

    it("gets newer changes and keeps unpublished edits", async () => {
      await pushFromOther("site/web.html", "upstream");
      await Bun.write(join(siteRoot, "pax.html"), "my edit");
      await Bun.write(join(siteRoot, "images/new.jpg"), "x");
      expect(await sync(siteRoot)).toEqual({ ok: true, pulled: 1 });
      expect(await Bun.file(join(siteRoot, "web.html")).text()).toBe("upstream");
      expect(await Bun.file(join(siteRoot, "pax.html")).text()).toBe("my edit");
      expect(await Bun.file(join(siteRoot, "images/new.jpg")).exists()).toBe(true);
      expect(await status(siteRoot)).toMatchObject({ behind: 0 });
    });

    it("rebases unpushed commits on top", async () => {
      await pushFromOther("site/web.html", "upstream");
      await Bun.write(join(siteRoot, "pax.html"), "mine");
      await gitIn(work, "git commit -qam mine");
      expect(await sync(siteRoot)).toEqual({ ok: true, pulled: 1 });
      expect(await gitIn(work, "git log --format=%s -2")).toBe("mine\nupstream");
    });

    it("aborts cleanly when saved changes conflict", async () => {
      await pushFromOther("site/pax.html", "theirs");
      await Bun.write(join(siteRoot, "pax.html"), "mine");
      await gitIn(work, "git commit -qam mine");
      await Bun.write(join(siteRoot, "web.html"), "unsaved");
      const head = await gitIn(work, "git rev-parse HEAD");
      expect(await sync(siteRoot)).toMatchObject({ ok: false, step: "sync" });
      expect(await gitIn(work, "git rev-parse HEAD")).toBe(head);
      expect(await Bun.file(join(work, ".git/rebase-merge")).exists()).toBe(false);
      expect(await gitIn(work, "git status --porcelain")).toBe("M site/web.html");
      expect(await gitIn(work, "git stash list")).toBe("");
    });

    it("refuses without touching anything when unpublished edits overlap", async () => {
      await pushFromOther("site/pax.html", "theirs");
      await Bun.write(join(siteRoot, "pax.html"), "mine");
      expect(await sync(siteRoot)).toMatchObject({ ok: false, step: "sync", detail: "site/pax.html" });
      expect(await Bun.file(join(siteRoot, "pax.html")).text()).toBe("mine");
      expect(await gitIn(work, "git stash list")).toBe("");
    });

    it("refuses when offline", async () => {
      await gitIn(work, `git remote set-url origin ${join(base, "missing.git")}`);
      expect(await sync(siteRoot)).toMatchObject({ ok: false, step: "fetch" });
    });
  });
});
