import { useEffect, useState } from "react";
import { BALANCE } from "../../config/balance";
import { useGameStore } from "../../core/store";
import { speak } from "../../audio/voice";
import { NATIONS } from "../../data/nations";

/** Intercepted enemy radio traffic, in their language with a translation, below the general's banner. */
export function EnemyChatter() {
  const c = useGameStore((s) => s.chatter);
  const volume = useGameStore((s) => s.settings.volume);
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (!c) return;
    setShown(c.id);
    const t = window.setTimeout(() => setShown((id) => (id === c.id ? null : id)), BALANCE.chatter.showSec * 1000);
    speak(c.said, c.nation, volume, { quieter: true });
    return () => window.clearTimeout(t);
  }, [c, volume]);
  if (!c || shown !== c.id) return null;
  return (
    <div className="enemy-chatter" key={c.id}>
      <span className="who">📡 Intercepted · {NATIONS[c.nation].adjective}</span> “{c.said}”{c.means && <em> — {c.means}</em>}
    </div>
  );
}

/**
 * The general's latest order, shouted across the top of the screen (user request: "generals
 * should yell orders at the top"), and spoken aloud in a gruff voice where the browser can.
 */
export function GeneralShout() {
  const order = useGameStore((s) => s.generalOrder);
  const volume = useGameStore((s) => s.settings.volume);
  const nation = useGameStore((s) => s.selection.nation);
  const [shown, setShown] = useState<number | null>(null);

  useEffect(() => {
    if (!order) return;
    setShown(order.id);
    const t = window.setTimeout(() => setShown((id) => (id === order.id ? null : id)), BALANCE.generals.showSec * 1000);
    speak(order.text, nation, volume, { interrupt: true });
    return () => window.clearTimeout(t);
  }, [order, volume, nation]);

  if (!order || shown !== order.id) return null;
  return (
    <div className="general-shout" key={order.id}>
      <div className="who">
        📻 {order.rank} {order.name} · HQ
      </div>
      <div className="what">“{order.text.toUpperCase()}”</div>
    </div>
  );
}
