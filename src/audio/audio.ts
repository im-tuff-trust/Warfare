import * as THREE from "three";
import { BALANCE } from "../config/balance";

/**
 * Battle audio (README §11), synthesised with WebAudio: no sample files, so nothing to license.
 * Shots, cannon, explosions, flak and ricochets are one-shots built from filtered noise and swept
 * oscillators; engines are looping voices whose pitch follows the vehicle. Everything is
 * positional, delayed by the speed of sound and muffled with distance.
 *
 * DESIGN-NOTE: a module singleton, so combat and vehicles can make noise without plumbing an
 * audio object through every constructor. Without WebAudio (tests, old browsers) it does nothing.
 */
export type SoundKind =
  | "rifle"
  | "pistol"
  | "smg"
  | "lmg"
  | "at"
  | "airMg"
  | "airCannon"
  | "cannon"
  | "flakGun"
  | "flak"
  | "explosion"
  | "rocket"
  | "ricochet"
  | "penetration"
  | "whistle";

export type EngineKind = "tank" | "plane" | "heli";

interface Recipe {
  /** Noise colour: filter type and cutoff (Hz) at full size. */
  filter: BiquadFilterType;
  fc: number;
  q: number;
  decay: number;
  gain: number;
  /** A low "body" sweep under the noise: start → end Hz. */
  thump?: [number, number, number];
  /** A ringing tone (ricochet whine): start → end Hz. */
  ping?: [number, number];
  /** Panner reference distance (metres): bigger is audible further. */
  ref: number;
  /** Beyond this, don't bother. */
  maxM: number;
}

const RECIPES: Record<SoundKind, Recipe> = {
  rifle: { filter: "bandpass", fc: 1400, q: 0.7, decay: 0.16, gain: 0.9, thump: [160, 60, 0.6], ref: 18, maxM: 1500 },
  pistol: { filter: "bandpass", fc: 1800, q: 0.9, decay: 0.09, gain: 0.55, thump: [220, 90, 0.35], ref: 10, maxM: 600 },
  smg: { filter: "bandpass", fc: 1600, q: 0.8, decay: 0.08, gain: 0.55, thump: [180, 80, 0.4], ref: 12, maxM: 900 },
  lmg: { filter: "bandpass", fc: 1200, q: 0.7, decay: 0.11, gain: 0.75, thump: [150, 60, 0.5], ref: 18, maxM: 1500 },
  at: { filter: "lowpass", fc: 1800, q: 0.5, decay: 0.45, gain: 1, thump: [110, 40, 0.8], ref: 22, maxM: 1500 },
  airMg: { filter: "bandpass", fc: 1000, q: 0.6, decay: 0.07, gain: 0.6, thump: [130, 60, 0.4], ref: 25, maxM: 2000 },
  airCannon: { filter: "lowpass", fc: 1300, q: 0.6, decay: 0.12, gain: 0.85, thump: [110, 45, 0.7], ref: 30, maxM: 2500 },
  cannon: { filter: "lowpass", fc: 700, q: 0.5, decay: 0.9, gain: 1.2, thump: [90, 28, 1.2], ref: 40, maxM: 4000 },
  flakGun: { filter: "lowpass", fc: 1100, q: 0.6, decay: 0.22, gain: 0.8, thump: [120, 45, 0.7], ref: 30, maxM: 2500 },
  flak: { filter: "lowpass", fc: 900, q: 0.5, decay: 0.55, gain: 0.9, thump: [80, 35, 0.8], ref: 45, maxM: 4000 },
  explosion: { filter: "lowpass", fc: 600, q: 0.4, decay: 1.4, gain: 1.4, thump: [70, 22, 1.4], ref: 45, maxM: 5000 },
  rocket: { filter: "highpass", fc: 900, q: 0.4, decay: 0.7, gain: 0.6, ref: 20, maxM: 1200 },
  ricochet: { filter: "highpass", fc: 2500, q: 0.6, decay: 0.05, gain: 0.35, ping: [3200, 1400], ref: 8, maxM: 300 },
  whistle: { filter: "highpass", fc: 3200, q: 0.3, decay: 0.3, gain: 0.35, ping: [1500, 650], ref: 30, maxM: 900 },
  penetration: { filter: "bandpass", fc: 900, q: 1.2, decay: 0.25, gain: 0.8, thump: [200, 70, 0.6], ref: 15, maxM: 800 },
};

interface EngineVoice {
  kind: EngineKind;
  oscA: OscillatorNode;
  oscB: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  panner: PannerNode;
  lfo: OscillatorNode;
  lfoGain: GainNode;
  seen: boolean;
  /** Doppler: the distance to the listener at the last report, and when (audio clock). */
  lastDist: number;
  lastT: number;
  /** Smoothed range rate (m/s, + opening). */
  rate: number;
}

/**
 * Doppler pitch factor for a source whose distance to the listener changes at `rangeRate` m/s
 * (negative = closing): c / (c + rate), scaled by `strength` and clamped to [1/max, max].
 */
export function dopplerFactor(rangeRate: number, strength = 1, max = 1.5, c = 343): number {
  const f = c / Math.max(c * 0.2, c + rangeRate * strength);
  return Math.min(max, Math.max(1 / max, f));
}

const SPEED_OF_SOUND = 343;
const MAX_VOICES = 48;

class BattleAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private listener = new THREE.Vector3();
  private live = 0;
  private engines = new Map<number, EngineVoice>();
  private volume = 0.8;

  /** Create / resume the context (call from a user gesture: browsers block audio until one). */
  unlock() {
    const Ctx = typeof window !== "undefined" ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) : undefined;
    if (!Ctx) return;
    if (!this.ctx) {
      const ctx = new Ctx();
      this.ctx = ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 6;
      comp.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(comp);
      // Two seconds of white noise, shared by every one-shot.
      const len = ctx.sampleRate * 2;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  /** The camera is the listener. */
  setListener(cam: THREE.Camera) {
    const ctx = this.ctx;
    if (!ctx) return;
    cam.getWorldPosition(this.listener);
    const f = cam.getWorldDirection(new THREE.Vector3());
    const u = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion()));
    const l = ctx.listener;
    const p = this.listener;
    if (l.positionX) {
      const t = ctx.currentTime;
      l.positionX.setValueAtTime(p.x, t);
      l.positionY.setValueAtTime(p.y, t);
      l.positionZ.setValueAtTime(p.z, t);
      l.forwardX.setValueAtTime(f.x, t);
      l.forwardY.setValueAtTime(f.y, t);
      l.forwardZ.setValueAtTime(f.z, t);
      l.upX.setValueAtTime(u.x, t);
      l.upY.setValueAtTime(u.y, t);
      l.upZ.setValueAtTime(u.z, t);
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
    }
  }

  private panner(pos: THREE.Vector3, ref: number): PannerNode {
    const pn = this.ctx!.createPanner();
    pn.panningModel = "equalpower";
    pn.distanceModel = "inverse";
    pn.refDistance = ref;
    pn.rolloffFactor = 1;
    pn.maxDistance = 20000;
    if (pn.positionX) {
      pn.positionX.value = pos.x;
      pn.positionY.value = pos.y;
      pn.positionZ.value = pos.z;
    } else pn.setPosition(pos.x, pos.y, pos.z);
    return pn;
  }

  /** A one-shot at a place. `size` scales it (calibre, blast radius). */
  play(kind: SoundKind, pos: THREE.Vector3, size = 1) {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise || ctx.state !== "running") return;
    const R = RECIPES[kind];
    const dist = pos.distanceTo(this.listener);
    if (dist > R.maxM * Math.max(1, size)) return;
    // Too much going on: let the small stuff go.
    if (this.live >= MAX_VOICES && R.gain < 0.9) return;
    const A = BALANCE.audio;
    const t0 = ctx.currentTime + Math.min(A.maxDelaySec, dist / SPEED_OF_SOUND);
    const k = Math.max(0.4, Math.min(2.5, size));
    const decay = R.decay * (0.7 + 0.3 * k);

    // Distance muffles the top end.
    const air = ctx.createBiquadFilter();
    air.type = "lowpass";
    air.frequency.value = Math.max(A.farCutoffHz, 18000 * Math.exp(-dist / A.muffleM));
    const out = ctx.createGain();
    out.gain.value = R.gain * (0.75 + 0.25 * k);
    const pn = this.panner(pos, R.ref * k);
    out.connect(air).connect(pn).connect(this.master);

    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = R.filter;
    f.frequency.value = R.fc / Math.sqrt(k);
    f.Q.value = R.q;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(1, t0 + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
    src.connect(f).connect(env).connect(out);
    src.start(t0, Math.random() * 1.5, decay + 0.05);
    let end = t0 + decay + 0.05;

    if (R.thump) {
      const [a, b, g] = R.thump;
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(a / Math.sqrt(k), t0);
      o.frequency.exponentialRampToValueAtTime(b / Math.sqrt(k), t0 + decay * 0.6);
      const e = ctx.createGain();
      e.gain.setValueAtTime(0.0001, t0);
      e.gain.exponentialRampToValueAtTime(g, t0 + 0.005);
      e.gain.exponentialRampToValueAtTime(0.0001, t0 + decay * 0.8);
      o.connect(e).connect(out);
      o.start(t0);
      o.stop(t0 + decay);
    }
    if (R.ping) {
      const o = ctx.createOscillator();
      o.type = "triangle";
      const s = 0.85 + Math.random() * 0.3;
      o.frequency.setValueAtTime(R.ping[0] * s, t0);
      o.frequency.exponentialRampToValueAtTime(R.ping[1] * s, t0 + 0.35);
      const e = ctx.createGain();
      e.gain.setValueAtTime(0.0001, t0);
      e.gain.exponentialRampToValueAtTime(0.25, t0 + 0.004);
      e.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
      o.connect(e).connect(out);
      o.start(t0);
      o.stop(t0 + 0.42);
      end = Math.max(end, t0 + 0.42);
    }
    this.live++;
    src.onended = () => {
      this.live--;
      out.disconnect();
    };
    void end;
  }

  /**
   * An engine that runs while it's reported every frame: `level` 0..1 (speed or throttle).
   * Call endFrame() after reporting them all; any not reported fall silent.
   */
  engine(id: number, kind: EngineKind, pos: THREE.Vector3, level: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master || ctx.state !== "running") return;
    const A = BALANCE.audio;
    const range = kind === "tank" ? A.tankEngineM : kind === "plane" ? A.planeEngineM : A.heliEngineM;
    let v = this.engines.get(id);
    if (pos.distanceTo(this.listener) > range) {
      if (v) v.seen = false;
      return;
    }
    if (!v) {
      if (this.engines.size >= A.maxEngines) return;
      v = this.makeEngine(kind, pos);
      this.engines.set(id, v);
    }
    v.seen = true;
    const t = ctx.currentTime;
    const L = Math.max(0, Math.min(1, level));
    // Doppler (M12): pitch up as it closes, down as it opens; the rate covers our own motion too.
    const dist = pos.distanceTo(this.listener);
    const dtA = t - v.lastT;
    if (dtA > 0.01) {
      const raw = dtA < 0.5 ? (dist - v.lastDist) / dtA : 0;
      v.rate += (raw - v.rate) * Math.min(1, dtA * 8);
      v.lastDist = dist;
      v.lastT = t;
      const cents = 1200 * Math.log2(dopplerFactor(v.rate, A.dopplerStrength, A.dopplerMax));
      for (const o of [v.oscA, v.oscB]) o.detune.setTargetAtTime(cents, t, 0.05);
      v.filter.detune.setTargetAtTime(cents, t, 0.05);
    }
    if (v.panner.positionX) {
      v.panner.positionX.setTargetAtTime(pos.x, t, 0.03);
      v.panner.positionY.setTargetAtTime(pos.y, t, 0.03);
      v.panner.positionZ.setTargetAtTime(pos.z, t, 0.03);
    } else v.panner.setPosition(pos.x, pos.y, pos.z);
    if (kind === "tank") {
      v.oscA.frequency.setTargetAtTime(32 + 38 * L, t, 0.2);
      v.oscB.frequency.setTargetAtTime(48 + 55 * L, t, 0.2);
      v.filter.frequency.setTargetAtTime(220 + 500 * L, t, 0.2);
      v.gain.gain.setTargetAtTime(0.35 + 0.35 * L, t, 0.2);
    } else if (kind === "plane") {
      v.oscA.frequency.setTargetAtTime(70 + 80 * L, t, 0.3);
      v.oscB.frequency.setTargetAtTime(71.5 + 82 * L, t, 0.3);
      v.lfo.frequency.setTargetAtTime(18 + 22 * L, t, 0.3);
      v.filter.frequency.setTargetAtTime(500 + 900 * L, t, 0.3);
      v.gain.gain.setTargetAtTime(0.15 + 0.5 * L, t, 0.3);
    } else {
      v.lfo.frequency.setTargetAtTime(4.5 + 2 * L, t, 0.3);
      v.oscA.frequency.setTargetAtTime(55 + 25 * L, t, 0.3);
      v.oscB.frequency.setTargetAtTime(880 + 200 * L, t, 0.3);
      v.gain.gain.setTargetAtTime(0.3 + 0.4 * L, t, 0.3);
    }
  }

  private makeEngine(kind: EngineKind, pos: THREE.Vector3): EngineVoice {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = kind === "heli" ? 400 : 400;
    filter.Q.value = 1.2;
    const panner = this.panner(pos, kind === "tank" ? 10 : kind === "plane" ? 40 : 30);
    filter.connect(gain).connect(panner).connect(this.master!);
    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    oscA.type = "sawtooth";
    oscB.type = kind === "heli" ? "sine" : "square";
    const bGain = ctx.createGain();
    bGain.gain.value = kind === "heli" ? 0.04 : 0.35;
    oscA.connect(filter);
    oscB.connect(bGain).connect(filter);
    // Amplitude wobble: prop beat (plane), rotor thump (heli), idle lope (tank).
    const lfo = ctx.createOscillator();
    lfo.frequency.value = kind === "tank" ? 9 : kind === "plane" ? 25 : 5;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = kind === "heli" ? 0.6 : 0.2;
    const trem = ctx.createGain();
    trem.gain.value = 0.7;
    lfo.connect(lfoGain).connect(trem.gain);
    filter.disconnect();
    filter.connect(trem).connect(gain);
    oscA.start();
    oscB.start();
    lfo.start();
    return { kind, oscA, oscB, filter, gain, panner, lfo, lfoGain, seen: true, lastDist: pos.distanceTo(this.listener), lastT: ctx.currentTime, rate: 0 };
  }

  /** Stop engines that weren't reported this frame. */
  endFrame() {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const [id, v] of this.engines) {
      if (v.seen) {
        v.seen = false;
        continue;
      }
      this.killEngine(v);
      this.engines.delete(id);
    }
  }

  private killEngine(v: EngineVoice) {
    const t = this.ctx!.currentTime;
    v.gain.gain.setTargetAtTime(0, t, 0.1);
    for (const o of [v.oscA, v.oscB, v.lfo]) o.stop(t + 0.5);
    setTimeout(() => v.panner.disconnect(), 700);
  }

  /** Silence everything (leaving the battle, pausing). */
  stopAll() {
    if (!this.ctx) return;
    for (const v of this.engines.values()) this.killEngine(v);
    this.engines.clear();
  }

  suspend() {
    if (this.ctx?.state === "running") void this.ctx.suspend();
  }
}

export const audio = new BattleAudio();

/** Which shot sound a gun makes. */
export function shotSound(w: { class: string; caliberMm?: number; id: string }): SoundKind {
  if (w.id.startsWith("air_") || w.caliberMm) return (w.caliberMm ?? 0) >= 20 ? "airCannon" : "airMg";
  switch (w.class) {
    case "pistol":
      return "pistol";
    case "smg":
    case "carbine":
      return "smg";
    case "lmg":
    case "assault_rifle":
      return "lmg";
    case "anti_tank":
      return "at";
    default:
      return "rifle";
  }
}
