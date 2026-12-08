import { useEffect, useState } from "react";
import { BALANCE } from "../../config/balance";
import { useGameStore } from "../../core/store";

/**
 * The general's latest order, shouted across the top of the screen (user request: "generals
 * should yell orders at the top"), and spoken aloud in a gruff voice where the browser can.
 */
export function GeneralShout() {
  const order = useGameStore((s) => s.generalOrder);
  const volume = useGameStore((s) => s.settings.volume);
  const [shown, setShown] = useState<number | null>(null);

  useEffect(() => {
    if (!order) return;
    setShown(order.id);
    const t = window.setTimeout(() => setShown((id) => (id === order.id ? null : id)), BALANCE.generals.showSec * 1000);
    const speech = typeof window !== "undefined" ? window.speechSynthesis : undefined;
    if (speech && volume > 0) {
      try {
        const u = new SpeechSynthesisUtterance(order.text);
        u.rate = 1.15;
        u.pitch = 0.65;
        u.volume = Math.min(1, volume);
        speech.cancel();
        speech.speak(u);
      } catch {
        // No voice available: the banner is enough.
      }
    }
    return () => window.clearTimeout(t);
  }, [order, volume]);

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
