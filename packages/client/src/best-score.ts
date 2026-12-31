import type { BotSkill } from "@clave/engine";

/** Who the score was danced with: Coco at one skill, or null for another person. */
export type ScorePartner = BotSkill | null;

// Local to this browser. A retuned deck, and each level, has a different score to beat.
const key = (hash: string, partner: ScorePartner) =>
  `clave.best.v1.${partner ? `solo.${partner}.` : ""}${hash}`;

export function bestScore(hash: string, partner: ScorePartner): number | null {
  try {
    const stored = localStorage.getItem(key(hash, partner));
    if (!stored) return null;
    const score = Number(stored);
    return Number.isSafeInteger(score) && score >= 0 ? score : null;
  } catch {
    return null;
  }
}

export function rememberScore(hash: string, score: number, partner: ScorePartner) {
  if (score <= (bestScore(hash, partner) ?? -1)) return;
  try {
    localStorage.setItem(key(hash, partner), String(score));
  } catch {
    // In private browsing the recap still works without a record.
  }
}
