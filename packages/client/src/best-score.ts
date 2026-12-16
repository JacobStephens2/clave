// Local to this browser. A retuned deck has a different score to beat.
const key = (hash: string, solo: boolean) => `clave.best.v1.${solo ? "solo." : ""}${hash}`;

export function bestScore(hash: string, solo: boolean): number | null {
  try {
    const stored = localStorage.getItem(key(hash, solo));
    if (!stored) return null;
    const score = Number(stored);
    return Number.isSafeInteger(score) && score >= 0 ? score : null;
  } catch {
    return null;
  }
}

export function rememberScore(hash: string, score: number, solo: boolean) {
  if (score <= (bestScore(hash, solo) ?? -1)) return;
  try {
    localStorage.setItem(key(hash, solo), String(score));
  } catch {
    // In private browsing the recap still works without a record.
  }
}
