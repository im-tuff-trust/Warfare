import type { NationDef } from "../../data/nations";

/**
 * Military markings only (README §7): Balkenkreuz, stars and roundels. No political symbols.
 */
export function NationMark({ marking, size = 32 }: { marking: NationDef["marking"]; size?: number }) {
  const s = size;
  switch (marking) {
    case "balkenkreuz":
      return (
        <svg width={s} height={s} viewBox="0 0 40 40" aria-label="Balkenkreuz">
          <path d="M15 2h10v13h13v10H25v13H15V25H2V15h13z" fill="#fff" />
          <path d="M17 4h6v13h13v6H23v13h-6V23H4v-6h13z" fill="#111" />
        </svg>
      );
    case "red_star":
      return (
        <svg width={s} height={s} viewBox="0 0 40 40" aria-label="Red star">
          <polygon points="20,2 25,15 39,15 28,24 32,38 20,30 8,38 12,24 1,15 15,15" fill="#c62828" stroke="#fff" strokeWidth="1" />
        </svg>
      );
    case "white_star":
      return (
        <svg width={s} height={s} viewBox="0 0 40 40" aria-label="White star">
          <circle cx="20" cy="20" r="19" fill="#1f3a5f" />
          <polygon points="20,4 24,15 36,15 26,22 30,34 20,27 10,34 14,22 4,15 16,15" fill="#fff" />
        </svg>
      );
    case "roundel":
      return (
        <svg width={s} height={s} viewBox="0 0 40 40" aria-label="Roundel">
          <circle cx="20" cy="20" r="19" fill="#1f3f8f" />
          <circle cx="20" cy="20" r="13" fill="#fff" />
          <circle cx="20" cy="20" r="7" fill="#c62828" />
        </svg>
      );
    case "tricolour_roundel":
      return (
        <svg width={s} height={s} viewBox="0 0 40 40" aria-label="Tricolour roundel">
          <circle cx="20" cy="20" r="19" fill="#c62828" />
          <circle cx="20" cy="20" r="13" fill="#fff" />
          <circle cx="20" cy="20" r="7" fill="#1f3f8f" />
        </svg>
      );
  }
}
