import { NATIONS } from "../../data/nations";
import type { AfterAction } from "../../core/store";
import { NationMark } from "./NationMark";

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

/** After-Action Report (README §10): shown when a battle ends or the player leaves it. */
export function AfterActionReport({ report, onClose }: { report: AfterAction; onClose: () => void }) {
  const us = NATIONS[report.nation];
  const them = NATIONS[report.enemy];
  const acc = report.shotsFired > 0 ? Math.round((report.shotsHit / report.shotsFired) * 100) : 0;
  const verdict = report.result ? (report.result.won ? "VICTORY" : "DEFEAT") : "WITHDRAWN";
  const rows: [string, string | number][] = [
    ["Time in battle", mmss(report.durationSec)],
    ["Difficulty", report.difficulty[0].toUpperCase() + report.difficulty.slice(1)],
    ["Your kills", report.kills],
    ["Headshots", report.headshots],
    ["Accuracy", `${acc}% (${report.shotsHit}/${report.shotsFired})`],
    ["Squad kills", report.squadKills],
    [`${us.adjective} losses`, report.friendlyLosses],
    [`${them.adjective} losses`, report.enemyLosses],
    ["Our general", report.generals.ours],
    ["Their general", report.generals.theirs],
    ["Tickets left", report.tickets ? `${report.tickets[0]} – ${report.tickets[1]}` : "—"],
    ...(report.objectives ?? []).map((o): [string, string] => [o.name, o.owner === 0 ? "held by us" : o.owner === 1 ? "held by the enemy" : "neutral"]),
  ];
  return (
    <div className="menu aar" style={{ ["--accent" as string]: us.themeColor }}>
      <header className="menu-header">
        <h1 className={`aar-verdict ${report.result ? (report.result.won ? "won" : "lost") : ""}`}>{verdict}</h1>
        <p className="subtitle">After-Action Report</p>
      </header>
      <div className="aar-sides">
        <div>
          <NationMark marking={us.marking} size={48} />
          <span>{us.name}</span>
        </div>
        <span className="aar-vs">vs</span>
        <div>
          <NationMark marking={them.marking} size={48} />
          <span>{them.name}</span>
        </div>
      </div>
      {report.result && <p className="aar-reason">{report.result.reason}</p>}
      <table className="aar-table">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <th>{k}</th>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="deploy" onClick={onClose}>
        Back to menu
      </button>
    </div>
  );
}
