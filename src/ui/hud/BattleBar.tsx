import { useGameStore } from "../../core/store";

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

/**
 * Top-centre battle status (README §2): both sides' tickets, the clock, and each capture point's
 * holder with a bar showing who is taking it.
 */
export function BattleBar() {
  const b = useGameStore((s) => s.battle);
  if (!b) return null;
  const here = b.points.find((p) => p.here);
  return (
    <div className="battle-bar">
      <div className="bb-row">
        <div className="bb-tickets ours">
          <b>{b.tickets[0]}</b>
          <i style={{ width: `${(100 * b.tickets[0]) / b.startTickets}%` }} />
        </div>
        <div className="bb-points">
          {b.points.map((p) => (
            <div key={p.id} className={`bb-point owner${p.owner} ${p.contested ? "contested" : ""} ${p.here ? "here" : ""}`} title={p.name}>
              {p.id}
              <i className={p.control >= 0 ? "ours" : "theirs"} style={{ width: `${Math.abs(p.control) * 100}%` }} />
            </div>
          ))}
        </div>
        <div className="bb-tickets theirs">
          <b>{b.tickets[1]}</b>
          <i style={{ width: `${(100 * b.tickets[1]) / b.startTickets}%` }} />
        </div>
      </div>
      <div className="bb-clock">{mmss(b.timeLeft)}</div>
      {here && (
        <div className={`bb-here ${here.contested ? "contested" : ""}`}>
          {here.contested
            ? `${here.id} · ${here.name} — CONTESTED`
            : here.owner === 0 && here.control >= 1
              ? `${here.id} · ${here.name} — held`
              : `${here.control > 0 && here.owner !== 0 ? "Capturing" : here.owner === 1 || here.control < 0 ? "Neutralising" : "Securing"} ${here.id} · ${here.name}`}
        </div>
      )}
    </div>
  );
}
