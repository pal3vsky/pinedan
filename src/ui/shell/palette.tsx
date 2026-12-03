import { signal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { commands, searchCommands, type Command } from "../commands.ts";
import { formatKeys, groupKeymap, keymap } from "../keymap.ts";

export type PaletteMode = "commands" | "help";

export const paletteMode = signal<PaletteMode | null>(null);

const query = signal("");
const active = signal(0);

export const mac = /Mac|iPhone|iPad/.test(navigator.platform);

export function togglePalette(mode: PaletteMode = "commands") {
  query.value = "";
  active.value = 0;
  paletteMode.value = paletteMode.peek() === mode ? null : mode;
}

function Keys({ keys }: { keys: string }) {
  return <kbd>{formatKeys(keys, mac)}</kbd>;
}

function Help() {
  return (
    <div class="palette-list help">
      {groupKeymap(keymap).map(([group, entries]) => (
        <section>
          <h3 class="palette-group">{group}</h3>
          <ul role="list">
            {entries.map((entry) => (
              <li class="palette-item static">
                <span class="title">{entry.title}</span>
                <Keys keys={entry.keys} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Results({ list, active, choose }: { list: Command[]; active: number; choose: (command: Command) => void }) {
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);
  if (!list.length) return <p class="palette-empty">No matching commands</p>;
  return (
    <ul class="palette-list" role="listbox" ref={listRef}>
      {list.map((command, index) => (
        <li
          class={`palette-item ${index === active ? "active" : ""}`}
          role="option"
          aria-selected={index === active}
          data-command={command.id}
          onMouseDown={(event) => {
            event.preventDefault();
            choose(command);
          }}
        >
          <span class="title">{command.title}</span>
          {command.section && <span class="section">{command.section}</span>}
          {command.shortcut && <Keys keys={command.shortcut} />}
        </li>
      ))}
    </ul>
  );
}

export function Palette() {
  const mode = paletteMode.value;
  const list = searchCommands(commands.value, query.value);
  const current = Math.min(active.value, Math.max(0, list.length - 1));
  const close = () => (paletteMode.value = null);
  const choose = (command: Command) => {
    close();
    void command.run();
  };
  const keydown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      return close();
    }
    if (mode !== "commands") return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      active.value = list.length ? (current + step + list.length) % list.length : 0;
    } else if (event.key === "Enter") {
      event.preventDefault();
      const command = list[current];
      if (command) choose(command);
    }
  };
  if (!mode) return null;
  return (
    <div class="palette-backdrop" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div class="palette" role="dialog" aria-label={mode === "help" ? "Keyboard shortcuts" : "Command palette"} onKeyDown={keydown}>
        {mode === "commands" ? (
          <>
            <input
              class="palette-input"
              placeholder="Type a command"
              aria-label="Command"
              value={query.value}
              ref={(element) => element?.focus()}
              onInput={(event) => {
                query.value = event.currentTarget.value;
                active.value = 0;
              }}
            />
            <Results list={list} active={current} choose={choose} />
          </>
        ) : (
          <>
            <div class="palette-heading" tabIndex={-1} ref={(element) => element?.focus()}>
              Keyboard shortcuts
            </div>
            <Help />
          </>
        )}
      </div>
    </div>
  );
}
