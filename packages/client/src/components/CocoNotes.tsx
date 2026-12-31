import type { PlayerSnapshot } from "@clave/engine";
import { askLine, askedWords, cocoAskLine, keyAsks, type CocoNotes } from "../coco-notes.js";
import { useAppStore } from "../store.js";

/** Turns Coco's notes on and off, in the row of controls every solo dance keeps at the top. */
export function NotesButton() {
  const on = useAppStore((state) => state.notesOn);
  const setOn = useAppStore((state) => state.setNotesOn);
  return (
    <button
      type="button"
      className={`rules-button compact notes-button ${on ? "on" : ""}`}
      aria-label="Coco’s notes"
      aria-pressed={on}
      title={on ? "Coco’s notes are on" : "Coco’s notes are off"}
      onClick={() => setOn(!on)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 5h16v11H11l-5 4v-4H4z" />
        {on ? <path d="M8 9h8M8 12.5h5" /> : <path d="M3 21 21 3" />}
      </svg>
      <span>Notes {on ? "on" : "off"}</span>
    </button>
  );
}

/** Coco's word on the 8-count the person has just ended, or null when there is none. */
export function useLatestAskLine(view: PlayerSnapshot, since: number): string | null {
  const on = useAppStore((state) => state.notesOn);
  const note = useAppStore((state) => state.notes.asks.at(-1));
  if (!on || !note || note.songIndex !== view.songIndex - since) return null;
  return askLine(note, view.rules);
}

/** Coco's turn goes by quickly, so its last words wait here through the person's own 8-count. */
export function LatestNotes({ view }: { view: PlayerSnapshot }) {
  const on = useAppStore((state) => state.notesOn);
  const coco = useAppStore((state) => state.notes.coco);
  const line = useLatestAskLine(view, 2);
  const why = on && coco?.songIndex === view.songIndex - 1 ? cocoAskLine(coco) : null;
  if (!line && !why) return null;
  return (
    <details className="answer-hint coco-latest">
      <summary>Coco’s note</summary>
      {why && view.call && (
        <p>
          I called “{view.call.name}”. {why}
        </p>
      )}
      {line && <p>On your last 8-count: {line}</p>}
    </details>
  );
}

/** The end of the song: where asking for something else mattered most. */
export function SongNotes({ view, notes }: { view: PlayerSnapshot; notes: CocoNotes }) {
  const on = useAppStore((state) => state.notesOn);
  if (!on || notes.asks.length === 0) return null;
  const key = keyAsks(notes);
  return (
    <section className="song-recap-panel coco-recap" aria-labelledby="coco-recap-title">
      <h3 id="coco-recap-title">Coco’s notes</h3>
      {key.length === 0 ? (
        <p className="song-recap-note">I wouldn’t change a single ask.</p>
      ) : (
        <ol>
          {key.map((note) => (
            <li key={note.songIndex}>
              <b>8-count {note.songIndex + 1}</b>
              <span>
                {askedWords(note, view.rules)} {askLine(note, view.rules)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
