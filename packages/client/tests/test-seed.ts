/**
 * A fixed new-format test seed for a label: the label's value, zero-padded to 32 bytes of
 * hex - the same encoding `scripts/generate-golden.ts` uses for the golden replays
 * (ADR 0002). A label is only a name for a particular deal, never entropy.
 */
export const testSeed = (label: number): string => label.toString(16).padStart(64, "0");
