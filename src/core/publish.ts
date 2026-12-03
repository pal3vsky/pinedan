import { realpath } from "node:fs/promises";
import { basename, dirname, extname, join, relative } from "node:path";
import { decodeHTML } from "entities";

export type FileKind = "added" | "modified" | "deleted" | "untracked";

export type FileChange = { path: string; kind: FileKind; label: string };

export type Failure = { ok: false; step: string; message: string; detail: string };

export type Status = {
  ok: true;
  repoRoot: string;
  site: string;
  branch: string | null;
  upstream: string | null;
  remote: string | null;
  online: boolean | null;
  ahead: number;
  behind: number;
  files: FileChange[];
  summary: string[];
};

export type CheckResult = { ok: boolean; output: string };

export type Published = { ok: true; commit: string; message: string; url: string | null; files: FileChange[] };

export type Synced = { ok: true; pulled: number };

export type PublishOptions = {
  message?: string;
  branch?: string;
  allowOtherBranch?: boolean;
  fetchTimeout?: number;
  checkTimeout?: number;
  pushTimeout?: number;
};

type Run = { ok: boolean; out: string; stdout: string; timedOut: boolean };

const imageExtensions = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".svg"]);

async function run(cmd: string[], cwd: string, timeout = 30_000): Promise<Run> {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_EDITOR: "true", GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? "ssh -o BatchMode=yes" };
  const proc = Bun.spawn(cmd, { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout });
  const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { ok: proc.exitCode === 0, out: (stdout + stderr).trim(), stdout, timedOut: proc.signalCode !== null };
}

function git(cwd: string, args: string[], timeout?: number): Promise<Run> {
  return run(["git", ...args], cwd, timeout);
}

function fail(step: string, message: string, detail = ""): Failure {
  return { ok: false, step, message, detail };
}

function sitePathspec(site: string): string {
  return site ? `:(top,literal)${site}` : ":/";
}

export function pageName(path: string, html = ""): string {
  const title = decodeHTML(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim();
  const parts = title.split(/\s+[-–—|:]\s+/);
  if (parts.length > 1) return parts.at(-1)!;
  if (basename(path) === "index.html") return dirname(path) === "." ? "home" : basename(dirname(path));
  if (title) return title;
  return basename(path, extname(path)).replace(/--/g, " / ").replace(/[-_]+/g, " ");
}

const verbs: Record<FileKind, string> = { added: "Added", untracked: "Added", modified: "Edited", deleted: "Deleted" };

function isImage(path: string): boolean {
  return imageExtensions.has(extname(path).toLowerCase());
}

async function describeFile(siteRoot: string, path: string, kind: FileKind): Promise<string> {
  if (extname(path).toLowerCase() === ".html") {
    const html = kind === "deleted" ? "" : await Bun.file(join(siteRoot, path)).text();
    return `${verbs[kind]} ${pageName(path, html)} page`;
  }
  if (isImage(path)) return `${verbs[kind]} image ${path}`;
  return `${verbs[kind]} ${path}`;
}

export function summarize(files: FileChange[]): string[] {
  const lines: string[] = [];
  const images = new Map<string, number>();
  for (const file of files) {
    if (!isImage(file.path)) {
      lines.push(file.label);
      continue;
    }
    const key = `${file.kind === "untracked" ? "added" : file.kind}\0${dirname(file.path)}`;
    images.set(key, (images.get(key) ?? 0) + 1);
  }
  for (const [key, count] of images) {
    const [kind, dir] = key.split("\0") as [string, string];
    const where = dir === "." ? "the site" : dir;
    const noun = count === 1 ? "an image" : `${count} images`;
    if (kind === "added") lines.push(`Added ${noun} to ${where}`);
    else if (kind === "modified") lines.push(`Replaced ${noun} in ${where}`);
    else lines.push(`Removed ${noun} from ${where}`);
  }
  return lines;
}

function kindOf(code: string): FileKind {
  if (code === "??") return "untracked";
  if (code.includes("D")) return "deleted";
  if (code[0] === "A") return "added";
  return "modified";
}

async function changedFiles(repoRoot: string, pathspec: string): Promise<{ path: string; kind: FileKind }[] | Failure> {
  const result = await git(repoRoot, ["--no-optional-locks", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--", pathspec]);
  if (!result.ok) return fail("status", "Couldn't read the list of changes.", result.out);
  return result.stdout
    .split("\0")
    .filter(Boolean)
    .map((entry) => ({ path: entry.slice(3), kind: kindOf(entry.slice(0, 2)) }));
}

async function config(repoRoot: string, key: string): Promise<string | null> {
  const result = await git(repoRoot, ["config", "--get", key]);
  return result.ok ? result.out : null;
}

export async function status(siteRoot: string, options: { fetchTimeout?: number } = {}): Promise<Status | Failure> {
  const top = await git(siteRoot, ["rev-parse", "--show-toplevel"]);
  if (!top.ok) return fail("repo", "This folder isn't saved in git, so it can't be published.", top.out);
  const repoRoot = top.out;
  const site = relative(repoRoot, await realpath(siteRoot));
  const head = await git(repoRoot, ["symbolic-ref", "--short", "-q", "HEAD"]);
  const branch = head.ok ? head.out : null;
  const tracking = await git(repoRoot, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
  const upstream = tracking.ok ? tracking.out : null;
  const remote = branch && upstream ? await config(repoRoot, `branch.${branch}.remote`) : null;
  let online: boolean | null = null;
  if (remote) online = (await git(repoRoot, ["fetch", "--quiet", remote], options.fetchTimeout ?? 20_000)).ok;
  let ahead = 0;
  let behind = 0;
  if (upstream) {
    const counts = await git(repoRoot, ["rev-list", "--left-right", "--count", "HEAD...@{u}"]);
    if (counts.ok) [ahead, behind] = counts.out.split(/\s+/).map(Number) as [number, number];
  }
  const prefix = site ? `${site}/` : "";
  const changed = await changedFiles(repoRoot, sitePathspec(site));
  if (!Array.isArray(changed)) return changed;
  const files = await Promise.all(
    changed.map(async ({ path, kind }) => {
      const local = path.slice(prefix.length);
      return { path: local, kind, label: await describeFile(siteRoot, local, kind) };
    }),
  );
  return { ok: true, repoRoot, site, branch, upstream, remote, online, ahead, behind, files, summary: summarize(files) };
}

export async function check(repoRoot: string, options: { timeout?: number } = {}): Promise<CheckResult> {
  const manifest = Bun.file(join(repoRoot, "package.json"));
  if (!(await manifest.exists())) return { ok: true, output: "" };
  const scripts = ((await manifest.json()) as { scripts?: Record<string, string> }).scripts ?? {};
  if (!scripts.check) return { ok: true, output: "" };
  const result = await run([process.execPath, "run", "check"], repoRoot, options.timeout ?? 120_000);
  if (result.timedOut) return { ok: false, output: `${result.out}\nThe check took too long and was stopped.`.trim() };
  return { ok: result.ok, output: result.out };
}

export function actionsUrl(remoteUrl: string): string | null {
  const match = remoteUrl.trim().match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/);
  return match ? `https://github.com/${match[1]}/${match[2]}/actions` : null;
}

export function commitMessage(summary: string[]): string {
  if (summary.length === 1) return summary[0]!;
  const subject = `${summary[0]} and ${summary.length - 1} more change${summary.length === 2 ? "" : "s"}`;
  return `${subject}\n\n${summary.map((line) => `- ${line}`).join("\n")}`;
}

async function guard(state: Status | Failure, options: PublishOptions): Promise<Status | Failure> {
  if (!state.ok) return state;
  const branch = options.branch ?? "main";
  if (!state.branch) return fail("branch", "The site isn't on a branch right now, so publishing is turned off. Ask for help.");
  if (state.branch !== branch && !options.allowOtherBranch)
    return fail("branch", `You're working on "${state.branch}", but only "${branch}" goes live. Switch to "${branch}" to publish.`);
  if (!state.upstream || !state.remote)
    return fail("upstream", "This copy of the site isn't connected to GitHub, so there is nowhere to publish to. Ask for help.");
  if (!state.online) return fail("fetch", "Couldn't reach GitHub. Check your internet connection and try again.");
  return state;
}

export async function publish(siteRoot: string, options: PublishOptions = {}): Promise<Published | Failure> {
  const state = await guard(await status(siteRoot, options), options);
  if (!state.ok) return state;
  const { repoRoot, branch, remote, files, summary, ahead, behind } = state;
  if (behind > 0)
    return fail("behind", `GitHub has ${behind} newer change${behind === 1 ? "" : "s"} that this copy doesn't have yet. Get the latest changes first, then publish.`);
  if (files.length === 0 && ahead === 0) return fail("nothing", "There are no changes to publish.");
  const checked = await check(repoRoot, { timeout: options.checkTimeout });
  if (!checked.ok) return fail("check", "The site check found problems, so nothing was published. Fix them and try again.", checked.output);
  const message = options.message?.trim() || commitMessage(summary);
  if (files.length > 0) {
    const pathspec = sitePathspec(state.site);
    const added = await git(repoRoot, ["add", "-A", "--", pathspec]);
    if (!added.ok) return fail("commit", "Couldn't get your changes ready to publish.", added.out);
    const committed = await git(repoRoot, ["commit", "--quiet", "-m", message, "--", pathspec]);
    if (!committed.ok) return fail("commit", "Couldn't save your changes in git.", committed.out);
  }
  const commit = (await git(repoRoot, ["rev-parse", "HEAD"])).out;
  const merge = (await config(repoRoot, `branch.${branch}.merge`)) ?? `refs/heads/${branch}`;
  const pushed = await git(repoRoot, ["push", "--quiet", remote!, `HEAD:${merge}`], options.pushTimeout ?? 60_000);
  if (!pushed.ok)
    return fail("push", "Your changes are saved on this computer, but sending them to GitHub failed. Try Publish again.", pushed.out);
  const remoteUrl = (await config(repoRoot, `remote.${remote}.url`)) ?? "";
  return { ok: true, commit, message, url: actionsUrl(remoteUrl), files };
}

export async function sync(siteRoot: string, options: { fetchTimeout?: number } = {}): Promise<Synced | Failure> {
  const state = await guard(await status(siteRoot, options), { allowOtherBranch: true });
  if (!state.ok) return state;
  if (state.behind === 0) return { ok: true, pulled: 0 };
  const { repoRoot } = state;
  const dirty = await changedFiles(repoRoot, ":/");
  if (!Array.isArray(dirty)) return dirty;
  const incoming = new Set((await git(repoRoot, ["diff", "--name-only", "-z", "HEAD...@{u}"])).out.split("\0").filter(Boolean));
  const overlap = dirty.map((file) => file.path).filter((path) => incoming.has(path));
  if (overlap.length > 0)
    return fail("sync", "Some files you changed were also changed on GitHub, so nothing was updated. Ask for help.", overlap.join("\n"));
  const stashed = dirty.length > 0;
  if (stashed) {
    const stash = await git(repoRoot, ["stash", "push", "--include-untracked", "--quiet", "-m", "pinedan sync"]);
    if (!stash.ok) return fail("sync", "Couldn't set your unpublished edits aside to get the latest changes.", stash.out);
  }
  const rebased = await git(repoRoot, ["rebase", "--quiet", "@{u}"]);
  if (!rebased.ok) await git(repoRoot, ["rebase", "--abort"]);
  const restored = stashed ? await git(repoRoot, ["stash", "pop", "--quiet"]) : { ok: true, out: "", stdout: "", timedOut: false };
  if (!rebased.ok)
    return fail("sync", "Your saved changes clash with newer changes on GitHub, so nothing was updated. Ask for help.", rebased.out);
  if (!restored.ok)
    return fail("sync", "Got the latest changes, but couldn't put your edits back. They are kept safe in git stash. Ask for help.", restored.out);
  return { ok: true, pulled: state.behind };
}
