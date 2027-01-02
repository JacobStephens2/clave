import { canonicalStringify, sha256Hex } from "./canonical.js";
import { ContentSetSchema, type ContentSet } from "./schema.js";

/** Content ready to be played and stored: the set, its canonical bytes, and their hash. */
export interface ResolvedContent {
  content: ContentSet;
  contentBytes: string;
  contentHash: string;
}

/**
 * `base` with one level's overrides merged into its rules and `level` naming it: the level asked
 * for, or the default one. Content that names no default level resolves to itself.
 */
export function resolveLevel(base: ContentSet, levelId = base.defaultLevel): ResolvedContent {
  const resolved = levelId === undefined ? base : withLevel(base, levelId);
  const contentBytes = canonicalStringify(resolved);
  return { content: resolved, contentBytes, contentHash: sha256Hex(contentBytes) };
}

function withLevel(base: ContentSet, levelId: string): ContentSet {
  // One level's overrides would be left standing under the next one's.
  if (base.level !== undefined) throw new Error(`This content is already at level ${base.level}.`);
  const level = base.levels?.find(({ id }) => id === levelId);
  if (!level) throw new Error(`This content has no level ${levelId}.`);
  const { initialConnection, awkwardConnectionCost, missConnectionCost } = level.rules;
  const rules = { ...base.rules };
  if (initialConnection !== undefined) rules.initialConnection = initialConnection;
  if (awkwardConnectionCost) rules.awkwardConnectionCost = awkwardConnectionCost;
  else if (awkwardConnectionCost !== undefined) delete rules.awkwardConnectionCost;
  if (missConnectionCost !== undefined) {
    if (!rules.call) throw new Error(`Level ${levelId} prices a dropped call, but there are none.`);
    rules.call = { ...rules.call, missConnectionCost };
  }
  return ContentSetSchema.parse({ ...base, level: level.id, rules });
}
