import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import {
  applyEnvelopeAction,
  createEnvelope,
  envelopeSnapshot,
  shuffleSeedFromLegacySeed,
  type GameAction,
} from "./index.js";

const terminal = createInterface({ input: stdin, output: stdout });
// A fixed, deliberately low-entropy seed: the terminal table deals the same game every run.
let envelope = createEnvelope({ seed: shuffleSeedFromLegacySeed(20260718) });

console.log(
  "\nCLAVE · terminal table\nChoose a legal action by number. Ctrl-C leaves the dance.\n",
);

while (envelope.state.status === "setup" || envelope.state.status === "playing") {
  const role =
    envelope.state.status === "setup" ? envelope.state.setupRole : envelope.state.activeRole;
  const view = envelopeSnapshot(envelope, role);
  console.log(
    `\n${role.toUpperCase()} · ${view.phase} · Count ${Math.max(0, view.songIndex + 1)}/16`,
  );
  console.log(
    `Connection ${view.shared.connection} · Style ${view.shared.style} · Afinque ${view.afinque.links}/${view.afinque.cap} · $${view.self.money}`,
  );
  if (view.call)
    console.log(
      `Called: ${view.call.name} — ${view.call.ask} · ${view.call.style} Style${
        view.call.inPocket ? " · in the pocket" : ""
      } · ${view.call.met ? "met" : "not met yet"}`,
    );
  console.log(
    `Hand: ${view.self.hand.map((entry, index) => `${index + 1}. ${entry.card.name}`).join(" · ")}`,
  );
  const actions = view.legalActions.filter(
    (action) => action.type !== "SIGNAL_CARD" && action.type !== "CLEAR_SIGNAL",
  );
  actions.forEach((action, index) => console.log(`${index + 1}) ${JSON.stringify(action)}`));
  const answer = Number.parseInt(await terminal.question("> "), 10);
  const action = actions[answer - 1] as GameAction | undefined;
  if (!action) {
    console.log("Choose one of the listed actions.");
    continue;
  }
  const result = applyEnvelopeAction(envelope, action);
  if (!result.ok) console.log(result.error.message);
  else envelope = result.envelope;
}

console.log(
  `\n${envelope.state.status.toUpperCase()} · ${envelope.state.finalScore ?? 0} points · ${envelope.state.rating ?? "Connection lost"}\n`,
);
terminal.close();
