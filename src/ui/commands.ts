import { signal } from "@preact/signals";
import { fuzzyScore } from "./fuzzy.ts";

export type Command = {
  id: string;
  title: string;
  keywords?: string[];
  section?: string;
  shortcut?: string;
  run: () => unknown;
};

export const commands = signal<Command[]>([]);

export function registerCommand(command: Command): () => void {
  const list = commands.peek();
  const index = list.findIndex((existing) => existing.id === command.id);
  commands.value = index < 0 ? [...list, command] : list.map((existing, at) => (at === index ? command : existing));
  return () => unregisterCommand(command.id);
}

export function unregisterCommand(id: string) {
  commands.value = commands.peek().filter((command) => command.id !== id);
}

export function runCommand(id: string): boolean {
  const command = commands.peek().find((existing) => existing.id === id);
  if (!command) return false;
  void command.run();
  return true;
}

function commandScore(command: Command, query: string): number | null {
  const scores = [
    fuzzyScore(query, command.title),
    fuzzyScore(query, [command.section, ...(command.keywords ?? [])].filter(Boolean).join(" ")),
    fuzzyScore(query, [command.title, command.section, ...(command.keywords ?? [])].filter(Boolean).join(" ")),
  ].map((score, index) => (score === null ? null : score - index * 2));
  const found = scores.filter((score): score is number => score !== null);
  return found.length ? Math.max(...found) : null;
}

export function searchCommands(list: Command[], query: string): Command[] {
  if (!query.trim()) return list;
  return list
    .map((command, index) => ({ command, index, score: commandScore(command, query) }))
    .filter((entry): entry is { command: Command; index: number; score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.command);
}
