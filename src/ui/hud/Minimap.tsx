import { useGameStore, type MinimapItem } from "../../core/store";

const R = 88;

function Marker({ m }: { m: MinimapItem }) {
  const x = m.x * R;
  const y = m.y * R;
  switch (m.kind) {
    case "self":
      return <path d="M 0 -7 L 5 5 L 0 2 L -5 5 Z" fill="#f4eedc" stroke="#111" strokeWidth="1" />;
    case "squad":
      return <circle cx={x} cy={y} r="3.5" fill="#7dd6ff" stroke="#111" strokeWidth="1" />;
    case "ally":
      return <circle cx={x} cy={y} r="2.8" fill="#5a9fd0" stroke="#111" strokeWidth="1" />;
    case "tank":
      return <rect x={x - 4.5} y={y - 4.5} width="9" height="9" fill="#7dd6ff" stroke="#111" strokeWidth="1" />;
    case "enemy":
      return <circle cx={x} cy={y} r="3.5" fill="#ff5a3a" stroke="#111" strokeWidth="1" />;
    case "enemyPlane":
      return <path d={`M ${x} ${y - 6} L ${x + 6} ${y + 4} L ${x - 6} ${y + 4} Z`} fill="#ff5a3a" stroke="#111" strokeWidth="1" />;
    case "objective": {
      const fill = m.owner === 0 ? "#3f86d8" : m.owner === 1 ? "#d0482e" : "#e8e4d4";
      return (
        <g>
          <rect x={x - 6} y={y - 6} width="12" height="12" rx="2" fill={fill} stroke="#111" strokeWidth="1" opacity="0.9" />
          <text x={x} y={y + 3.2} fontSize="9" fontWeight="bold" textAnchor="middle" fill={m.owner === -1 ? "#222" : "#fff"}>
            {m.label}
          </text>
        </g>
      );
    }
    case "boat":
    case "enemyBoat":
      return <ellipse cx={x} cy={y} rx="2.6" ry="6" fill={m.kind === "boat" ? "#7dd6ff" : "#ff5a3a"} stroke="#111" strokeWidth="1" />;
    case "enemyTank":
      return <rect x={x - 5} y={y - 5} width="10" height="10" fill="#ff5a3a" stroke="#111" strokeWidth="1" transform={`rotate(45 ${x} ${y})`} />;
  }
}

/** Minimap (README §10): friendlies and team-spotted enemies, player heading up. */
export function Minimap() {
  const m = useGameStore((s) => s.minimap);
  if (!m) return null;
  if (m.offline)
    return (
      <div className="minimap offline">
        MINIMAP OFFLINE
        <br />
        radio operator out
      </div>
    );
  return (
    <div className="minimap">
      <svg viewBox="-90 -90 180 180">
        <circle r={R / 2} fill="none" stroke="rgba(220,210,180,0.18)" />
        <line x1="0" y1={-R} x2="0" y2={R} stroke="rgba(220,210,180,0.12)" />
        <line x1={-R} y1="0" x2={R} y2="0" stroke="rgba(220,210,180,0.12)" />
        {m.items.map((it, i) => (
          <Marker key={i} m={it} />
        ))}
        <text x="0" y={R - 4} fontSize="8" fill="rgba(220,210,180,0.6)" textAnchor="middle">
          {m.radiusM} m
        </text>
      </svg>
    </div>
  );
}
