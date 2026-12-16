import { useEffect, useRef, useState } from "react";
import { FirstDance } from "./FirstDance.js";
import type { Role } from "@clave/engine";
import { useAppStore } from "../store.js";
import { MusicButton } from "./MusicPlayer.js";
import { RulesButton } from "./RulesDialog.js";
import { SoundEffectsButton } from "./SoundEffects.js";

function RoleChoice({
  value,
  onChange,
  legend,
}: {
  value: Role;
  onChange: (role: Role) => void;
  legend: string;
}) {
  const choose = (role: Role, target: HTMLElement) => {
    onChange(role);
    target.parentElement?.querySelector<HTMLElement>(`[data-role="${role}"]`)?.focus();
  };
  return (
    <fieldset className="role-choice" role="radiogroup">
      <legend>{legend}</legend>
      {(["lead", "follow"] as const).map((role) => (
        <button
          key={role}
          type="button"
          role="radio"
          aria-checked={value === role}
          tabIndex={value === role ? 0 : -1}
          data-role={role}
          className={value === role ? "selected" : ""}
          onClick={() => onChange(role)}
          onKeyDown={(event) => {
            if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
              event.preventDefault();
              choose(role === "lead" ? "follow" : "lead", event.currentTarget);
            }
          }}
        >
          {role === "lead" ? "Lead" : "Follow"}
        </button>
      ))}
    </fieldset>
  );
}

export function HomeScreen() {
  const [createRole, setCreateRole] = useState<Role>("lead");
  const [joinRole, setJoinRole] = useState<Role>("follow");
  const [joinCode, setJoinCode] = useState("");
  const [showNetwork, setShowNetwork] = useState(false);
  const joinButton = useRef<HTMLButtonElement>(null);
  const [learning, setLearning] = useState(false);
  const practiceButton = useRef<HTMLButtonElement>(null);
  const roomForm = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (showNetwork && !learning) roomForm.current?.scrollIntoView({ block: "nearest" });
  }, [showNetwork, learning]);
  const {
    hasHotseatResume,
    hasOnlineResume,
    newHotseat,
    resumeHotseat,
    discardHotseat,
    createOnline,
    joinOnline,
    resumeOnline,
    forgetOnline,
  } = useAppStore();

  useEffect(() => {
    // An invite link (#join=CODE) opens the join form with the code and the open seat chosen.
    const invited = /^#join=([A-Za-z0-9_-]+)$/.exec(location.hash)?.[1]?.toUpperCase();
    if (!invited) return;
    history.replaceState(null, "", location.pathname + location.search);
    setJoinCode(invited);
    setShowNetwork(true);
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
              Cooperative <b>✦</b> 2 players <b>✦</b> Salsa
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
              onClick={() => setLearning(true)}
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
            <button type="button" className="mode-card" onClick={newHotseat}>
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
              onClick={() => setShowNetwork((visible) => !visible)}
              aria-expanded={showNetwork}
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
              <span className="arrow">{showNetwork ? "−" : "+"}</span>
            </button>

            {showNetwork && (
              <div ref={roomForm} className="network-panel">
                <div className="network-column">
                  <h3>Create a room</h3>
                  <RoleChoice value={createRole} onChange={setCreateRole} legend="I’ll dance as" />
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
                  <RoleChoice value={joinRole} onChange={setJoinRole} legend="I’ll dance as" />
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
