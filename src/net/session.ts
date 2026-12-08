import type { TimeOfDay, WeatherId } from "../data/weather";
import Peer, { type DataConnection } from "peerjs";
import type { MapId } from "../data/maps";
import type { NationId } from "../data/nations";
import type { Difficulty } from "../core/store";
import { tallyVotes } from "../systems/mapVote";
import { ROOM_PREFIX, newRoomCode, type ClientMsg, type HostMsg, type LobbyPlayer, type LobbyState, type StartInfo } from "./protocol";

export type NetRole = "off" | "host" | "client";

export interface NetStatus {
  role: NetRole;
  code: string | null;
  /** My peer id. */
  you: string | null;
  lobby: LobbyState | null;
  phase: "idle" | "connecting" | "lobby" | "battle" | "error";
  error: string | null;
}

type Listener = (s: NetStatus) => void;

/**
 * The multiplayer session (peer-to-peer over WebRTC; the free PeerJS service only introduces the
 * browsers to each other by room code). The host keeps the lobby — who is on which side, map
 * votes — and starts the battle; in battle the host's Game and each client's ClientGame attach
 * their message handlers here.
 */
class NetSession {
  private peer: Peer | null = null;
  private conns = new Map<string, DataConnection>();
  private hostConn: DataConnection | null = null;
  private listeners = new Set<Listener>();
  status: NetStatus = { role: "off", code: null, you: null, lobby: null, phase: "idle", error: null };

  /** Host, in battle: a client's message. */
  onClientMsg?: (from: string, m: ClientMsg) => void;
  /** Host, in battle: a client left. */
  onClientLeft?: (id: string) => void;
  /** Client: a message from the host (lobby messages are handled here first). */
  onHostMsg?: (m: HostMsg) => void;
  /** Client: the host started the battle. */
  onStart?: (info: StartInfo) => void;

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    fn(this.status);
    return () => void this.listeners.delete(fn);
  }

  private set(patch: Partial<NetStatus>) {
    this.status = { ...this.status, ...patch };
    for (const fn of this.listeners) fn(this.status);
  }

  get active() {
    return this.status.role !== "off";
  }
  get isHost() {
    return this.status.role === "host";
  }
  get isClient() {
    return this.status.role === "client";
  }

  // ── Host ─────────────────────────────────────────────────────────────

  async host(me: { name: string; role: string; fireMode: "semi" | "auto" }, nations: [NationId, NationId], difficulty: Difficulty) {
    this.leave();
    this.set({ role: "host", phase: "connecting", error: null });
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = newRoomCode();
      try {
        const peer = await openPeer(ROOM_PREFIX + code);
        this.peer = peer;
        const host: LobbyPlayer = { id: peer.id, name: me.name, team: 0, vote: null, host: true, role: me.role, fireMode: me.fireMode };
        this.set({ code, you: peer.id, phase: "lobby", lobby: { players: [host], nations, difficulty } });
        peer.on("connection", (c) => this.accept(c));
        peer.on("disconnected", () => peer.reconnect());
        return code;
      } catch (e) {
        if (!String(e).includes("unavailable-id")) {
          this.set({ phase: "error", error: describe(e) });
          return null;
        }
      }
    }
    this.set({ phase: "error", error: "Couldn't get a room code — try again" });
    return null;
  }

  private accept(c: DataConnection) {
    c.on("open", () => {
      this.conns.set(c.peer, c);
    });
    c.on("data", (raw) => this.fromClient(c.peer, raw as ClientMsg));
    const gone = () => {
      if (!this.conns.has(c.peer)) return;
      this.conns.delete(c.peer);
      const lobby = this.status.lobby;
      if (lobby) this.setLobby({ ...lobby, players: lobby.players.filter((p) => p.id !== c.peer) });
      this.onClientLeft?.(c.peer);
    };
    c.on("close", gone);
    c.on("error", gone);
  }

  private fromClient(id: string, m: ClientMsg) {
    const lobby = this.status.lobby;
    if (!lobby) return;
    if (m.t === "hello") {
      if (this.status.phase === "battle") {
        this.sendTo(id, { t: "kicked", reason: "The battle has already started" });
        return;
      }
      if (lobby.players.some((p) => p.id === id)) return;
      // Join the smaller side.
      const n0 = lobby.players.filter((p) => p.team === 0).length;
      const n1 = lobby.players.length - n0;
      const p: LobbyPlayer = { id, name: m.name.slice(0, 20) || "Soldier", team: n1 < n0 ? 1 : 0, vote: null, host: false, role: m.role, fireMode: m.fireMode };
      this.setLobby({ ...lobby, players: [...lobby.players, p] });
    } else if (m.t === "team") this.patchPlayer(id, { team: m.team === 1 ? 1 : 0 });
    else if (m.t === "vote") this.patchPlayer(id, { vote: m.map });
    else this.onClientMsg?.(id, m);
  }

  private patchPlayer(id: string, patch: Partial<LobbyPlayer>) {
    const lobby = this.status.lobby;
    if (!lobby) return;
    this.setLobby({ ...lobby, players: lobby.players.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  }

  private setLobby(lobby: LobbyState) {
    this.set({ lobby });
    for (const id of this.conns.keys()) this.sendTo(id, { t: "lobby", lobby, you: id });
  }

  /** Host: change the battle settings shown in the lobby. */
  configure(nations: [NationId, NationId], difficulty: Difficulty) {
    const lobby = this.status.lobby;
    if (lobby && this.isHost) this.setLobby({ ...lobby, nations, difficulty });
  }

  /** Host: close the vote and start. Returns the map that won. */
  start(sky?: { weather: WeatherId; timeOfDay: TimeOfDay }): MapId | null {
    const lobby = this.status.lobby;
    if (!lobby || !this.isHost) return null;
    const votes = lobby.players.map((p) => p.vote).filter((v): v is MapId => !!v);
    const map = tallyVotes(votes);
    this.set({ phase: "battle" });
    for (const p of lobby.players) {
      if (p.host) continue;
      this.sendTo(p.id, { t: "start", info: { map, nations: lobby.nations, difficulty: lobby.difficulty, team: p.team, role: p.role, fireMode: p.fireMode, ...sky } });
    }
    return map;
  }

  /** Clients in this battle (not the host). */
  remotePlayers(): LobbyPlayer[] {
    return (this.status.lobby?.players ?? []).filter((p) => !p.host && this.conns.has(p.id));
  }

  sendTo(id: string, m: HostMsg) {
    const c = this.conns.get(id);
    if (c?.open) c.send(m);
  }

  broadcast(m: HostMsg) {
    for (const c of this.conns.values()) if (c.open) c.send(m);
  }

  // ── Client ───────────────────────────────────────────────────────────

  async join(code: string, me: { name: string; role: string; fireMode: "semi" | "auto" }) {
    this.leave();
    const clean = code.trim().toUpperCase();
    this.set({ role: "client", code: clean, phase: "connecting", error: null });
    try {
      const peer = await openPeer();
      this.peer = peer;
      const c = peer.connect(ROOM_PREFIX + clean, { reliable: true, serialization: "json" });
      this.hostConn = c;
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error("No game with that code answered")), 12000);
        c.on("open", () => {
          clearTimeout(t);
          resolve();
        });
        c.on("error", (e) => {
          clearTimeout(t);
          reject(e);
        });
        peer.on("error", (e) => {
          clearTimeout(t);
          reject(e);
        });
      });
      this.set({ you: peer.id });
      c.on("data", (raw) => this.fromHost(raw as HostMsg));
      c.on("close", () => this.set({ phase: "error", error: "The host left the game" }));
      this.send({ t: "hello", ...me });
    } catch (e) {
      this.set({ phase: "error", error: describe(e) });
      this.peer?.destroy();
      this.peer = null;
    }
  }

  private fromHost(m: HostMsg) {
    if (m.t === "lobby") this.set({ lobby: m.lobby, you: m.you, phase: this.status.phase === "battle" ? "battle" : "lobby" });
    else if (m.t === "start") {
      this.set({ phase: "battle" });
      this.onStart?.(m.info);
    } else if (m.t === "kicked") this.set({ phase: "error", error: m.reason });
    else this.onHostMsg?.(m);
  }

  send(m: ClientMsg) {
    if (this.hostConn?.open) this.hostConn.send(m);
  }

  setTeam(team: 0 | 1) {
    if (this.isHost) return;
    this.send({ t: "team", team });
  }

  vote(map: MapId) {
    if (this.isHost) this.patchPlayer(this.status.you!, { vote: map });
    else this.send({ t: "vote", map });
  }

  /** Battle over: back to the lobby (the connections stay). */
  backToLobby() {
    if (this.status.role === "off") return;
    this.onClientMsg = this.onClientLeft = this.onHostMsg = undefined;
    this.set({ phase: this.status.lobby ? "lobby" : "idle" });
    const lobby = this.status.lobby;
    if (this.isHost && lobby) this.setLobby({ ...lobby, players: lobby.players.map((p) => ({ ...p, vote: null })) });
  }

  leave() {
    this.hostConn?.close();
    this.hostConn = null;
    for (const c of this.conns.values()) c.close();
    this.conns.clear();
    this.peer?.destroy();
    this.peer = null;
    this.onClientMsg = this.onClientLeft = this.onHostMsg = undefined;
    this.set({ role: "off", code: null, you: null, lobby: null, phase: "idle", error: null });
  }
}

function openPeer(id?: string): Promise<Peer> {
  return new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 });
    const t = setTimeout(() => {
      peer.destroy();
      reject(new Error("The matchmaking service didn't answer (offline?)"));
    }, 12000);
    peer.on("open", () => {
      clearTimeout(t);
      resolve(peer);
    });
    peer.on("error", (e) => {
      clearTimeout(t);
      peer.destroy();
      reject(new Error(`${(e as { type?: string }).type ?? "error"}: ${e.message}`));
    });
  });
}

function describe(e: unknown): string {
  const s = e instanceof Error ? e.message : String(e);
  if (s.includes("peer-unavailable")) return "No game with that code";
  if (s.includes("network") || s.includes("server-error")) return "Couldn't reach the matchmaking service";
  return s;
}

export const net = new NetSession();
