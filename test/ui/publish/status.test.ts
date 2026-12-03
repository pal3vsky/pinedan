import { describe, expect, it } from "bun:test";
import { badgeText, buttonLabel, changeLines, failedStep, stepStates, steps, unpublishedCount, type Failure, type Status } from "../../../src/ui/publish/status.ts";

function status(extra: Partial<Status> = {}): Status {
  return {
    ok: true,
    repoRoot: "/repo",
    site: "site",
    branch: "main",
    upstream: "origin/main",
    remote: "origin",
    online: true,
    ahead: 0,
    behind: 0,
    files: [],
    summary: [],
    ...extra,
  };
}

const edited = { path: "web.html", kind: "modified" as const, label: "Edited web page" };
const failure: Failure = { ok: false, step: "fetch", message: "Couldn't reach GitHub.", detail: "" };

describe("status.ts", () => {
  describe("unpublishedCount", () => {
    it("adds changed files and saved commits", () => {
      expect(unpublishedCount(status({ files: [edited], ahead: 2 }))).toBe(3);
    });

    it("is zero for failures and while loading", () => {
      expect(unpublishedCount(failure)).toBe(0);
      expect(unpublishedCount(null)).toBe(0);
    });
  });

  describe("badgeText", () => {
    it("is empty while loading and when everything is live", () => {
      expect(badgeText(null)).toBe("");
      expect(badgeText(status())).toBe("");
    });

    it("counts unpublished changes", () => {
      expect(badgeText(status({ files: [edited, edited] }))).toBe("2");
    });

    it("caps big counts", () => {
      expect(badgeText(status({ ahead: 120 }))).toBe("99+");
    });

    it("flags problems", () => {
      expect(badgeText(failure)).toBe("!");
    });
  });

  describe("buttonLabel", () => {
    it("says how many changes are waiting", () => {
      expect(buttonLabel(status({ files: [edited] }))).toBe("Publish (1 unpublished change)");
      expect(buttonLabel(status({ files: [edited], ahead: 1 }))).toBe("Publish (2 unpublished changes)");
    });

    it("says when everything is live", () => {
      expect(buttonLabel(status())).toBe("Publish (everything is live)");
    });

    it("covers loading and problems", () => {
      expect(buttonLabel(null)).toBe("Publish");
      expect(buttonLabel(failure)).toBe("Publish (needs attention)");
    });
  });

  describe("changeLines", () => {
    it("lists the summary", () => {
      expect(changeLines(status({ summary: ["Edited web page"] }))).toEqual(["Edited web page"]);
    });

    it("mentions saved changes not yet sent", () => {
      expect(changeLines(status({ ahead: 1 }))).toEqual(["1 saved change waiting to be sent"]);
      expect(changeLines(status({ ahead: 3 }))).toEqual(["3 saved changes waiting to be sent"]);
    });
  });

  describe("failedStep", () => {
    it("maps server steps to the visible steps", () => {
      expect(["fetch", "check", "commit", "push"].map(failedStep)).toEqual([0, 1, 2, 3]);
    });
  });

  describe("stepStates", () => {
    it("waits when idle", () => {
      expect(stepStates("idle")).toEqual(steps.map(() => "waiting"));
    });

    it("works on connecting first", () => {
      expect(stepStates("connecting")).toEqual(["working", "waiting", "waiting", "waiting"]);
    });

    it("moves on once connected", () => {
      expect(stepStates("publishing")).toEqual(["done", "working", "waiting", "waiting"]);
    });

    it("finishes every step", () => {
      expect(stepStates("done")).toEqual(["done", "done", "done", "done"]);
    });

    it("marks the step that failed", () => {
      expect(stepStates("failed", 3)).toEqual(["done", "done", "done", "failed"]);
      expect(stepStates("failed")).toEqual(["failed", "waiting", "waiting", "waiting"]);
    });
  });
});
