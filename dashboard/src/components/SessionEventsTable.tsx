import { EmotionBadge } from "./EmotionBadge";
import { formatDuration, formatPercent } from "../lib/format";
import { EMOTIONS, STATE_LABEL, type EmotionEventOut } from "../types/api";

/** Table of per-window emotion predictions and probabilities for a session. */
export function SessionEventsTable({ events }: { events: EmotionEventOut[] }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200">
        <h2 className="text-sm font-semibold text-slate-900">
          Per-Window Metadata Events ({events.length})
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          In extension calls, Emotion is smoothed over recent windows, while Confidence and the percentages are for
          that window alone, so they can disagree.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-5 py-3">Window</th>
              <th className="px-5 py-3">State</th>
              <th className="px-5 py-3">Emotion</th>
              <th className="px-5 py-3">Confidence</th>
              <th className="px-5 py-3">Anger</th>
              <th className="px-5 py-3">Happiness</th>
              <th className="px-5 py-3">Neutral</th>
              <th className="px-5 py-3">Sadness</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {events.map((ev) => (
              <tr key={ev.id} className="hover:bg-slate-50">
                <td className="px-5 py-2.5 font-mono text-xs">
                  {formatDuration(ev.start_s)} – {formatDuration(ev.end_s)}
                </td>
                <td className="px-5 py-2.5 text-xs text-slate-600">{STATE_LABEL[ev.state]}</td>
                <td className="px-5 py-2.5">
                  <EmotionBadge emotion={ev.emotion} />
                </td>
                <td className="px-5 py-2.5">
                  {formatPercent(ev.confidence)}
                </td>
                {EMOTIONS.map((emo) => (
                  <td key={emo} className="px-5 py-2.5 text-xs">
                    {formatPercent(ev[`prob_${emo}`])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
