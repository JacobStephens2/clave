import { useEffect, useRef, useState } from "react";
import { FirstDance } from "./FirstDance.js";
import { BotMark } from "./BotTurn.js";
import { Choice } from "./Choice.js";
import type { Role } from "@clave/engine";
import { levels } from "../preferences.js";
import { useAppStore } from "../store.js";
import { MusicButton } from "./MusicPlayer.js";
import { RulesButton } from "./RulesDialog.js";
import { SoundEffectsButton } from "./SoundEffects.js";

const ROLES = [
  { id: "lead", name: "Lead" },
  { id: "follow", name: "Follow" },
] as const;

const SKILLS = [
  { id: "learning", name: "Learning", description: "I’m new to this. I’ll miss a step or two." },
  { id: "social", name: "Social dancer", description: "I know the song, and I slip now and then." },
  { id: "expert", name: "Expert", description: "I plan the whole song. Let’s shine." },
] as const;

export function HomeScreen() {
  const [createRole, setCreateRole] = useState<Role>("lead");
  const [joinRole, setJoinRole] = useState<Role>("follow");
  const [joinCode, setJoinCode] = useState("");
  const [panel, setPanel] = useState<"room" | "solo" | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const joinButton = useRef<HTMLButtonElement>(null);
  const [learning, setLearning] = useState(false);
  const practiceButton = useRef<HTMLButtonElement>(null);
  const activePanel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (panel && !learning) activePanel.current?.scrollIntoView({ block: "nearest" });
    setConfirmDiscard(false);
  }, [panel, learning]);
  const {
    hasHotseatResume,
    hasOnlineResume,
    savedSoloRole,
    nextLevel,
    nextSkill,
    chooseLevel,
    chooseSkill,
    newSolo,
    resumeSolo,
    discardSolo,
    newHotseat,
    resumeHotseat,
    discardHotseat,
    createOnline,
    joinOnline,
    resumeOnline,
    forgetOnline,
    leaveGame,
  } = useAppStore();

  useEffect(() => {
    // An invite link (#join=CODE) opens the join form with the code and the open seat chosen.
    const invited = /^#join=([A-Za-z0-9_-]+)$/.exec(location.hash)?.[1]?.toUpperCase();
    if (!invited) return;
    history.replaceState(null, "", location.pathname + location.search);
    setJoinCode(invited);
    setPanel("room");
    void fetch(`/api/rooms/${encodeURIComponent(invited)}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { availableRole?: Role | null } | null) => {
        if (body?.availableRole) setJoinRole(body.availableRole);
        joinButton.current?.focus();
      })
      .catch(() => undefined);
  }, []);

  if (learning)
    return (
      <FirstDance
        onExit={() => {
          setLearning(false);
          requestAnimationFrame(() => practiceButton.current?.focus());
        }}
      />
    );
  return (
    <main className="home">
      <header className="cover-toolbar">
        <span className="cover-label">
          <i className="record" aria-hidden="true" />A partner dance game
        </span>
        <div className="home-audio-controls" role="group" aria-label="Audio controls">
          <MusicButton />
          <SoundEffectsButton />
        </div>
        <RulesButton />
      </header>
      <div className="cover">
        <figure className="home-hero">
          <img
            src="/art/home-hero.webp"
            srcSet="/art/home-hero-960.webp 960w, /art/home-hero.webp 1536w"
            sizes="(max-width: 740px) 100vw, 60vw"
            width={1536}
            height={1024}
            alt="A couple dancing salsa as the house band plays."
            fetchPriority="high"
            draggable={false}
          />
          <figcaption>
            <i aria-hidden="true">✦</i> Llorarás <span>Oscar D’León</span>
          </figcaption>
        </figure>
        <div className="cover-menu">
          <div className="cover-type">
            <p>
              Cooperative <b>✦</b> 1–2 players <b>✦</b> Salsa
            </p>
            <h1>Clave</h1>
            <h2>Dance the song together.</h2>
            <p>
              Trade moves, answer your partner’s calls and earn Style. Keep your Connection alive to
              the last beat.
            </p>
          </div>
          <section className="play-panel" aria-label="Start playing">
            {hasHotseatResume && (
              <div className="resume-strip">
                <div>
                  <small>Saved on this device</small>
                  <strong>Your dance is waiting</strong>
                </div>
                <button type="button" className="button gold" onClick={resumeHotseat}>
                  Resume
                </button>
                <button type="button" className="text-button" onClick={discardHotseat}>
                  Discard
                </button>
              </div>
            )}
            {hasOnlineResume && (
              <div className="resume-strip network-resume">
                <div>
                  <small>Saved room seat</small>
                  <strong>Return to your partner</strong>
                </div>
                <button type="button" className="button outline" onClick={resumeOnline}>
                  Reconnect
                </button>
                <button type="button" className="text-button" onClick={forgetOnline}>
                  Forget
                </button>
              </div>
            )}

            <button
              type="button"
              ref={practiceButton}
              className="mode-card primary-mode"
              onClick={() => {
                leaveGame();
                setLearning(true);
              }}
            >
              <svg viewBox="0 0 32 32" aria-hidden="true">
                <path
                  d="M16 2Q17 15 30 16Q17 17 16 30Q15 17 2 16Q15 15 16 2Z"
                  fill="currentColor"
                />
                <path d="M26 2v8m-4-4h8" />
              </svg>
              <span>
                <strong>First dance</strong>
                <small>Learn by playing both roles</small>
              </span>
              <span className="arrow">→</span>
            </button>
            {levels.length > 0 && (
              <div className="level-choice">
                <Choice
                  legend="Level for a new dance"
                  options={levels}
                  value={nextLevel}
                  onChange={chooseLevel}
                />
              </div>
            )}
            <button
              type="button"
              className="mode-card bot-mode"
              aria-expanded={panel === "solo"}
              onClick={() => setPanel(panel === "solo" ? null : "solo")}
            >
              <BotMark />
              <span>
                <strong>Play with a bot</strong>
                <small>
                  {savedSoloRole
                    ? "Your dance with Coco is saved"
                    : "Team up with Coco for a full song"}
                </small>
              </span>
              <span className="arrow">{panel === "solo" ? "−" : "+"}</span>
            </button>
            {panel === "solo" && (
              <div ref={activePanel} className="solo-panel">
                {savedSoloRole ? (
                  <>
                    <p>
                      {confirmDiscard
                        ? "Discard your saved dance with Coco?"
                        : `You’re the ${savedSoloRole === "lead" ? "Lead" : "Follow"}. Pick up where you left off.`}
                    </p>
                    <div>
                      {confirmDiscard ? (
                        <>
                          <button
                            type="button"
                            className="button outline"
                            onClick={() => setConfirmDiscard(false)}
                          >
                            Keep dance
                          </button>
                          <button
                            type="button"
                            className="button cream"
                            onClick={() => {
                              discardSolo();
                              setConfirmDiscard(false);
                            }}
                          >
                            Discard dance
                          </button>
                        </>
                      ) : (
                        <>
                          <button type="button" className="button gold" onClick={resumeSolo}>
                            Resume with Coco
                          </button>
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => setConfirmDiscard(true)}
                          >
                            Start over
                          </button>
                        </>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <p>
                      You share one score. Lead to open the floor, or Follow to let Coco go first.
                    </p>
                    <Choice
                      legend="Coco dances as"
                      options={SKILLS}
                      value={nextSkill}
                      onChange={chooseSkill}
                    />
                    <div>
                      <button type="button" className="button gold" onClick={() => newSolo("lead")}>
                        Play as Lead
                      </button>
                      <button
                        type="button"
                        className="button cream"
                        onClick={() => newSolo("follow")}
                      >
                        Play as Follow
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
            <button type="button" className="mode-card" onClick={() => newHotseat()}>
              <svg viewBox="0 0 32 32" aria-hidden="true">
                <rect x="9" y="3" width="15" height="26" rx="3" />
                <path d="M14 25h5M5 10l-3 4 3 4m22-4 3 4-3 4" />
              </svg>
              <span>
                <strong>Pass & play</strong>
                <small>Take turns on one screen</small>
              </span>
              <span className="arrow">→</span>
            </button>

            <button
              type="button"
              className="mode-card"
              onClick={() => setPanel(panel === "room" ? null : "room")}
              aria-expanded={panel === "room"}
            >
              <svg viewBox="0 0 32 32" aria-hidden="true">
                <rect x="2" y="4" width="12" height="21" rx="2" />
                <rect x="18" y="7" width="12" height="21" rx="2" />
                <path d="M6 21h4m12 3h4" />
              </svg>
              <span>
                <strong>Two devices</strong>
                <small>Create or join a private room</small>
              </span>
              <span className="arrow">{panel === "room" ? "−" : "+"}</span>
            </button>

            {panel === "room" && (
              <div ref={activePanel} className="network-panel">
                <div className="network-column">
                  <h3>Create a room</h3>
                  <Choice
                    legend="I’ll dance as"
                    options={ROLES}
                    value={createRole}
                    onChange={setCreateRole}
                  />
                  <button
                    type="button"
                    className="button gold full"
                    onClick={() => void createOnline(createRole)}
                  >
                    Create room
                  </button>
                </div>
                <div className="network-divider">
                  <span>or</span>
                </div>
                <form
                  className="network-column"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void joinOnline(joinCode, joinRole);
                  }}
                >
                  <h3>Join your partner</h3>
                  <label className="code-input">
                    <span>Room code</span>
                    <input
                      value={joinCode}
                      onChange={(event) =>
                        setJoinCode(event.target.value.replace(/\s+/g, "").toUpperCase())
                      }
                      placeholder="PASTE CODE"
                      autoCapitalize="characters"
                      required
                    />
                  </label>
                  <Choice
                    legend="I’ll dance as"
                    options={ROLES}
                    value={joinRole}
                    onChange={setJoinRole}
                  />
                  <button ref={joinButton} type="submit" className="button cream full">
                    Join room
                  </button>
                </form>
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
