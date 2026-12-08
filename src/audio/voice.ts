import { RADIO_VOICES } from "../data/radioVoices";
import type { NationId } from "../data/nations";

/**
 * Spoken radio traffic through the browser's speech synthesis, in a voice of the speaker's
 * nation where the browser has one (else its default voice, which still reads the words).
 * The general's orders cut off anything else being said; chatter waits its turn.
 */
let voices: SpeechSynthesisVoice[] = [];
function loadVoices() {
  try {
    voices = window.speechSynthesis?.getVoices() ?? [];
  } catch {
    voices = [];
  }
}
if (typeof window !== "undefined" && window.speechSynthesis) {
  loadVoices();
  window.speechSynthesis.addEventListener?.("voiceschanged", loadVoices);
}

/** The best voice for a language: exact match, then same language, else none. */
export function voiceFor(lang: string, list: readonly { lang: string }[] = voices): number {
  const exact = list.findIndex((v) => v.lang.toLowerCase().replace("_", "-") === lang.toLowerCase());
  if (exact >= 0) return exact;
  const prefix = lang.slice(0, 2).toLowerCase();
  return list.findIndex((v) => v.lang.toLowerCase().startsWith(prefix));
}

export function speak(text: string, nation: NationId, volume: number, opts: { interrupt?: boolean; quieter?: boolean } = {}) {
  const speech = typeof window !== "undefined" ? window.speechSynthesis : undefined;
  if (!speech || volume <= 0) return;
  try {
    const V = RADIO_VOICES[nation];
    const u = new SpeechSynthesisUtterance(text);
    u.lang = V.lang;
    const i = voiceFor(V.lang);
    if (i >= 0) u.voice = voices[i];
    u.rate = V.rate;
    u.pitch = V.pitch;
    u.volume = Math.min(1, volume * (opts.quieter ? 0.6 : 1));
    if (opts.interrupt) speech.cancel();
    else if (speech.speaking) return;
    speech.speak(u);
  } catch {
    // No voice available: the text on screen is enough.
  }
}
