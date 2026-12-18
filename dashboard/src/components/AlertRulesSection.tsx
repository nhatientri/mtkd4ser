import type { FormEvent } from "react";
import { toPercentNumber } from "../lib/format";
import { EMOTIONS, type AlertRuleOut, type AlertRuleUpdate, type EmotionLabel } from "../types/api";

interface AlertRulesSectionProps {
  rules: AlertRuleOut[];
  saving: boolean;
  onSaveRule: (ruleId: string, payload: AlertRuleUpdate) => Promise<void>;
}

/** Admin section for editing automated emotion escalation rules. */
export function AlertRulesSection({ rules, saving, onSaveRule }: AlertRulesSectionProps) {
  const handleSubmit = (event: FormEvent<HTMLFormElement>, rule: AlertRuleOut) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void onSaveRule(rule.id, {
      name: String(fields.get("name")),
      emotion: fields.get("emotion") as EmotionLabel,
      // Rounded: 57.1 / 100 is 0.5710000000000001 in floating point, which a 0.571 window would miss.
      min_confidence: Math.round(Number(fields.get("min_confidence_pct")) * 100) / 10000,
      consecutive_windows: Number(fields.get("consecutive_windows")),
      is_active: fields.has("is_active"),
    });
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <h2 className="text-base font-semibold text-slate-900">Alert Rules</h2>
      <div className="space-y-4">
        {rules.length === 0 && <p className="text-sm text-slate-500">No alert rules configured.</p>}
        {rules.map((rule) => (
          <form
            key={rule.id}
            onSubmit={(event) => handleSubmit(event, rule)}
            className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end rounded-lg border border-slate-200 p-4"
          >
            <div className="md:col-span-2">
              <label htmlFor={`rule-${rule.id}-name`} className="block text-xs font-semibold text-slate-600 mb-1">
                Rule Name
              </label>
              <input
                disabled={saving}
                id={`rule-${rule.id}-name`}
                type="text"
                name="name"
                defaultValue={rule.name}
                required
                maxLength={128}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor={`rule-${rule.id}-emotion`} className="block text-xs font-semibold text-slate-600 mb-1">
                Emotion
              </label>
              <select
                disabled={saving}
                id={`rule-${rule.id}-emotion`}
                name="emotion"
                defaultValue={rule.emotion}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {EMOTIONS.map((emo) => (
                  <option key={emo} value={emo}>
                    {emo}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={`rule-${rule.id}-conf`} className="block text-xs font-semibold text-slate-600 mb-1">
                Min Confidence (%)
              </label>
              <input
                disabled={saving}
                id={`rule-${rule.id}-conf`}
                type="number"
                step="any"
                min="0"
                max="100"
                name="min_confidence_pct"
                defaultValue={toPercentNumber(rule.min_confidence, 2)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor={`rule-${rule.id}-windows`} className="block text-xs font-semibold text-slate-600 mb-1">
                Consecutive Windows
              </label>
              <input
                disabled={saving}
                id={`rule-${rule.id}-windows`}
                type="number"
                min="1"
                max="20"
                name="consecutive_windows"
                defaultValue={rule.consecutive_windows}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <input
                  disabled={saving}
                  type="checkbox"
                  name="is_active"
                  defaultChecked={rule.is_active}
                />
                Active
              </label>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                Save
              </button>
            </div>
          </form>
        ))}
      </div>
    </section>
  );
}
