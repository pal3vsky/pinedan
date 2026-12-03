import { createRef } from "preact";
import { signal } from "@preact/signals";
import { Check, CircleAlert, CloudUpload, ExternalLink, LoaderCircle, RefreshCw } from "lucide";
import { registerCommand } from "../commands.ts";
import { host } from "../host.ts";
import { Popover, anchorOf } from "../popover.tsx";
import { Icon } from "../shell/icon.tsx";
import { badgeText, buttonLabel, changeLines, failedStep, stepStates, steps, type Failure, type Published, type Status, type StepState } from "./status.ts";

type Phase = "idle" | "connecting" | "publishing" | "done" | "failed";

type Run = { phase: Phase; failure?: Failure; result?: Published; pulled?: number };

export const publishStatus = signal<Status | Failure | null>(null);
export const publishOpen = signal(false);
const run = signal<Run>({ phase: "idle" });
const message = signal("");
const syncing = signal(false);
const checking = signal(false);

const button = createRef<HTMLButtonElement>();
let timer: ReturnType<typeof setTimeout> | undefined;
let asked = 0;

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T | Failure> {
  try {
    const response = await fetch(`/__pinedan/api/${path}`, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    return (await response.json()) as T | Failure;
  } catch {
    return { ok: false, step: "offline", message: "Couldn't reach pinedan. Is it still running?", detail: "" };
  }
}

export async function loadPublishStatus(): Promise<void> {
  const ticket = ++asked;
  const status = await request<Status>("publish/status");
  if (ticket === asked) publishStatus.value = status;
}

export function refreshPublishSoon(delay = 1500) {
  clearTimeout(timer);
  timer = setTimeout(() => void loadPublishStatus(), delay);
}

export function startPublishPolling(every = 60_000) {
  void loadPublishStatus();
  return setInterval(() => publishOpen.peek() || run.peek().phase === "publishing" || void loadPublishStatus(), every);
}

async function publishNow() {
  run.value = { phase: "connecting" };
  await loadPublishStatus();
  const status = publishStatus.peek();
  if (!status?.ok) return (run.value = { phase: "failed", failure: status ?? undefined });
  run.value = { phase: "publishing" };
  const result = await request<Published>("publish", "POST", { message: message.peek().trim() || undefined });
  if (result.ok) {
    run.value = { phase: "done", result };
    message.value = "";
  } else run.value = { phase: "failed", failure: result };
  host.changed();
  void loadPublishStatus();
}

async function getLatest() {
  syncing.value = true;
  const result = await request<{ ok: true; pulled: number }>("publish/sync", "POST");
  syncing.value = false;
  if (!result.ok) return (run.value = { phase: "failed", failure: result });
  run.value = { phase: "idle", pulled: result.pulled };
  await Promise.all([loadPublishStatus(), host.refreshPages()]);
  host.reloadPage();
  host.changed();
}

export function openPublish() {
  publishOpen.value = true;
  if (run.peek().phase !== "publishing" && run.peek().phase !== "connecting") run.value = { phase: "idle" };
  checking.value = true;
  void loadPublishStatus().then(() => (checking.value = false));
}

function StepIcon({ state }: { state: StepState }) {
  if (state === "done") return <Icon node={Check} size={14} />;
  if (state === "working") return <span class="spin"><Icon node={LoaderCircle} size={14} /></span>;
  if (state === "failed") return <Icon node={CircleAlert} size={14} />;
  return <span class="dot" />;
}

function Steps({ phase, failure }: Run) {
  const states = stepStates(phase, failure ? failedStep(failure.step) : 0);
  return (
    <ol class="steps">
      {steps.map((label, index) => (
        <li class={`step ${states[index]}`}>
          <StepIcon state={states[index]!} />
          {label}
        </li>
      ))}
    </ol>
  );
}

function FailureNote({ failure, tone = "error" }: { failure: Failure; tone?: "error" | "info" }) {
  return (
    <div class={`notice ${tone === "error" ? "error" : ""}`}>
      <p>{failure.message}</p>
      {failure.step === "behind" && (
        <button class="button" disabled={syncing.value} onClick={getLatest}>
          <Icon node={RefreshCw} size={14} /> {syncing.value ? "Getting the latest…" : "Get latest"}
        </button>
      )}
      {failure.detail && (
        <details>
          <summary>Details for whoever helps you</summary>
          <pre>{failure.detail}</pre>
        </details>
      )}
    </div>
  );
}

function Changes({ status }: { status: Status }) {
  const lines = changeLines(status);
  if (!lines.length) return <p class="muted">Everything is published. Edits you make will show up here.</p>;
  return (
    <ul class="changes">
      {lines.map((line) => (
        <li>{line}</li>
      ))}
    </ul>
  );
}

function PublishSheet() {
  const status = publishStatus.value;
  const current = run.value;
  const anchor = anchorOf(button.current);
  if (!anchor) return null;
  const working = current.phase === "connecting" || current.phase === "publishing";
  const nothing = status?.ok && !changeLines(status).length;
  const behind = status?.ok && status.behind > 0 && current.phase !== "failed";
  return (
    <Popover anchor={anchor} align="right" width={360} label="Publish" owner="publish" onClose={() => (publishOpen.value = false)}>
      <div class="sheet-head">
        <span>Publish</span>
        <span class="muted">put your changes on the live site</span>
      </div>
      <div class="sheet-body">
        {current.pulled !== undefined && <p class="notice">Got {current.pulled ? `${current.pulled} newer change${current.pulled === 1 ? "" : "s"}` : "everything"} from GitHub. You can publish now.</p>}
        {status === null || (checking.value && current.phase === "idle") ? (
          <p class="muted">Checking for changes…</p>
        ) : !status.ok && current.phase === "idle" ? (
          <FailureNote failure={status} />
        ) : status.ok && current.phase !== "done" ? (
          <Changes status={status} />
        ) : null}
        {behind && (
          <FailureNote
            tone="info"
            failure={{ ok: false, step: "behind", message: `GitHub has ${status.behind} newer change${status.behind === 1 ? "" : "s"}. Get them before publishing.`, detail: "" }}
          />
        )}
        {current.phase !== "idle" && <Steps {...current} />}
        {current.phase === "failed" && current.failure && <FailureNote failure={current.failure} />}
        {current.phase === "done" && current.result && (
          <div class="notice success">
            <p>Published. The live site updates in a minute or two.</p>
            {current.result.url && (
              <a href={current.result.url} target="_blank" rel="noreferrer">
                Watch it go live <Icon node={ExternalLink} size={12} />
              </a>
            )}
          </div>
        )}
        {status?.ok && !nothing && current.phase !== "done" && (
          <>
            <input
              class="field"
              placeholder="Note about these changes (optional)"
              aria-label="Note about these changes"
              value={message.value}
              disabled={working}
              onInput={(event) => (message.value = event.currentTarget.value)}
              onKeyDown={(event) => event.key === "Enter" && !working && !behind && void publishNow()}
            />
            <div class="actions">
              <button class="button primary" disabled={working || !!behind} onClick={publishNow}>
                <Icon node={CloudUpload} size={14} /> {working ? "Publishing…" : "Publish"}
              </button>
            </div>
          </>
        )}
      </div>
    </Popover>
  );
}

export function PublishButton() {
  const status = publishStatus.value;
  const badge = badgeText(status);
  const label = buttonLabel(status);
  return (
    <>
      <button
        class={`icon ${publishOpen.value ? "on" : ""}`}
        title={label}
        aria-label={label}
        aria-expanded={publishOpen.value}
        data-owner="publish"
        ref={button}
        onClick={() => (publishOpen.value ? (publishOpen.value = false) : openPublish())}
      >
        <Icon node={CloudUpload} />
        {badge && <span class={`badge ${status?.ok ? "" : "warn"}`}>{badge}</span>}
      </button>
      {publishOpen.value && <PublishSheet />}
    </>
  );
}

registerCommand({ id: "publish.open", title: "Publish…", section: "Publish", keywords: ["live", "deploy", "github", "upload", "push"], run: openPublish });
registerCommand({
  id: "publish.sync",
  title: "Get latest from GitHub",
  section: "Publish",
  keywords: ["sync", "pull", "update", "behind"],
  run: async () => {
    openPublish();
    await getLatest();
  },
});
