import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const danRepo = join(Bun.env.HOME ?? "", "dev/friends/danielfreder.com");
const shotsRoot = Bun.argv[2] ?? join(tmpdir(), "pinedan-e2e-all");
const only = Bun.argv.slice(3);

type Suite = { name: string; args: (copy: string, shots: string) => string[]; env?: (shots: string) => Record<string, string> };

const suites: Suite[] = [
  { name: "shell", args: (copy, shots) => [join(copy, "site"), shots] },
  { name: "richtext", args: (copy, shots) => [join(copy, "site"), shots] },
  { name: "structure", args: (copy, shots) => [join(copy, "site"), shots] },
  { name: "panels", args: (copy, shots) => [join(copy, "site"), shots] },
  { name: "adopt", args: (copy, shots) => [join(copy, "site"), shots] },
  { name: "theme", args: (_, shots) => [shots] },
  { name: "kit", args: () => [], env: (shots) => ({ KIT_SHOTS: shots }) },
  { name: "rebuild", args: () => [], env: (shots) => ({ REBUILD_SHOTS: shots }) },
  { name: "rehearsal", args: (copy, shots) => [copy, shots] },
  { name: "migration", args: (_, shots) => [danRepo, shots] },
  { name: "migrated", args: (_, shots) => [danRepo, shots] },
];

const results: { name: string; passed: number; ok: boolean; seconds: number }[] = [];
for (const suite of suites.filter((each) => !only.length || only.includes(each.name))) {
  const copy = await mkdtemp(join(tmpdir(), `pinedan-all-${suite.name}-`));
  await Bun.$`git -C ${danRepo} archive HEAD site scripts | tar -x -C ${copy}`.quiet();
  const shots = join(shotsRoot, suite.name);
  const started = performance.now();
  console.log(`\n=== ${suite.name}`);
  const child = Bun.spawn(["bun", join(import.meta.dir, `${suite.name}.e2e.ts`), ...suite.args(copy, shots)], {
    env: { ...Bun.env, DAN_REPO: copy, ...suite.env?.(shots) },
    stdout: "pipe",
    stderr: "inherit",
    timeout: 600_000,
  });
  const output = await new Response(child.stdout).text();
  process.stdout.write(output);
  const ok = (await child.exited) === 0;
  results.push({ name: suite.name, passed: output.split("\n").filter((line) => /^ok\b/.test(line)).length, ok, seconds: Math.round((performance.now() - started) / 1000) });
  await rm(copy, { recursive: true, force: true });
}

console.log("\nsuite       result  checks  seconds");
for (const { name, passed, ok, seconds } of results) console.log(`${name.padEnd(11)} ${(ok ? "pass" : "FAIL").padEnd(7)} ${String(passed).padEnd(7)} ${seconds}`);
console.log(`screenshots in ${shotsRoot}`);
if (results.some((result) => !result.ok)) process.exit(1);
