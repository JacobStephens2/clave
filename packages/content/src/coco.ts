import { z } from "zod";
import modelJson from "./data/coco.json" with { type: "json" };

/**
 * What Coco has learned by dancing against copies of itself: per level, one row of weights per
 * 8-count, by feature index (packages/engine/src/judgement.ts). Kept apart from the rules, so
 * a better-taught Coco never changes the content hash of a song.
 */
export interface CocoModel {
  /** Card IDs in the order their features were learned. */
  cards: string[];
  rows: number[][];
}

const FileSchema = z.object({
  cards: z.array(z.string()),
  default: z.string(),
  levels: z.record(z.string(), z.array(z.array(z.number())).length(16)),
});
const file = FileSchema.parse(modelJson);

/** The judgement learned at this level, or at the default one for any other rules. */
export function cocoModelFor(levelId: string | undefined): CocoModel {
  const rows = (levelId && file.levels[levelId]) || file.levels[file.default]!;
  return { cards: file.cards, rows };
}
