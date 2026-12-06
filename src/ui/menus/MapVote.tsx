import { useEffect, useMemo, useRef, useState } from "react";
import { BALANCE } from "../../config/balance";
import { useGameStore } from "../../core/store";
import { MAPS, type MapId } from "../../data/maps";
import { tallyVotes } from "../../systems/mapVote";
import { DropZonePicker } from "./DropZonePicker";
import { SniperSetup } from "./SniperSetup";

const BOT_NAMES = ["Pvt. Baker", "Cpl. Dupont", "Sgt. Hughes", "Pvt. Kowalski", "Lt. Moreau", "Pvt. Ivanov", "Cpl. Fletcher"];

interface Voter {
  name: string;
  /** When they vote (seconds into the vote) and for what. */
  at: number;
  pick: MapId;
}

/**
 * Map vote before each battle (user request): every map is on the ballot, voting runs for a
 * fixed time and the most votes wins. The other voters are bots until multiplayer brings real
 * players; then their votes come from the lobby instead.
 */
export function MapVote({ onDeploy, onBack }: { onDeploy: () => void; onBack: () => void }) {
  const V = BALANCE.mapVote;
  const updateSelection = useGameStore((s) => s.updateSelection);
  const deployAs = useGameStore((s) => s.selection.deployAs);
  const [mine, setMine] = useState<MapId | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [winner, setWinner] = useState<MapId | null>(null);
  const started = useRef(performance.now());
  // The bots decide up front, voting at staggered times.
  const bots = useMemo<Voter[]>(
    () => BOT_NAMES.slice(0, V.botVoters).map((name) => ({ name, at: 1 + Math.random() * (V.durationSec * 0.6), pick: MAPS[Math.floor(Math.random() * MAPS.length)].id })),
    [V.botVoters, V.durationSec],
  );

  useEffect(() => {
    if (winner) return;
    const id = setInterval(() => setElapsed((performance.now() - started.current) / 1000), 200);
    return () => clearInterval(id);
  }, [winner]);

  const cast = bots.filter((b) => b.at <= elapsed);
  const votes: MapId[] = [...cast.map((b) => b.pick), ...(mine ? [mine] : [])];
  const left = Math.max(0, Math.ceil(V.durationSec - elapsed));

  // Close the vote when time is up (or everyone has voted and the player asked to finish).
  const close = () => {
    if (winner) return;
    const all: MapId[] = [...bots.map((b) => b.pick), ...(mine ? [mine] : [])];
    const w = tallyVotes(all);
    setWinner(w);
    updateSelection({ map: w });
  };
  useEffect(() => {
    if (!winner && elapsed >= V.durationSec) close();
  });

  const needsPicker = deployAs === "para" || deployAs === "glider" || deployAs === "sniper";
  // Straight in once the vote is decided, unless a drop zone or nest has to be picked first.
  useEffect(() => {
    if (!winner || needsPicker) return;
    const id = setTimeout(onDeploy, V.resultHoldSec * 1000);
    return () => clearTimeout(id);
  }, [winner, needsPicker, onDeploy, V.resultHoldSec]);

  const counts = (id: MapId) => (winner ? [...bots.map((b) => b.pick), ...(mine ? [mine] : [])] : votes).filter((v) => v === id).length;
  const total = winner ? bots.length + (mine ? 1 : 0) : votes.length;

  return (
    <div className="menu map-vote">
      <header className="menu-header">
        <h1>{winner ? "Next battle" : "Vote for the map"}</h1>
        <p className="subtitle">
          {winner ? MAPS.find((m) => m.id === winner)?.name : `Voting closes in ${left} s · ${votes.length}/${bots.length + 1} voted`}
        </p>
      </header>
      <div className="vote-cards">
        {MAPS.map((m) => {
          const n = counts(m.id);
          return (
            <button
              key={m.id}
              className={`card vote-card ${mine === m.id ? "selected" : ""} ${winner === m.id ? "winner" : ""} ${winner && winner !== m.id ? "lost" : ""}`}
              disabled={!!winner}
              onClick={() => setMine(m.id)}
            >
              <b>{m.name}</b>
              <small>{m.blurb}</small>
              <div className="vote-bar">
                <i style={{ width: `${total ? (100 * n) / total : 0}%` }} />
              </div>
              <span className="vote-count">
                {n} vote{n === 1 ? "" : "s"}
                {mine === m.id ? " · yours" : ""}
              </span>
            </button>
          );
        })}
      </div>
      {!winner && (
        <ul className="vote-log">
          {cast.map((b) => (
            <li key={b.name}>
              {b.name} voted <b>{MAPS.find((m) => m.id === b.pick)?.name}</b>
            </li>
          ))}
        </ul>
      )}
      {winner && needsPicker && (
        <section>
          <h2>{deployAs === "sniper" ? "Sniper team" : deployAs === "glider" ? "Landing zone" : "Drop zone"}</h2>
          {deployAs === "sniper" ? <SniperSetup /> : <DropZonePicker />}
        </section>
      )}
      <div className="vote-actions">
        {!winner && (
          <>
            <button className="secondary" onClick={onBack}>
              Back
            </button>
            <button className="deploy" disabled={!mine} onClick={close}>
              {mine ? "Close the vote" : "Pick a map"}
            </button>
          </>
        )}
        {winner && needsPicker && (
          <button className="deploy" onClick={onDeploy}>
            Deploy
          </button>
        )}
        {winner && !needsPicker && <p className="subtitle">Deploying…</p>}
      </div>
    </div>
  );
}
