import { useEffect, useState } from "react";
import { MAPS } from "../../data/maps";
import { NATIONS } from "../../data/nations";
import { net, type NetStatus } from "../../net/session";

export function useNet(): NetStatus {
  const [s, setS] = useState(net.status);
  useEffect(() => net.subscribe(setS), []);
  return s;
}

/**
 * Multiplayer lobby (team PvP + AI): who is on which side, the map vote among the real players,
 * and the host's Start. AI soldiers fill both sides' ranks once the battle begins.
 */
export function Lobby({ onStart, onLeave }: { onStart: () => void; onLeave: () => void }) {
  const st = useNet();
  const lobby = st.lobby;

  if (st.phase === "error")
    return (
      <div className="menu lobby">
        <h1>Multiplayer</h1>
        <p className="error-text">{st.error}</p>
        <button className="secondary" onClick={onLeave}>
          Back to menu
        </button>
      </div>
    );
  if (st.phase === "connecting" || !lobby)
    return (
      <div className="menu lobby">
        <h1>Multiplayer</h1>
        <p>{st.role === "host" ? "Opening a room…" : `Joining ${st.code}…`}</p>
        <button className="secondary" onClick={onLeave}>
          Cancel
        </button>
      </div>
    );

  const me = lobby.players.find((p) => p.id === st.you);
  const tally = new Map<string, number>();
  for (const p of lobby.players) if (p.vote) tally.set(p.vote, (tally.get(p.vote) ?? 0) + 1);

  return (
    <div className="menu lobby">
      <header className="menu-header">
        <h1>Multiplayer lobby</h1>
        <p className="subtitle">
          Room code <b className="room-code">{st.code}</b> — share it with your friends · difficulty {lobby.difficulty}
        </p>
      </header>

      <div className="lobby-sides">
        {([0, 1] as const).map((team) => {
          const n = NATIONS[lobby.nations[team]];
          return (
            <section key={team} className="lobby-side" style={{ ["--accent" as string]: n.themeColor }}>
              <h2>{n.name}</h2>
              <ul>
                {lobby.players
                  .filter((p) => p.team === team)
                  .map((p) => (
                    <li key={p.id} className={p.id === st.you ? "me" : ""}>
                      {p.name}
                      {p.host && <small> · host</small>}
                      {p.vote && <small> · votes {MAPS.find((m) => m.id === p.vote)?.name}</small>}
                    </li>
                  ))}
                <li className="ai">+ AI soldiers fill the ranks</li>
              </ul>
              {me && me.team !== team && !me.host && (
                <button className="secondary" onClick={() => net.setTeam(team)}>
                  Join this side
                </button>
              )}
            </section>
          );
        })}
      </div>

      <section>
        <h2>Map vote</h2>
        <div className="vote-cards">
          {MAPS.map((m) => (
            <button key={m.id} className={`vote-card ${me?.vote === m.id ? "winner" : ""}`} onClick={() => net.vote(m.id)}>
              <b>{m.name}</b>
              <small>{m.blurb}</small>
              <span className="vote-count">
                {tally.get(m.id) ?? 0} vote{tally.get(m.id) === 1 ? "" : "s"}
              </span>
            </button>
          ))}
        </div>
      </section>

      <div className="row-buttons">
        {st.role === "host" ? (
          <button className="deploy" onClick={onStart}>
            Start the battle
          </button>
        ) : (
          <p className="hint">Waiting for the host to start…</p>
        )}
        <button className="secondary" onClick={onLeave}>
          Leave
        </button>
      </div>
    </div>
  );
}
