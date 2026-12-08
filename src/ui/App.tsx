import { MAPS } from "../data/maps";
import { MapSelect } from "./menus/MapSelect";
import { useCallback, useEffect, useRef, useState } from "react";
import { audio } from "../audio/audio";
import { AfterActionReport } from "./menus/AfterActionReport";
import { useGameStore } from "../core/store";
import type { Game } from "../core/Game";
import type { ClientGame } from "../core/ClientGame";
import { NATION_IDS } from "../data/nations";
import { net } from "../net/session";
import type { StartInfo } from "../net/protocol";
import { Lobby } from "./menus/Lobby";
import { MainMenu } from "./menus/MainMenu";
import { Hud } from "./hud/Hud";
import { Hangar } from "./menus/Hangar";

/** Pause-screen controls, grouped by what you're doing (one tab shows at a time). */
const CONTROL_GROUPS: { id: string; name: string; keys: [string, string][] }[] = [
  {
    id: "foot",
    name: "On foot",
    keys: [
      ["WASD · Shift", "Move · sprint"],
      ["Space", "Jump"],
      ["C · double-tap C", "Crouch · prone (or Z)"],
      ["RMB · LMB", "Aim · fire"],
      ["R · wheel", "Reload · weapon (zoom when scoped, also + −)"],
      ["H · B", "Medkit · binoculars"],
      ["V · L (or tap Shift)", "1st/3rd person · shift lock"],
      ["E · Y", "Enter vehicle · call rescue heli"],
    ],
  },
  {
    id: "squad",
    name: "Squad",
    keys: [
      ["Hold Q", "Order wheel"],
      ["F1–F5", "Cover · hold · fire · follow · rush"],
      ["1–6 · hold Tab", "Switch soldier"],
      ["Scope / B on enemy", "Mark target (sniper)"],
    ],
  },
  {
    id: "tank",
    name: "Tank",
    keys: [
      ["W/S A/D · mouse", "Drive · turret"],
      ["LMB · Space", "Main gun · coax"],
      ["RMB", "Pintle MG (hatch open)"],
      ["R · G", "Rockets · smoke"],
      ["Shift · wheel / + −", "Gunner sight · zoom"],
      ["V", "Outside view"],
      ["X · 1/2/3", "Hatch · AP/HE/APCR"],
      ["Hold F · hold B", "Repair · bail out"],
      ["I", "Walk around inside (I again: back to your seat)"],
    ],
  },
  {
    id: "heli",
    name: "Heli",
    keys: [
      ["W/S · A/D", "Forward/back · sideways"],
      ["Space · C", "Climb · descend"],
      ["Mouse", "Look (the pilot turns to it)"],
      ["1 · 2 · 3", "Pilot · co-pilot · door gunner"],
      ["LMB", "Nose gun / door gun"],
      ["G · E", "Drop troops · get out (landed)"],
      ["I", "Walk around inside (I again: back to your seat)"],
      ["R (landed)", "Load riflemen at camp · pick up soldiers"],
    ],
  },
  {
    id: "boat",
    name: "Boat",
    keys: [
      ["W / S", "Ahead · astern (let go to stop)"],
      ["A / D · mouse", "Steer left / right · look around"],
      ["Hold Shift", "Gun sight: the guns follow the mouse (they stay laid when you let go)"],
      ["LMB · R", "Fire the guns · torpedo ahead"],
      ["G", "Depth charge · landing craft: ramp down"],
      ["C · Space", "Dive · surface (submarine)"],
      ["Hold B · E", "Periscope / binoculars · get on or off"],
      ["I", "Walk around inside (I again: back to your seat)"],
    ],
  },
  {
    id: "plane",
    name: "Plane",
    keys: [
      ["W/S · mouse · A/D", "Throttle · aim · rudder"],
      ["LMB · RMB", "Guns · rockets"],
      ["Space · X", "Bomb · smoke marker"],
      ["G · F", "Gear · flaps"],
      ["Hold C · hold B", "Free-look · bail out"],
      ["H on the pad", "Hangar refit"],
      ["I", "Walk around inside (I again: back to your seat)"],
    ],
  },
];

function Controls() {
  const mode = useGameStore((s) => s.hud.mode);
  const inHeli = useGameStore((s) => !!s.hud.heli);
  const inBoat = useGameStore((s) => !!s.hud.boat);
  const [tab, setTab] = useState(inBoat ? "boat" : inHeli ? "heli" : mode === "tank" ? "tank" : mode === "plane" ? "plane" : "foot");
  const g = CONTROL_GROUPS.find((x) => x.id === tab) ?? CONTROL_GROUPS[0];
  return (
    <div className="controls">
      <div className="controls-tabs">
        {CONTROL_GROUPS.map((x) => (
          <button key={x.id} className={x.id === tab ? "on" : ""} onClick={() => setTab(x.id)}>
            {x.name}
          </button>
        ))}
      </div>
      <div className="controls-grid">
        {g.keys.map(([k, v]) => (
          <div key={k} className="control">
            <kbd>{k}</kbd>
            <span>{v}</span>
          </div>
        ))}
      </div>
      <small className="controls-foot">Esc pauses</small>
    </div>
  );
}

export function App() {
  const screen = useGameStore((s) => s.screen);
  const paused = useGameStore((s) => s.paused);
  const hangarOpen = useGameStore((s) => s.hangarOpen);
  const onPad = useGameStore((s) => s.hud.mode === "plane" && !!s.planeHud?.onPad);
  const gameRef = useRef<Game | ClientGame | null>(null);
  const [error, setError] = useState<string | null>(null);

  const deploy = useCallback(async () => {
    // Inside the click: browsers only let audio start from a user gesture.
    audio.unlock();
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

  // Multiplayer client: the host started the battle.
  useEffect(() => {
    net.onStart = async (info: StartInfo) => {
      const st = useGameStore.getState();
      st.updateSelection({ map: info.map });
      st.setScreen("loading");
      try {
        const { ClientGame } = await import("../core/ClientGame");
        const game = new ClientGame(document.getElementById("game-canvas")!, info);
        gameRef.current = game;
        await game.start();
      } catch (e) {
        console.error(e);
        setError(String(e));
        net.leave();
        st.setScreen("menu");
      }
    };
    return () => {
      net.onStart = undefined;
    };
  }, []);

  const hostGame = useCallback((name: string) => {
    audio.unlock();
    const sel = useGameStore.getState().selection;
    const enemy = sel.enemy !== "auto" && sel.enemy !== sel.nation ? sel.enemy : (NATION_IDS.find((n) => n !== sel.nation) ?? "germany");
    const lead = sel.squad[0];
    useGameStore.getState().setScreen("lobby");
    void net.host({ name, role: lead.role, fireMode: lead.fireMode }, [sel.nation, enemy], sel.difficulty);
  }, []);
  const joinGame = useCallback((name: string, code: string) => {
    audio.unlock();
    const lead = useGameStore.getState().selection.squad[0];
    useGameStore.getState().setScreen("lobby");
    void net.join(code, { name, role: lead.role, fireMode: lead.fireMode });
  }, []);
  const startHosted = useCallback(() => {
    audio.unlock();
    const sel = useGameStore.getState().selection;
    const map = net.start({ weather: sel.weather ?? "clear", timeOfDay: sel.timeOfDay ?? "day" });
    if (!map) return;
    const lobby = net.status.lobby!;
    useGameStore.getState().updateSelection({ map, enemy: lobby.nations[1] });
    void deploy();
  }, [deploy]);
  const leaveLobby = useCallback(() => {
    net.leave();
    useGameStore.getState().setScreen("menu");
  }, []);

  const result = useGameStore((s) => s.battleResult);
  const photoMode = useGameStore((s) => s.photoMode);
  const report = useGameStore((s) => s.report);
  useEffect(() => {
    if (result && document.pointerLockElement) document.exitPointerLock();
  }, [result]);

  const quit = useCallback(() => {
    // The After-Action Report first, then back to the menu.
    const report = gameRef.current?.afterAction() ?? null;
    // A host leaving mid-battle ends it for everyone.
    if (net.isHost && !useGameStore.getState().battleResult) net.broadcast({ t: "end", winner: -1, reason: "The host left the battle" });
    gameRef.current?.dispose();
    gameRef.current = null;
    net.backToLobby();
    const st = useGameStore.getState();
    st.setReport(report);
    st.setScreen(report ? "report" : net.active ? "lobby" : "menu");
  }, []);

  if (screen === "lobby") return <Lobby onStart={startHosted} onLeave={leaveLobby} />;
  if (screen === "maps") return <MapSelect onDeploy={deploy} onBack={() => useGameStore.getState().setScreen("menu")} />;
  if (screen === "menu")
    return (
      <>
        <MainMenu
          onHost={hostGame}
          onJoin={joinGame}
          onDeploy={() => {
            // Inside the click: browsers only let audio start from a user gesture.
            audio.unlock();
            // The campaign picks its own battlefield: straight in.
            if (useGameStore.getState().selection.mode === "campaign") void deploy();
            else useGameStore.getState().setScreen("maps");
          }}
        />
        {error && <div className="error">Failed to start: {error}</div>}
      </>
    );
  if (screen === "report" && report)
    return <AfterActionReport report={report} onClose={() => useGameStore.getState().setScreen(net.active ? "lobby" : "menu")} />;
  if (screen === "loading") return <div className="loading">Loading {MAPS.find((m) => m.id === useGameStore.getState().selection.map)?.name}…</div>;

  if (result)
    return (
      <>
        <Hud />
        <div className="pause battle-result">
          <div className="pause-box">
            <h2 className={result.won ? "won" : "lost"}>{result.won ? "VICTORY" : "DEFEAT"}</h2>
            <p>{result.reason}</p>
            <button className="deploy" onClick={quit}>
              Return to menu
            </button>
          </div>
        </div>
      </>
    );

  return (
    <>
      {photoMode ? (
        <div className="photo-hint">PHOTO MODE · WASD fly · Shift faster · Space / C up, down · mouse look · wheel zoom · Q / E roll · Enter save · O exit</div>
      ) : (
        <Hud />
      )}
      {paused && hangarOpen && (
        <div className="pause hangar-overlay">
          <div className="pause-box wide" onClick={(e) => e.stopPropagation()}>
            <h2>Hangar — refit on the pad</h2>
            <Hangar compact />
            <div className="row">
              <button
                className="deploy"
                onClick={() => {
                  (gameRef.current as Game | null)?.applyHangarRefit?.();
                  useGameStore.getState().setHangarOpen(false);
                  gameRef.current?.requestPointerLock();
                }}
              >
                Apply &amp; fly
              </button>
              <button
                className="secondary"
                onClick={() => {
                  useGameStore.getState().setHangarOpen(false);
                  gameRef.current?.requestPointerLock();
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      {paused && !hangarOpen && (
        <div className="pause" onClick={() => gameRef.current?.requestPointerLock()}>
          <div className="pause-box" onClick={(e) => e.stopPropagation()}>
            <h2>{MAPS.find((m) => m.id === useGameStore.getState().selection.map)?.name}</h2>
            <button className="deploy" onClick={() => gameRef.current?.requestPointerLock()}>
              Click to play
            </button>
            {onPad && (
              <button className="secondary" onClick={() => useGameStore.getState().setHangarOpen(true)}>
                Hangar — change plane or loadout
              </button>
            )}
            <Controls />
            <button className="secondary" onClick={quit}>
              Quit to menu
            </button>
          </div>
        </div>
      )}
    </>
  );
}
