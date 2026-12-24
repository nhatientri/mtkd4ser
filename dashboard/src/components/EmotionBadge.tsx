import type { EmotionLabel } from "../types/api";

/** Every per-emotion colour in one place: `hex` for charts, `badge` for EmotionBadge, `text` for numbers. */
export const EMOTION_STYLE: Record<EmotionLabel, { hex: string; badge: string; text: string }> = {
  anger: { hex: "#dc2626", badge: "bg-red-100 text-red-700 border-red-200", text: "text-red-600" },
  happiness: { hex: "#059669", badge: "bg-emerald-100 text-emerald-700 border-emerald-200", text: "text-emerald-600" },
  neutral: { hex: "#64748b", badge: "bg-slate-100 text-slate-700 border-slate-200", text: "text-slate-700" },
  sadness: { hex: "#2563eb", badge: "bg-blue-100 text-blue-700 border-blue-200", text: "text-blue-600" },
};

/** A coloured pill for an emotion; a plain dash when there is none (no speech, skipped, uncertain). */
export function EmotionBadge({ emotion }: { emotion: EmotionLabel | null }) {
  if (!emotion) return <span className="text-slate-500">—</span>;
  const badge = EMOTION_STYLE[emotion].badge;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${badge}`}
    >
      {emotion}
    </span>
  );
}
