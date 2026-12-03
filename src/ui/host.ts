import { signal, type Signal } from "@preact/signals";

export type Host = {
  page: Signal<string>;
  pages: Signal<string[]>;
  editMode: () => boolean;
  frame: () => HTMLIFrameElement | null;
  say: (text: string, error?: boolean) => void;
  openPage: (page: string) => void;
  reloadPage: () => void;
  refreshPages: () => Promise<void>;
  changed: () => void;
};

export const host: Host = {
  page: signal("index.html"),
  pages: signal([]),
  editMode: () => true,
  frame: () => null,
  say: () => {},
  openPage: () => {},
  reloadPage: () => {},
  refreshPages: async () => {},
  changed: () => {},
};

export function connectHost(next: Partial<Host>) {
  Object.assign(host, next);
}

export function frameDocument(): Document | null {
  return host.frame()?.contentDocument ?? null;
}
