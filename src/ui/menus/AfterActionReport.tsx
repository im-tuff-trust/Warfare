import { NATIONS } from "../../data/nations";
import type { AfterAction } from "../../core/store";
import { NationMark } from "./NationMark";
import { MEDALS } from "../../data/medals";
import { MODE_NAMES } from "../../systems/missions";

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
    ...(report.mode && report.mode !== "battle" ? [["Mode", MODE_NAMES[report.mode]] as [string, string]] : []),
    ["Squad lost", report.squadLosses ?? 0],
    ...((report.aircraftKills ?? 0) > 0 ? [["Aircraft shot down", report.aircraftKills] as [string, number]] : []),
    ...((report.vehicleKills ?? 0) > 0 ? [["Vehicles destroyed", report.vehicleKills] as [string, number]] : []),
    ...((report.buildingsDown ?? 0) > 0 ? [["Buildings brought down", report.buildingsDown] as [string, number]] : []),
    ...((report.rescued ?? 0) > 0 ? [["Airmen rescued", report.rescued] as [string, number]] : []),
    ...((report.patched ?? 0) > 0 ? [["Wounded patched up", report.patched] as [string, number]] : []),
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
      {report.campaign && <p className="aar-campaign">{report.campaign}</p>}
      {report.medals?.length > 0 && (
        <div className="aar-medals">
          {report.medals.map((id) => {
            const m = MEDALS.find((x) => x.id === id);
            if (!m) return null;
            return (
              <div key={id} className="medal" title={m.why}>
                <span className="ribbon">
                  {m.ribbon.map((c, i) => (
                    <i key={i} style={{ background: c }} />
                  ))}
                </span>
                <b>{m.name}</b>
                <small>{m.why}</small>
              </div>
            );
          })}
        </div>
      )}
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
