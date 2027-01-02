import { rehydrateEnvelope, type BotSkill, type ResumeEnvelope, type Role } from "@clave/engine";
import { storedNotes, type CocoNotes } from "./coco-notes.js";
import { isSkill } from "./preferences.js";

interface SoloResume {
  role: Role;
  envelope: ResumeEnvelope;
  /** Absent in an entry saved before Coco had skills. */
  skill?: BotSkill;
  /** Absent in an entry saved before Coco kept notes. */
  notes?: CocoNotes;
}

interface DecodedResume<Entry> {
  envelope: unknown;
  withEnvelope: (envelope: ResumeEnvelope) => Entry;
}

function browserResumeEntry<Entry>(
  key: string,
  mode: "hot-seat" | "solo",
  decode: (stored: unknown) => DecodedResume<Entry> | null,
) {
  const write = (entry: Entry): void => localStorage.setItem(key, JSON.stringify(entry));

  return {
    read(): Entry | null {
      try {
        const raw = localStorage.getItem(key);
        if (raw === null) return null;
        const stored = decode(JSON.parse(raw));
        if (!stored) return null;

        const { kind, detail, envelope } = rehydrateEnvelope(stored.envelope);
        const record = stored.withEnvelope(envelope);
        if (kind !== "resumed") {
          // Skip the repair if another tab replaced or discarded the entry we read.
          if (localStorage.getItem(key) !== raw) return null;
          write(record);
          console.warn(`[clave] ${mode} Resume envelope ${kind}: ${detail}`);
        }
        return envelope.state.status === "unresumable" ? null : record;
      } catch {
        // An unreadable entry or a repair that could not be saved is unavailable for this read.
        return null;
      }
    },
    write,
    discard: (): void => localStorage.removeItem(key),
  };
}

export const hotseatResume = browserResumeEntry<ResumeEnvelope>(
  "clave.hotseat.v1",
  "hot-seat",
  (stored) => ({ envelope: stored, withEnvelope: (envelope) => envelope }),
);

export const soloResume = browserResumeEntry<SoloResume>("clave.solo.v1", "solo", (stored) => {
  if (
    typeof stored !== "object" ||
    stored === null ||
    !("role" in stored) ||
    !("envelope" in stored)
  ) {
    return null;
  }
  const { role, envelope } = stored;
  if (role !== "lead" && role !== "follow") return null;
  return {
    envelope,
    withEnvelope: (rehydrated) => ({
      role,
      envelope: rehydrated,
      ...("skill" in stored && isSkill(stored.skill) ? { skill: stored.skill } : {}),
      ...("notes" in stored ? { notes: storedNotes(stored.notes) } : {}),
    }),
  };
});
