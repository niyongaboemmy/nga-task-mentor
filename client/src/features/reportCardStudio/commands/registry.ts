/**
 * Command registry for the ⌘K palette. Features register providers that
 * return commands for the current state; the palette lists and searches
 * them. registerCommands("my-feature", (ctx) => [...]) returns an unregister.
 */
import type { StudioActions } from "../shell/actionsContext";
import type { StudioState } from "../store/studioSlice";
import { createRegistry } from "../shell/createRegistry";

export interface StudioCommand {
  id: string;
  name: string;
  /** Short right-hand hint (current state or shortcut). */
  hint?: string;
  group?: string;
  /** Extra search words. */
  keywords?: string[];
  disabled?: boolean;
  run: () => void | Promise<void>;
}

export interface CommandContext {
  state: StudioState;
  actions: StudioActions;
}

export interface CommandProvider {
  id: string;
  /** Lower comes first. */
  order?: number;
  commands: (ctx: CommandContext) => StudioCommand[];
}

export const commandRegistry = createRegistry<CommandProvider>((a, b) => (a.order ?? 100) - (b.order ?? 100));

export function registerCommands(id: string, commands: CommandProvider["commands"], order?: number): () => void {
  return commandRegistry.register({ id, commands, order });
}

export function collectCommands(ctx: CommandContext): StudioCommand[] {
  const out: StudioCommand[] = [];
  for (const p of commandRegistry.list()) {
    try {
      out.push(...p.commands(ctx));
    } catch {
      // A broken provider must not take the palette down.
    }
  }
  return out;
}

/** Every word of the query must appear in the name, hint, group or keywords. */
export function matchCommands(list: StudioCommand[], query: string): StudioCommand[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((c) => {
    const hay = [c.name, c.hint, c.group, ...(c.keywords || [])].join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
