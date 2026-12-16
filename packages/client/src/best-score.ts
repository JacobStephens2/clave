// Local to this browser. A retuned deck has a different score to beat.
const key = (hash: string) => `clave.best.v1.${hash}`;

export function bestScore(hash: string): number | null {
  try {
    const stored = localStorage.getItem(key(hash));
    if (!stored) return null;
    const score = Number(stored);
    return Number.isSafeInteger(score) && score >= 0 ? score : null;
  } catch {
    return null;
  }
}

export function rememberScore(hash: string, score: number) {
  if (score <= (bestScore(hash) ?? -1)) return;
  try {
    localStorage.setItem(key(hash), String(score));
  } catch {
    // In private browsing the recap still works without a record.
  }
}
