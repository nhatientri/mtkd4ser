import { useState, type FormEvent } from "react";
import { useAuth } from "../context/AuthContext";
import { ApiError, completeSession, createQAReview } from "../lib/api";
import { errorMessage } from "../lib/format";
import type { ReviewStatus, SessionDetailOut } from "../types/api";

interface SessionQAPanelProps {
  session: SessionDetailOut;
  onReload: () => Promise<void>;
}

/** QA review submission form, active-session close control, and review history for one session. */
export function SessionQAPanel({ session, onReload }: SessionQAPanelProps) {
  const { user, isSupervisor } = useAuth();
  const [score, setScore] = useState<number | null>(null); // none until the reviewer picks one
  const [status, setStatus] = useState<ReviewStatus>("reviewed");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // Separate from page load errors, so a failed submit keeps the page (and typed notes) on screen.
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSaved, setReviewSaved] = useState(false);
  const [endError, setEndError] = useState<string | null>(null);

  const isOwnCall = user?.role === "agent" && session.agent_id === user.id;

  const handleSubmitReview = async (e: FormEvent) => {
    e.preventDefault();
    if (score === null) return;
    setSubmitting(true);
    setReviewError(null);
    setReviewSaved(false);
    try {
      await createQAReview(session.id, { score, status, notes });
      setReviewSaved(true);
      setNotes("");
      setScore(null);
      setStatus("reviewed");
      await onReload();
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        // No answer: the server may have saved it, and a review cannot be deleted.
        await onReload();
        setReviewError("The server did not answer, so the review may have been saved. Check the list below before submitting again.");
      } else {
        setReviewError(errorMessage(err, "Failed to submit QA review"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleEndSession = async () => {
    if (!window.confirm(
      "End this session now? Its client can send no more windows, and the session becomes reviewable.",
    )) return;
    setSubmitting(true);
    setEndError(null);
    try {
      await completeSession(session.id);
      await onReload();
    } catch (err) {
      setEndError(errorMessage(err, "Failed to end the session"));
      void onReload(); // show what the session is now (e.g. its client ended it meanwhile)
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <h2 className="text-sm font-semibold text-slate-900">
        QA Reviews ({session.reviews.length})
      </h2>

      {session.status !== "completed" && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 space-y-2">
          <p>Session is still active — QA review unlocks once completed.</p>
          {/* The server lets an admin end any call, and an agent their own. */}
          {(user?.role === "admin" || isOwnCall) && (
            <>
              <p>If the call has ended but its client never reported it (closed browser, crash), end it here.</p>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleEndSession()}
                className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                {submitting ? "Ending..." : "Mark Call as Ended"}
              </button>
            </>
          )}
          {user?.role === "qa" && (
            <p>If the call has ended but stays Live (closed browser, crash), ask an admin to end it.</p>
          )}
          {endError && (
            <p role="alert" className="text-red-700">
              {endError}
            </p>
          )}
        </div>
      )}

      {isSupervisor && session.status === "completed" && session.agent_id === user?.id && (
        <p className="text-sm text-slate-500">You cannot review your own session.</p>
      )}
      {isSupervisor && session.status === "completed" && session.agent_id !== user?.id && (
        <form onSubmit={(e) => void handleSubmitReview(e)} className="space-y-3 rounded-lg bg-slate-50 p-4 border border-slate-200">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="qa-score" className="block text-xs font-semibold text-slate-600 mb-1">
                QA Score (1–5)
              </label>
              <select
                disabled={submitting}
                id="qa-score"
                value={score ?? ""}
                required
                onChange={(e) => setScore(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="" disabled>
                  Select a score…
                </option>
                {[5, 4, 3, 2, 1].map((v) => (
                  <option key={v} value={v}>
                    {v} / 5
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="qa-status" className="block text-xs font-semibold text-slate-600 mb-1">
                Status
              </label>
              <select
                disabled={submitting}
                id="qa-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ReviewStatus)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="reviewed">Reviewed</option>
                <option value="escalated">Escalated (flags the call for good)</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="qa-notes" className="block text-xs font-semibold text-slate-600 mb-1">
              QA Notes (the agent can read them)
            </label>
            <textarea
              disabled={submitting}
              id="qa-notes"
              rows={2}
              maxLength={4000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add coaching notes or escalation reason..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {submitting ? "Saving..." : "Submit QA Review"}
          </button>
          {reviewSaved && (
            <p role="status" className="text-xs text-emerald-700">
              Review saved.
            </p>
          )}
          {reviewError && (
            <p role="alert" className="text-xs text-red-700">
              {reviewError}
            </p>
          )}
        </form>
      )}

      <div className="space-y-2.5">
        {session.reviews.map((rev) => (
          <div key={rev.id} className="rounded-lg border border-slate-200 p-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900">
                {rev.reviewer_name || "QA Reviewer"} · {rev.score}/5
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium capitalize text-slate-700">
                {rev.status}
              </span>
            </div>
            {rev.notes && <p className="mt-1 whitespace-pre-wrap break-words text-slate-600">{rev.notes}</p>}
            <div className="mt-1 text-xs text-slate-500">
              {new Date(rev.created_at).toLocaleString()}
            </div>
          </div>
        ))}
        {session.reviews.length === 0 && (
          <p className="text-sm text-slate-500">No QA reviews submitted yet.</p>
        )}
      </div>
    </div>
  );
}
