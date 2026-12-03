import { useCallback, useRef, useState } from "react";
import { useGameStore } from "../core/store";
import type { Game } from "../core/Game";
import { MainMenu } from "./menus/MainMenu";
import { Hud } from "./hud/Hud";

const CONTROLS: [string, string][] = [
  ["WASD / Shift", "Move / sprint"],
  ["Space", "Jump"],
  ["C / Z", "Crouch / prone"],
  ["RMB / LMB", "Aim / fire"],
  ["R", "Reload"],
  ["Mouse wheel", "Switch weapon"],
  ["H", "Medkit"],
  ["B", "Binoculars (Recon)"],
  ["V", "1st / 3rd person"],
  ["Hold Q", "Order wheel (aim at a soldier to order only them)"],
  ["F1–F5", "Take Cover · Hold · Fire · Follow · Rush"],
  ["1–6 / hold Tab", "Switch soldier"],
  ["E", "Enter tank"],
  ["Tank: W/S A/D · mouse", "Drive · aim turret"],
  ["Tank: LMB", "Main gun"],
  ["Tank: Space (or RMB)", "Coax MG (+ hull MG within ±25° of the hull front)"],
  ["Tank: RMB with pintle MG", "Pintle MG where you look (hatch open)"],
  ["Tank: R · G", "Rockets · smoke (Garage modules)"],
  ["Tank: V", "Outside view while buttoned up"],
  ["Tank: Shift (hold) · wheel", "Gunner sight · zoom"],
  ["Tank: X · 1/2/3 · hold B", "Hatch · AP/HE/APCR · bail out"],
  ["Tank: hold F", "Repair (spare parts) · extinguish fire"],
  ["Esc", "Pause"],
];

export function App() {
  const screen = useGameStore((s) => s.screen);
  const paused = useGameStore((s) => s.paused);
  const gameRef = useRef<Game | null>(null);
  const [error, setError] = useState<string | null>(null);

  const deploy = useCallback(async () => {
    const st = useGameStore.getState();
    st.setScreen("loading");
    try {
      // Code-split: the 3D engine only loads when the player deploys.
      const { Game } = await import("../core/Game");
      const game = new Game(document.getElementById("game-canvas")!);
      gameRef.current = game;
      await game.start();
    } catch (e) {
      console.error(e);
      setError(String(e));
      st.setScreen("menu");
    }
  }, []);

  const quit = useCallback(() => {
    gameRef.current?.dispose();
    gameRef.current = null;
    useGameStore.getState().setScreen("menu");
  }, []);

  if (screen === "menu")
    return (
      <>
        <MainMenu onDeploy={deploy} />
        {error && <div className="error">Failed to start: {error}</div>}
      </>
    );
  if (screen === "loading") return <div className="loading">Loading proving ground…</div>;

  return (
    <>
      <Hud />
      {paused && (
        <div className="pause" onClick={() => gameRef.current?.requestPointerLock()}>
          <div className="pause-box" onClick={(e) => e.stopPropagation()}>
            <h2>Proving Ground</h2>
            <button className="deploy" onClick={() => gameRef.current?.requestPointerLock()}>
              Click to play
            </button>
            <table>
              <tbody>
                {CONTROLS.map(([k, v]) => (
                  <tr key={k}>
                    <td>{k}</td>
                    <td>{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="secondary" onClick={quit}>
              Quit to menu
            </button>
          </div>
        </div>
      )}
    </>
  );
}
