import { useSignal } from "@preact/signals";
import { useEffect, useRef } from "preact/hooks";
import { Palette as PaletteIcon, X } from "lucide";
import { Icon } from "../shell/icon.tsx";
import {
  closeTheme,
  curatedFonts,
  defaultChoice,
  fontChoice,
  hexColor,
  otherChoice,
  pixels,
  previewToken,
  resolvedPixels,
  setFont,
  setTokens,
  spacingOf,
  spacingTokens,
  theme,
  themeOpen,
  toggleTheme,
  tokenValue,
  type Spacing,
} from "./model.ts";
import "./theme.css";

const colors = [
  { token: "--color-text", label: "Text", help: "the colour of ordinary writing" },
  { token: "--color-bg", label: "Background", help: "the page colour behind everything" },
  { token: "--color-accent", label: "Links and highlights", help: "links, focus rings and the current tab" },
];

const sizes = [
  { token: "--max-width", label: "Page width", min: 600, max: 1600, step: 10, help: "how wide the content can get on big screens" },
  { token: "--gap", label: "Gap between blocks", min: 0, max: 64, step: 1, help: "space between images and columns in grids" },
];

const spacings: { value: Exclude<Spacing, "custom">; label: string }[] = [
  { value: "tight", label: "Tight" },
  { value: "normal", label: "Normal" },
  { value: "roomy", label: "Roomy" },
];

function ColorRow({ token, label, help }: (typeof colors)[number]) {
  const value = hexColor(tokenValue(token));
  return (
    <label class="theme-row" data-help={`${label}: ${help}`}>
      <span>{label}</span>
      <input
        type="color"
        aria-label={label}
        data-token={token}
        value={value}
        onInput={(event) => previewToken(token, event.currentTarget.value)}
        onChange={(event) => void setTokens({ [token]: event.currentTarget.value })}
      />
      <code>{value}</code>
    </label>
  );
}

function SizeRow({ token, label, min, max, step, help }: (typeof sizes)[number]) {
  const raw = tokenValue(token);
  const value = pixels(raw);
  const now = value ?? resolvedPixels(token);
  const save = (next: string) => next !== "" && void setTokens({ [token]: `${next}px` });
  const fluid = value === null && raw ? `; now ${raw}, which changes with the screen size` : "";
  return (
    <label class="theme-row" data-help={`${label}: ${help}${fluid}`}>
      <span>{label}</span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={now ?? min} onInput={(event) => previewToken(token, `${event.currentTarget.value}px`)} onChange={(event) => save(event.currentTarget.value)} />
      <span class="theme-number">
        <input type="number" aria-label={`${label} in pixels`} data-token={token} min={min} max={max} value={value ?? ""} placeholder={now === null ? "auto" : String(now)} onChange={(event) => save(event.currentTarget.value)} />
        px
      </span>
    </label>
  );
}

function FontRow({ token, label, fallback, help }: { token: string; label: string; fallback: string; help: string }) {
  const current = fontChoice(theme.value?.tokens[token]);
  const typing = useSignal<string | null>(null);
  const google = useSignal(true);
  const other = typing.value !== null || current.pick === otherChoice;
  const choose = (pick: string) => {
    if (pick === otherChoice) typing.value = current.family;
    else {
      typing.value = null;
      void setFont(token, pick === defaultChoice ? null : pick);
    }
  };
  const submit = (event: Event) => {
    event.preventDefault();
    const family = (typing.value ?? current.family).trim();
    if (!family) return;
    typing.value = null;
    void setFont(token, family, google.value);
  };
  return (
    <div class="theme-font" data-help={`${label}: ${help}`}>
      <label class="theme-row">
        <span>{label}</span>
        <select aria-label={label} data-token={token} value={other ? otherChoice : current.pick} onChange={(event) => choose(event.currentTarget.value)}>
          <option value={defaultChoice}>{fallback}</option>
          <optgroup label="Google Fonts">
            {curatedFonts.map((font) => (
              <option value={font.family}>{font.family}</option>
            ))}
          </optgroup>
          <option value={otherChoice}>Other font…</option>
        </select>
      </label>
      {other && (
        <form class="theme-other" onSubmit={submit}>
          <input type="text" aria-label={`${label} font name`} placeholder="Font name, e.g. Nunito" value={typing.value ?? current.family} onInput={(event) => (typing.value = event.currentTarget.value)} />
          <label data-help="Load the font from fonts.google.com; turn off for fonts already on the visitor's computer">
            <input type="checkbox" checked={google.value} onChange={(event) => (google.value = event.currentTarget.checked)} /> Google
          </label>
          <button type="submit">Use</button>
        </form>
      )}
    </div>
  );
}

function ThemePanel() {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (event: MouseEvent) => {
      if (!panel.current?.parentElement?.contains(event.target as Node)) closeTheme();
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, []);
  const keydown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    closeTheme();
  };
  const spacing = spacingOf(theme.value?.tokens ?? {});
  return (
    <div class="theme-panel" role="dialog" aria-label="Theme" ref={panel} onKeyDown={keydown}>
      <header>
        <strong>Theme</strong>
        <span class="theme-file">{theme.value ? (theme.value.exists ? "theme.css" : "creates theme.css") : "loading…"}</span>
        <button class="icon" aria-label="Close theme" data-help="Close (Esc)" onClick={closeTheme}>
          <Icon node={X} size={14} />
        </button>
      </header>
      {theme.value && (
        <>
          <section>
            <h3>Colours</h3>
            {colors.map((color) => (
              <ColorRow {...color} />
            ))}
          </section>
          <section>
            <h3>Fonts</h3>
            <FontRow token="--font-heading" label="Headings" fallback="Same as body text" help="the typeface for titles" />
            <FontRow token="--font-body" label="Body text" fallback="System default" help="the typeface for paragraphs, menus and captions" />
          </section>
          <section>
            <h3>Layout</h3>
            {sizes.map((size) => (
              <SizeRow {...size} />
            ))}
            <div class="theme-row" data-help="Spacing: how much room sits around sections and between paragraphs">
              <span>Spacing</span>
              <div class="theme-segments" role="radiogroup" aria-label="Spacing">
                {spacings.map((each) => (
                  <button role="radio" aria-checked={spacing === each.value} class={spacing === each.value ? "on" : ""} onClick={() => void setTokens(spacingTokens(each.value))}>
                    {each.label}
                  </button>
                ))}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export function ThemeButton() {
  return (
    <div class="theme-anchor">
      <button
        class={`icon ${themeOpen.value ? "on" : ""}`}
        title="Theme"
        aria-label="Theme"
        aria-pressed={themeOpen.value}
        data-help="Theme: colours, fonts and page width for the whole site"
        onClick={toggleTheme}
      >
        <Icon node={PaletteIcon} />
      </button>
      {themeOpen.value && <ThemePanel />}
    </div>
  );
}
