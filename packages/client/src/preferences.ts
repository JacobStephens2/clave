import { content, type Level } from "@clave/content";
import { BOT_SKILLS, type BotSkill } from "@clave/engine";

/**
 * What this browser remembers for the next dance. Storage that is blocked, full or damaged only
 * forgets a choice: it never stops a dance from starting.
 */
const LEVEL_KEY = "clave.level.v1";
const SKILL_KEY = "clave.skill.v1";
const NOTES_KEY = "clave.notes.v1";

export const levels: readonly Level[] = content.levels ?? [];
export const DEFAULT_SKILL: BotSkill = "social";

function recall(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The choice still holds until the page closes.
  }
}

/** The level a new game may be created at: this one, or the default when there is no such level. */
export const knownLevel = (id: string | null | undefined): string | undefined =>
  levels.find((level) => level.id === id)?.id ?? content.defaultLevel;

export const isSkill = (value: unknown): value is BotSkill =>
  BOT_SKILLS.some((skill) => skill === value);

export const rememberedLevel = () => knownLevel(recall(LEVEL_KEY));
export const rememberLevel = (id: string) => remember(LEVEL_KEY, id);

export function rememberedSkill(): BotSkill {
  const stored = recall(SKILL_KEY);
  return isSkill(stored) ? stored : DEFAULT_SKILL;
}
export const rememberSkill = (skill: BotSkill) => remember(SKILL_KEY, skill);

export const rememberedNotesOn = () => recall(NOTES_KEY) !== "off";
export const rememberNotesOn = (on: boolean) => remember(NOTES_KEY, on ? "on" : "off");
