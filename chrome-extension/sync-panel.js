import {capitalize} from "./timeline.js";
import {
  DEFAULT_SYNC_URL,
  EnterpriseSyncClient,
  MAX_EVENTS_PER_BATCH,
  checkServerUrl,
  chunkTurnBatches,
  eventKey,
  loadSyncConfig,
  pendingEvents,
  pendingTurns,
  saveSyncConfig,
} from "./sync.js";

const SYNC_BADGES = {
  disconnected: "Disconnected",
  authenticated: "Signed in",
  syncing: "Syncing · keep panel open",
  offline: "Offline (will retry)",
  attention: "Action needed",
};
const SYNC_RETRY_MS = 10_000;
// An action that cannot be undone needs a second click within CONFIRM_MS. A native confirm()
// dialog is not used: a side panel is not an ordinary page, so it is not something to rely on.
const CONFIRM_MS = 15_000;
// A repeat sooner than this is a double-click, made before the question could be read.
const DOUBLE_CLICK_MS = 1000;
const PENDING_LOGIN_NOTE = "A call is waiting to sync. Sign in with its original agent account and server.";
// Only one call can be pending, so a call that runs while an earlier one still waits may be missed.
const WAITING_NOTE = " An earlier call is still waiting to sync. This call is synced only if that finishes before this call ends.";
const OPT_IN_RESET_NOTE = "Transcript sync was turned off for the new account. Tick it to opt in from the next call.";
const SYNC_OFF_NOTE = 'Sync is off, so this call is not recorded. Tick "Enable enterprise sync" to sync it from its start.';
const SIGNED_OUT_NOTE = "This panel is signed out, so it is not syncing this call. Log in first.";
const UNSAVED_NOTE = "This change could not be saved (is the disk full?). Until it can be, it applies only in this panel.";
const MISSED_NOTE = " The last call was not synced. Export it (CSV) before you start another.";

// Held only while the stored call is read, merged and written: never during a request.
const CALL_LOCK = "mtkd4ser-pending-call";

// Names the call in a note, which may still be on screen during the next one.
const callTime = startedAt => new Date(startedAt).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});

const validDuration = s => (Number.isFinite(s) && s >= 0 ? s : null);

// Pure helper: derives the sync badge state and human-readable status message.
function computeSyncStatus({loggedIn, view, syncEnded, syncEnabled, syncSession, syncProblem, syncUser, armed}) {
  const who = syncUser?.full_name || syncUser?.email || "user";
  const live = view.status === "active";
  // The pending session belongs to the call on screen, not to an earlier one.
  const ours = Boolean(syncSession) && syncSession.captureStartedAt === view.startedAt;
  const unsynced = syncEnabled && !syncEnded && !ours && Number.isFinite(view.startedAt);
  let badge;
  let note;
  if (syncProblem) {
    ({badge, note} = syncProblem);
    // The note may be about an earlier call. That this one is not recorded can only be fixed while it is live.
    if (live && !syncEnded && loggedIn && !syncEnabled) note += ` ${SYNC_OFF_NOTE}`;
    if (live && !loggedIn && !syncSession && syncEnabled && !syncEnded) note += ` ${SIGNED_OUT_NOTE}`;
  } else if (!loggedIn) {
    // Only a call that should be synced but cannot be needs attention.
    const missed = syncSession || (syncEnabled && live && !syncEnded);
    badge = missed ? "attention" : "disconnected";
    note = syncSession ? `Signed out: log in to resume syncing ${ours ? "this" : "an earlier"} call.`
      : missed ? SIGNED_OUT_NOTE : "Not signed in";
  } else if (ours && live && !syncEnded) {
    badge = "syncing";
    // Syncing runs in this panel: closed, it pauses (and catches up when reopened).
    note = `Signed in as ${who} · this call is being synced. Keep this panel open: closing it pauses sync and live alerts.`;
    // Kept on the session, so the next successful window (which clears syncProblem) cannot hide it.
    if (syncSession.transcriptsStopped) note += " Transcript sync was stopped for this call by the server.";
  } else if (live && syncEnded) {
    badge = "authenticated";
    note = `Signed in as ${who} · sync of this call has ended; `
      + (syncEnabled ? "the next call will be synced." : 'the next call is synced only if you tick "Enable enterprise sync".');
  } else if (live && !syncEnabled) {
    badge = "attention";  // "Signed in" would suggest this call is being recorded
    note = `Signed in as ${who}. ${SYNC_OFF_NOTE}`;
  } else {
    badge = "authenticated";
    note = `Signed in as ${who}.`;
  }
  if (unsynced && live && syncSession) note += WAITING_NOTE;
  // A signed-out panel with nothing pending cannot tell: another panel may have synced the call.
  if (unsynced && !live && (loggedIn || syncSession)) {
    badge = "attention";
    note += MISSED_NOTE;
  }
  if (armed) note = armed.question;
  return {badge, note};
}

/**
 * Create the Enterprise Sync controller bound to a side panel instance.
 * All mutable state lives inside this closure so repeated panel imports in tests stay isolated.
 */
export function createSyncPanel({$, getView, isBusy, percent}) {
  const syncPanel = $("#sync-panel");
  const syncStatusBadge = $("#sync-status");
  const discardBtn = $("#sync-discard");
  const syncEnabledInput = $("#sync-enabled");
  const syncTranscriptsInput = $("#sync-transcripts");
  const syncUrlInput = $("#sync-url");
  const syncEmailInput = $("#sync-email");
  const syncPasswordRow = $("#sync-password-row");
  const syncPasswordInput = $("#sync-password");
  const syncAuthBtn = $("#sync-auth-btn");
  const syncAuthStatus = $("#sync-auth-status");
  const syncTitleInput = $("#sync-title");
  const syncLangSelect = $("#sync-language");
  const syncAlertEl = $("#sync-alert");
  const syncAlertText = $("#sync-alert-text");

  const syncClient = new EnterpriseSyncClient();
  let syncUser = null;
  // One capture, bound to its original agentId and baseUrl. Until creation succeeds, id is null
  // and creation holds the retry payload. Then id identifies the server session. Both states keep
  // captureStartedAt, unsent windows and sent window keys (a Set in memory, sentKeys on disk).
  let syncSession = null;
  // The last call this panel dropped. If the write that removes it fails (a full disk), it is still
  // stored and must not be taken up again.
  let droppedCall = null;
  let syncProblem = null;  // {badge, note} of the last failure, until a request succeeds
  let syncQueue = Promise.resolve();
  // At most one syncNow waits behind the running one: it reads the latest state when it starts, so
  // more would only repeat it (and on a stalled network, pile up 15 s timeouts ahead of a sign-out).
  let queuedSync = null;
  let syncRetryTimer = 0;
  // `startedAt` of the last capture whose sync is over: completed, stopped, refused or discarded. A
  // capture gets one session at most: opening a second one would upload the same windows again,
  // doubling its analytics and alerts. Stored too, for a panel reopened during the call and for the
  // other panels, which may still hold that call.
  let endedCaptureStartedAt = null;
  // A stop applies to every open panel, even if sync is re-enabled for the next call.
  let stoppedCapture = null;
  let progress = null;  // {button, note} while signing in or out, whatever else redraws the panel
  let armed = null;  // {action, question, at} while waiting for the second click
  let signingOut = false;  // the shared sign-in is gone, but this panel still needs its token

  // This capture's sync is over for good.
  const syncEnded = startedAt => startedAt === endedCaptureStartedAt || startedAt === stoppedCapture
    || startedAt === droppedCall?.captureStartedAt;

  // Saves sync settings; a failed storage write only loses them at the next panel reload, so it is ignored.
  const persist = patch => saveSyncConfig(patch).catch(() => {});

  // Except for a stop or withdrawal: one that could not be written overrides the stored settings
  // in this panel, and is written again at the next sync or retry.
  let unsavedStop = null;
  async function persistStop(change) {
    try {
      await saveSyncConfig(change);
      if (unsavedStop === change) unsavedStop = null;
      if (syncProblem?.note === UNSAVED_NOTE) syncProblem = null;
    } catch {
      unsavedStop = {...unsavedStop, ...change};
      syncProblem = {badge: "attention", note: UNSAVED_NOTE};
      scheduleSyncRetry();
    }
    renderSync();
  }

  function confirmedTwice(action, question) {
    // Not Date.now(): the clock may be changed while the question is open.
    const age = armed?.action === action ? performance.now() - armed.at : Infinity;
    if (age < DOUBLE_CLICK_MS) return false;
    if (age < CONFIRM_MS) {
      armed = null;
      return true;
    }
    armed = {action, question, at: performance.now()};
    setTimeout(renderSync, CONFIRM_MS + 50);  // renderSync drops the expired question
    renderSync();
    return false;
  }

  function renderSync() {
    const view = getView();
    const loggedIn = Boolean(syncClient.token);
    if (armed && performance.now() - armed.at >= CONFIRM_MS) armed = null;
    syncAuthBtn.textContent = progress?.button
      ?? (armed?.action === "sign-out" ? "Click again to sign out"
      : loggedIn ? "Sign out everywhere" : "Log in");
    // The server revokes every token of the account, so the dashboard is signed out too.
    syncAuthBtn.title = loggedIn ? "Signs this account out everywhere, including the dashboard" : "";
    discardBtn.hidden = loggedIn || !syncSession;
    discardBtn.disabled = syncAuthBtn.disabled;
    syncPasswordRow.hidden = loggedIn;
    syncEmailInput.disabled = loggedIn || syncAuthBtn.disabled;
    syncUrlInput.disabled = loggedIn || syncAuthBtn.disabled;
    syncPasswordInput.disabled = syncAuthBtn.disabled;
    const lockedHint = loggedIn ? "Sign out to change the server or account." : "";
    syncEmailInput.title = lockedHint;
    syncUrlInput.title = lockedHint;
    // The server session already has its title and language; changes apply to the next call.
    syncTitleInput.disabled = Boolean(syncSession);
    syncLangSelect.disabled = Boolean(syncSession);
    syncTitleInput.title = syncSession ? "Locked for this call; you can change it once the call ends" : "";
    const live = view.status === "active";
    // Locked for the whole call, not only once its session exists: the choice made before the
    // call starts is the one that applies, even if the agent signs in partway through it.
    // Between calls it can always be withdrawn, also while the last call still waits to sync.
    // Signed out it can only be withdrawn: an opt-in belongs to the agent who is signed in.
    const optInNeedsLogin = (!loggedIn || signingOut) && !syncTranscriptsInput.checked;
    syncTranscriptsInput.disabled = live || optInNeedsLogin;
    syncTranscriptsInput.title = live ? "Locked for this call; changes apply to the next call"
      : optInNeedsLogin ? "Log in to opt in" : "";

    const {badge, note: statusNote} = computeSyncStatus({
      loggedIn,
      view,
      syncEnded: syncEnded(view.startedAt),
      syncEnabled: syncEnabledInput.checked,
      syncSession,
      syncProblem,
      syncUser,
      armed,
    });
    const note = progress?.note ?? statusNote;
    // Open the panel when something needs the user, so a problem is never hidden in a closed section.
    if (badge === "attention" && syncStatusBadge.dataset.state !== "attention") syncPanel.open = true;
    syncStatusBadge.dataset.state = badge;
    // Only on a change: the status line is an aria-live region, read out each time it is set.
    if (syncStatusBadge.textContent !== SYNC_BADGES[badge]) syncStatusBadge.textContent = SYNC_BADGES[badge];
    if (syncAuthStatus.textContent !== note) syncAuthStatus.textContent = note;
  }

  function clearSyncAlert() {
    syncAlertEl.hidden = true;
    syncAlertText.textContent = "";
  }

  function showSyncAlerts(alerts) {
    if (!Array.isArray(alerts) || alerts.length === 0) return;
    const latest = alerts[alerts.length - 1];
    const conf = typeof latest.confidence === "number" ? ` (${percent.format(latest.confidence)})` : "";
    const extra = alerts.length > 1 ? ` · +${alerts.length - 1} more` : "";
    syncAlertText.textContent = `Escalation alert: ${capitalize(latest.emotion)}${conf}${extra}`;
    syncAlertEl.hidden = false;
  }

  // The agent has seen it: hide it until the next alert (supervisors still have it on the dashboard).
  $("#sync-alert-dismiss").addEventListener("click", clearSyncAlert);

  function clearPendingTurns() {
    if (!syncSession) return;
    syncSession.unsentTurns = [];
    syncSession.sentTurnIds.clear();
  }

  // The call's turns not yet sent stay on this computer, whatever the next call's setting is.
  function withdrawTranscripts() {
    if (!syncSession) return;
    syncSession.syncTranscripts = false;
    clearPendingTurns();
  }

  async function forgetSignIn(token = syncClient.token, {preservePendingTurns = false} = {}) {
    syncClient.token = null;
    syncUser = null;
    if (armed?.action === "sign-out") armed = null;  // nobody is left to sign out
    if (!preservePendingTurns) clearPendingTurns();
    clearSyncAlert();
    await eraseSharedSignIn(token);
  }

  // Unless another panel has signed in again since.
  async function eraseSharedSignIn(token) {
    if (token && (await chrome.storage.session.get({token: null})).token === token) {
      await persist({token: null, tokenUrl: null, user: null});
    }
  }

  /** Record a failed request for the status line; a 401 also means our token is no longer valid. */
  function noteSyncError(error) {
    if (error?.status === 401 && syncClient.token) {
      forgetSignIn(syncClient.token, {preservePendingTurns: true});
      syncProblem = {badge: "attention", note: "You were signed out (expired, or signed out in the dashboard). "
        + "Log in again to resume syncing. The last call stays in this panel until the next Start."};
    } else if (error?.retryable) {
      syncProblem = {badge: "offline", note: "Sync is failing. Unsent windows are retried while this panel is open."};
      scheduleSyncRetry();
    } else {
      syncProblem = {badge: "attention", note: error?.message || "Sync failed."};
    }
    renderSync();
  }

  // Every field of a pending call, so one made now and one restored from disk have the same shape.
  function makeCall({id = null, captureStartedAt, creation, agentId, baseUrl, syncTranscripts, transcriptsStopped,
    durationS, sentKeys = [], unsent = [], onDisk = false}) {
    return {
      onDisk,  // it has been stored: once it is gone from there, another panel has ended it
      id,
      captureStartedAt,
      creation,
      agentId,
      baseUrl,
      syncTranscripts: Boolean(syncTranscripts),
      transcriptsStopped: Boolean(transcriptsStopped),
      durationS: validDuration(durationS),
      sent: new Set(sentKeys),
      unsent,
      sentTurnIds: new Set(),
      unsentTurns: [],
    };
  }

  // Every open panel syncs the call, and each may be out of date (a slow request, signed out). So the
  // stored call is only read and changed under a lock, one panel at a time.
  function withStoredCall(task) {
    return navigator.locks.request(CALL_LOCK, async () => {
      const stored = await chrome.storage.local.get({syncSession: null, endedCaptureStartedAt: null, stoppedCapture: null});
      if (droppedCall && stored.syncSession && sameCapture(droppedCall, stored.syncSession)) stored.syncSession = null;
      stored.stoppedCapture = unsavedStop?.stoppedCapture ?? stored.stoppedCapture;
      return task(stored);
    });
  }

  /**
   * Merge this panel's copy of the call with the stored one, and store the result: its unsent windows
   * are the only copy left once Chrome quits. Resolves to false, with nothing changed, when another
   * panel has finished or discarded the call. The caller must then drop it: see dropFinishedCall().
   */
  function saveCall() {
    const call = syncSession;
    const events = unsentEvents();  // now: a new capture may replace the view before the lock is ours
    return withStoredCall(async stored => {
      if (syncSession !== call) return true;  // ended or reloaded here in the meantime
      const other = stored.syncSession;
      const startedAt = call.captureStartedAt;
      if (other && sameCapture(call, other)) {
        // Another panel may have created the session, sent or kept windows, or withdrawn transcripts.
        call.id ??= other.id;
        for (const key of other.sentKeys ?? []) call.sent.add(key);
        call.unsent.unshift(...(other.unsent ?? []));
        call.durationS ??= validDuration(other.durationS);
        call.transcriptsStopped ||= Boolean(other.transcriptsStopped);
        if (!other.syncTranscripts) withdrawTranscripts();
      } else if (other || call.onDisk || stored.endedCaptureStartedAt === startedAt) {
        return false;  // never by comparing start times: the clock can be set back between calls
      }
      // Stopped in another panel: what the view got since does not count. That panel saved the rest.
      if (stored.stoppedCapture !== startedAt) call.unsent.push(...events);
      call.unsent = pendingEvents([], call.sent, call.unsent);
      if (call.id) delete call.creation;
      const saving = saveSyncConfig({
        // Listed one by one, so transcript text (unsentTurns) can never reach the disk.
        syncSession: {
          id: call.id,
          captureStartedAt: startedAt,
          sentKeys: [...call.sent],
          agentId: call.agentId,
          baseUrl: call.baseUrl,
          syncTranscripts: call.syncTranscripts,
          transcriptsStopped: call.transcriptsStopped,
          durationS: call.durationS,
          unsent: call.unsent,
          creation: call.creation,
        },
        ...(endedCaptureStartedAt === startedAt ? {endedCaptureStartedAt} : {}),
      });
      await saving.then(() => { call.onDisk = true; call.unsaved = false; }, () => { call.unsaved = true; });
      return true;
    });
  }

  /** Another panel finished or discarded the call this one still held: go on with the current call. */
  function dropFinishedCall() {
    forgetCall();
    clearSyncAlert();
    if (syncProblem?.badge === "offline") syncProblem = null;  // nothing is left to retry
    renderSync();
    requestSync();
  }

  function enqueueSync(task) {
    syncQueue = syncQueue.then(task).catch(() => {});
    return syncQueue;
  }

  function requestSync() {
    queuedSync ??= enqueueSync(() => {
      queuedSync = null;
      return syncNow();
    });
    return queuedSync;
  }

  function scheduleSyncRetry() {
    if (syncRetryTimer) return;
    syncRetryTimer = setTimeout(() => {
      syncRetryTimer = 0;
      requestSync();
    }, SYNC_RETRY_MS);
  }

  // The panel's windows and turns belong to this session only while its capture is still being synced:
  // once that sync has ended (sync switched off, or the call is over), only its saved ones remain.
  function captureIsLive() {
    return getView().startedAt === syncSession.captureStartedAt
      && syncSession.captureStartedAt !== endedCaptureStartedAt;
  }

  /**
   * The session's windows the server has not acknowledged, oldest first: those kept in
   * syncSession.unsent (on disk too) plus any new ones in `view` while it still shows this capture.
   * Windows only leave this list once acknowledged, so a new capture replacing `view` loses none.
   */
  function unsentEvents() {
    const entries = captureIsLive() ? getView().entries : [];
    return pendingEvents(entries, syncSession.sent, syncSession.unsent);
  }

  /**
   * The session's opt-in transcript turns not yet acknowledged by the server (memory-only).
   */
  function unsentTurns() {
    if (!syncSession.syncTranscripts) return [];
    const turns = captureIsLive() ? getView().transcripts : [];
    return pendingTurns(turns, syncSession.sentTurnIds, syncSession.unsentTurns);
  }

  function captureDuration(view = getView()) {
    // Sync stopped partway through the call: the server takes the end of the last window instead.
    if (syncSession && syncSession.captureStartedAt === stoppedCapture) return;
    if (syncSession && syncSession.captureStartedAt === view.startedAt
        && validDuration(view.durationS) !== null) {
      syncSession.durationS = view.durationS;
    }
  }

  /**
   * Send every window (and opt-in transcript turn) not yet acknowledged, oldest first. Resolves to
   * false when there is nothing to go on with: signed out, offline, refused, or finished elsewhere.
   */
  async function uploadPending() {
    if (!(await checkSyncAccess())) return false;
    const pending = unsentEvents();
    for (let i = 0; i < pending.length; i += MAX_EVENTS_PER_BATCH) {
      const batch = pending.slice(i, i + MAX_EVENTS_PER_BATCH);
      let result;
      try {
        result = await syncClient.sendEvents(syncSession.id, batch);
      } catch (error) {
        if (error.retryable || error.status === 401) {
          noteSyncError(error);
          await saveCall();
          return false;  // kept: sent again later, in order
        }
        const refused = (error.rejected ?? []).filter(j => j < batch.length);
        if (refused.length > 0) {
          // A 422 named the bad windows: drop only those and send the rest of the batch again, so one
          // bad window cannot end a live call's sync (stopping is for refusals of the whole session).
          noteSyncError(error);
          for (const j of refused) syncSession.sent.add(eventKey(batch[j].start_s, batch[j].end_s));
          await saveCall();
          return uploadPending();
        }
        // Any other refusal (an admin ended the call, the session is full or not ours, a request the
        // server will never take): stop syncing this capture. Silently skipping windows could join two
        // separate anger runs into one alert, and a new session would upload the same windows twice.
        if (![403, 404].includes(error.status)) {
          // The session is still ours: close it with the windows it already has. After a 409 it may
          // already be completed (completing again is harmless) or full (it must not stay "active").
          await syncClient.completeSession(syncSession.id, {durationS: syncSession.durationS}).catch(() => {});
        }
        if (!(await saveCall())) {
          dropFinishedCall();  // refused only because another panel had just completed it
          return false;
        }
        // Refused, but nothing is missing: another panel has sent every window and is completing the call.
        const missing = unsentEvents().length > 0;
        endCaptureSync();
        syncProblem = missing ? {
          badge: "attention",
          note: `The server stopped the sync of the ${callTime(endedCaptureStartedAt)} call: ${error.message}`,
        } : null;
        renderSync();
        return false;
      }
      for (const event of batch) syncSession.sent.add(eventKey(event.start_s, event.end_s));
      await saveCall();
      if (result) {
        syncProblem = null;
        showSyncAlerts(result.triggered_alerts);
      }
    }
    return uploadTurns();
  }

  /** The transcript half of uploadPending: a refusal here stops transcripts only, never the call's sync. */
  async function uploadTurns() {
    const pendingT = unsentTurns();
    if (pendingT.length > 0) {
      syncSession.unsentTurns = pendingT;
      for (const batch of chunkTurnBatches(pendingT)) {
        if (!syncSession.syncTranscripts) break;  // sync was stopped during the previous batch
        try {
          await syncClient.sendTranscripts(syncSession.id, batch);
        } catch (error) {
          if (error.retryable || error.status === 401) {
            noteSyncError(error);
            await saveCall();
            return false;
          }
          const refused = (error.rejected ?? []).filter(j => j < batch.length);
          if (refused.length > 0) {
            noteSyncError(error);
            for (const j of refused) syncSession.sentTurnIds.add(batch[j].client_turn_id);
            return uploadPending();
          }
          if (!(await saveCall())) {
            dropFinishedCall();  // refused only because another panel had just completed the call
            return false;
          }
          // Any other refusal (the per-session turn cap, an oversized batch) is about transcripts
          // only: stop transcript sync for this call, but keep its emotion windows and live alerts
          // flowing. The session's own lifecycle stays with the events path above: if the session
          // was completed or deleted, the next window is refused there and ends the call's sync.
          syncSession.syncTranscripts = false;
          syncSession.transcriptsStopped = true;
          clearPendingTurns();
          await saveCall();
          syncProblem = {
            badge: "attention",
            note: `Transcript sync stopped for the ${callTime(syncSession.captureStartedAt)} call (${error.message}). Emotion sync continues.`,
          };
          renderSync();
          return true;
        }
        for (const turn of batch) {
          syncSession.sentTurnIds.add(turn.client_turn_id);
        }
        syncSession.unsentTurns = syncSession.unsentTurns.filter(t => !syncSession.sentTurnIds.has(t.client_turn_id));
        syncProblem = null;
      }
    }
    return true;
  }

  function forgetCall() {
    endedCaptureStartedAt = syncSession.captureStartedAt;
    clearPendingTurns();
    droppedCall = syncSession;
    droppedCall.unsaved = false;
    syncSession = null;
    // A typed title named that call: the next one gets its own (its start time, unless typed again).
    syncTitleInput.value = "";
  }

  /** End this capture's sync for good: it is never synced again and its pending data is dropped. */
  function endCaptureSync() {
    forgetCall();
    persist({sessionTitle: ""});
    removeDroppedCall();
  }

  function removeDroppedCall() {
    const call = droppedCall;
    return withStoredCall(async ({syncSession: next}) => {
      call.unsaved = false;
      if (next) return;  // the next call has already taken its place
      await saveSyncConfig({syncSession: null, endedCaptureStartedAt: call.captureStartedAt}).catch(() => {
        call.unsaved = true;  // removed at the next sync or retry
        scheduleSyncRetry();
      });
    });
  }

  /** Complete the server session; kept for a retry when the server is unreachable. */
  async function finishSyncSession() {
    // This capture's sync is over (also when it ends mid-call): it is never synced again.
    endedCaptureStartedAt = syncSession.captureStartedAt;
    if (!(await saveCall())) {  // now, even if completing has to wait for the server
      dropFinishedCall();
      return true;
    }
    try {
      await syncClient.completeSession(syncSession.id, {durationS: syncSession.durationS});
      syncProblem = null;  // the server answered: any "offline" note is out of date
    } catch (error) {
      noteSyncError(error);
      if (error.retryable || error.status === 401) return false;
      // 403/404: the session is gone or not ours, so there is nothing left to complete.
    }
    endCaptureSync();
    clearSyncAlert();  // the alert belonged to the call that just ended
    return true;
  }

  function reserveCurrentCall() {
    const view = getView();
    if (syncClient.token && Number.isFinite(view.startedAt) && !syncSession && syncEnabledInput.checked && view.status === "active"
        && !syncEnded(view.startedAt)) {
      clearSyncAlert();
      // Reserve the capture before awaiting the server. A stop or replacement can now freeze
      // its windows even if creation is slow or needs retrying after a lost response.
      const captureStartedAt = view.startedAt;
      const creation = {
        title: syncTitleInput.value.trim() || `Call ${new Date(captureStartedAt).toLocaleString()}`,
        language: syncLangSelect.value,
        clientKey: `chrome:${captureStartedAt}`,
      };
      syncSession = makeCall({
        captureStartedAt,
        creation,
        agentId: syncUser.id,
        baseUrl: syncClient.baseUrl,
        syncTranscripts: syncTranscriptsInput.checked,
        durationS: view.durationS,
      });
      saveCall();
      renderSync();
    }
  }

  /**
   * Bring the server in line with the capture: the one place that talks to the sync server, always
   * run through `syncQueue` so requests never overlap. Safe to call any number of times.
   */
  async function syncNow() {
    await syncConfigReady;
    if (unsavedStop) await persistStop(unsavedStop);  // also while signed out
    if (droppedCall?.unsaved) await removeDroppedCall();
    if (!syncClient.token) {
      // The call goes on while nobody is signed in (e.g. the sign-in expired): keep its windows, also
      // for a call that another panel started and may have left.
      if (!syncSession && getView().status === "active") await refreshCall();
      if (syncSession) {
        captureDuration();
        if (!(await saveCall())) dropFinishedCall();
      }
      return renderSync();
    }
    if (!(await checkSyncAccess())) return;
    const view = getView();
    // No startedAt is ambiguous while the first state reply is awaited, or with an error (a failed
    // start, or a live call whose offscreen page did not answer): wait for a real snapshot rather than
    // ending a pending call's session. A call with a known duration has already stopped, so its
    // pending sync can go on.
    if (!Number.isFinite(view.startedAt) && (view.status !== "idle" || view.error)
        && !Number.isFinite(syncSession?.durationS)) return;

    reserveCurrentCall();
    if (syncSession) {
      captureDuration(view);
      if (!(await saveCall())) return dropFinishedCall();  // saved first: requests may fail until Chrome quits
      if (!syncSession.id) {
        try {
          const created = await syncClient.startSession(syncSession.creation);
          syncSession.id = created.id;
          await saveCall();
          syncProblem = null;
        } catch (error) {
          if (!error.retryable && error.status !== 401) {
            endCaptureSync();
          }
          return noteSyncError(error);
        }
      }
      if (!(await uploadPending())) return;
      const currentView = getView();
      captureDuration(currentView);
      const replaced = syncSession.captureStartedAt !== currentView.startedAt;
      if ((replaced || currentView.status !== "active" || !syncEnabledInput.checked
          || syncSession.captureStartedAt === endedCaptureStartedAt)
          && (replaced || !currentView.finalizing)) {
        // Windows or turns may have arrived during the upload, just before the call ended.
        if (unsentEvents().length || unsentTurns().length) {
          requestSync();
          return;
        }
        if (await finishSyncSession() && replaced) requestSync();
      }
    }
    renderSync();
  }

  function matchesPendingCall(user) {
    return !syncSession || (syncSession.agentId === user?.id && syncSession.baseUrl === syncClient.baseUrl);
  }

  const sameCapture = (a, b) => ["captureStartedAt", "agentId", "baseUrl"].every(key => a[key] === b[key]);
  const sameCall = (a, b) => sameCapture(a, b) && a.id === b.id;

  function restoreCall(config) {
    endedCaptureStartedAt = config.endedCaptureStartedAt ?? null;
    stoppedCapture = config.stoppedCapture;
    const prev = syncSession;
    const stored = config.syncSession;
    syncSession = stored?.id || stored?.creation ? makeCall({...stored, onDisk: true}) : null;
    // A stop made while signed out is saved only as stoppedCapture: without this, a reopened panel
    // would take the windows recorded after the stop for unsent ones and upload them.
    if (syncSession?.captureStartedAt === stoppedCapture) endedCaptureStartedAt = stoppedCapture;
    if (syncSession && prev && sameCall(syncSession, prev)) {
      syncSession.sentTurnIds = prev.sentTurnIds;
      syncSession.unsentTurns = prev.unsentTurns;
      syncSession.durationS ??= prev.durationS;
    }
  }

  // A signed-out panel can stay open while another panel starts, ends or discards a call.
  async function refreshCall() {
    // Saved first: it may hold windows that no other panel has. If that failed (a full disk), this
    // panel's copy, already merged with the stored one, is the newer: it may have been stopped or withdrawn.
    if (syncSession && await saveCall() && syncSession?.unsaved) return;
    await withStoredCall(restoreCall);
  }

  const syncConfigReady = loadSyncConfig().then(config => {
    syncUrlInput.value = config.baseUrl || DEFAULT_SYNC_URL;
    syncEmailInput.value = config.email || "";
    syncLangSelect.value = config.language || "en";
    syncTitleInput.value = config.sessionTitle || "";
    syncEnabledInput.checked = Boolean(config.syncEnabled);
    syncTranscriptsInput.checked = Boolean(config.syncTranscripts);
    syncClient.baseUrl = syncUrlInput.value;
    syncClient.tokenUrl = config.tokenUrl;
    syncClient.token = config.tokenUrl === syncClient.baseUrl ? config.token : null;
    syncUser = syncClient.token ? config.user : null;
    restoreCall(config);
    if (syncSession && (!syncSession.agentId || !syncSession.baseUrl)) {
      forgetSignIn();
      syncProblem = {badge: "attention", note: "This older pending sync has no verified owner. Discard it to sign in."};
    } else if (syncClient.token && !matchesPendingCall(syncUser)) {
      forgetSignIn();
      syncProblem = {badge: "attention", note: PENDING_LOGIN_NOTE};
    }
  }).catch(() => {}).finally(renderSync);

  // A different panel can sign out offline or replace this account. Never erase its new token.
  function checkSharedToken(token) {
    if (syncClient.token && syncClient.token !== token && !signingOut) {
      forgetSignIn(null);
      syncProblem = {badge: "attention", note: "Sign-in changed in another panel. Reopen this panel or log in again."};
      renderSync();
    }
    return Boolean(syncClient.token);
  }

  async function checkSyncAccess() {
    const [session] = await Promise.all([chrome.storage.session.get({token: null}), readConsent()]);
    if (!checkSharedToken(session.token)) return false;
    // The sign-out only finishes the call it was confirmed with. One started since is not this account's.
    if (signingOut && !syncSession) return false;
    if (!syncSession && getView().status === "active") {
      await refreshCall();
    }
    // Also for a call loaded earlier: another agent's panel may have stored it during this sign-in.
    if (!matchesPendingCall(syncUser)) {
      forgetSignIn(null);
      syncProblem = {badge: "attention", note: PENDING_LOGIN_NOTE};
      renderSync();
      return false;
    }
    return Boolean(syncClient.token);
  }

  // Another panel can stop sync while a create request is in flight.
  async function readConsent() {
    const stored = await chrome.storage.local.get({syncEnabled: false, syncTranscripts: false, stoppedCapture: null});
    const saved = {...stored, ...unsavedStop};
    syncEnabledInput.checked = saved.syncEnabled;
    syncTranscriptsInput.checked = Boolean(saved.syncTranscripts);
    stoppedCapture = saved.stoppedCapture;
    // The call's own copy of the opt-in is written separately, so it may have missed a withdrawal.
    if (!saved.syncTranscripts) withdrawTranscripts();
    if (syncSession && stoppedCapture === syncSession.captureStartedAt) {
      endedCaptureStartedAt = stoppedCapture;
      withdrawTranscripts();  // the agent's stop covers the turns this panel still holds
    }
  }

  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area === "session" && changes.token) checkSharedToken(changes.token.newValue);
    if (area === "local" && changes.syncTranscripts?.newValue === false) withdrawTranscripts();
    if (area === "local" && syncSession && changes.stoppedCapture?.newValue === syncSession.captureStartedAt) {
      // Keep what was recorded up to the stop: the panel that stopped may close before sending it.
      syncSession.unsent = unsentEvents();
    }
    if (area === "local" && syncSession && changes.syncSession && !changes.syncSession.newValue) {
      requestSync();  // ended in another panel: drop it here too
    }
    if (area === "local" && !syncSession) {  // the next call may be created by any of the open panels
      if (changes.sessionTitle) syncTitleInput.value = changes.sessionTitle.newValue ?? "";
      if (changes.language) syncLangSelect.value = changes.language.newValue ?? "en";
    }
    if (area === "local" && (changes.syncEnabled || changes.syncTranscripts || changes.stoppedCapture)) {
      readConsent().then(() => {
        renderSync();
        requestSync();
      });
    }
  });

  // Freeze the allowed windows synchronously, before waiting for uploads or logout.
  function stopCurrentSync(change = {}) {
    const view = getView();
    if (Number.isFinite(view.startedAt)) {
      captureDuration(view);  // known only if the call has already ended
      stoppedCapture = view.startedAt;
      change.stoppedCapture = stoppedCapture;
      if (syncSession?.captureStartedAt === stoppedCapture) {
        syncSession.unsent = unsentEvents();
        withdrawTranscripts();
        endedCaptureStartedAt = stoppedCapture;
        saveCall();
      }
    }
    persistStop(change);
  }

  syncTranscriptsInput.addEventListener("change", () => {
    const checked = Boolean(syncTranscriptsInput.checked);
    // The box locks at the next redraw, which waits for the sync queue. A request that hangs for an
    // earlier call must not let an opt-in made mid-call cover what was said before it. Nor may one
    // made while Start is unanswered: that call may already be listening.
    if (checked && (!syncClient.token || signingOut || getView().status !== "idle" || isBusy())) {
      syncTranscriptsInput.checked = false;
      return renderSync();
    }
    if (!checked) {
      withdrawTranscripts();
      if (syncSession) saveCall();
    }
    if (syncProblem?.note === OPT_IN_RESET_NOTE) syncProblem = null;  // answered
    if (checked) {
      delete unsavedStop?.syncTranscripts;
      persist({syncTranscripts: true});
    } else {
      persistStop({syncTranscripts: false});
    }
    renderSync();
    requestSync();
  });

  syncEnabledInput.addEventListener("change", () => {
    const view = getView();
    // Switching off mid-call ends this call's sync for good, also when signed out: ask first.
    const syncable = view.status === "active" && !syncEnded(view.startedAt);
    if (!syncEnabledInput.checked && syncable
        && !confirmedTwice("stop-sync", `Untick again within ${CONFIRM_MS / 1000} s to stop syncing this call. `
          + "Its sync cannot be resumed. Sync stays off until you enable it again for a future call.")) {
      syncEnabledInput.checked = true;
      return;
    }
    if (syncEnabledInput.checked) {
      delete unsavedStop?.syncEnabled;
      persist({syncEnabled: true});
    } else {
      stopCurrentSync({syncEnabled: false});
    }
    renderSync();
    requestSync();  // starts syncing a running call, or completes its session when switched off
  });

  syncUrlInput.addEventListener("change", () => {
    try {
      const baseUrl = checkServerUrl(syncUrlInput.value);
      syncUrlInput.value = baseUrl;
      syncClient.baseUrl = baseUrl;
      syncProblem = null;
      persist({baseUrl});
    } catch (error) {
      syncProblem = {badge: "attention", note: error.message};
    }
    renderSync();
  });

  syncEmailInput.addEventListener("change", () => {
    persist({email: syncEmailInput.value.trim()});
  });

  syncTitleInput.addEventListener("change", () => {
    persist({sessionTitle: syncTitleInput.value});
  });

  syncLangSelect.addEventListener("change", () => {
    persist({language: syncLangSelect.value});
  });

  for (const input of [syncEmailInput, syncPasswordInput]) {
    input.addEventListener("keydown", event => {
      // Enter signs in; it must never press "Sign out everywhere".
      if (event.key === "Enter" && !syncClient.token) {
        event.preventDefault();
        syncAuthBtn.click();
      }
    });
  }

  discardBtn.addEventListener("click", async () => {
    if (!syncSession || syncClient.token || syncAuthBtn.disabled) return;
    if (!confirmedTwice("discard", `Click again within ${CONFIRM_MS / 1000} s to permanently lose unsent windows. `
        + "You or an admin may need to end the call in Call Sessions.")) return;
    const pending = syncSession;
    await enqueueSync(async () => {
      if (syncClient.token) return;
      await refreshCall();
      if (!syncSession || !sameCall(syncSession, pending)) {
        syncProblem = {badge: "attention", note: "Pending call changed in another panel. Nothing was discarded."};
        return renderSync();
      }
      endCaptureSync();
      syncProblem = {badge: "attention", note: "Pending sync discarded. Check Call Sessions for an open call."};
      renderSync();
    });
  });

  async function handleSignOut() {
    const signingOutToken = syncClient.token;
    const liveCall = getView().status === "active" && !syncEnded(getView().startedAt);
    if (!confirmedTwice("sign-out", `Click again within ${CONFIRM_MS / 1000} s to sign out everywhere. This also signs out `
        + (liveCall ? "the dashboard, and this call can then no longer be synced." : "the dashboard.")
        + " The last call stays in this panel until the next Start.")) return;
    reserveCurrentCall();  // a new call may still be waiting in the sync queue
    stopCurrentSync();
    // Finish the current call's session first (it needs the token), then revoke the token. On a slow
    // server that takes a while: nobody may find the account signed in if this panel is closed first.
    signingOut = true;
    eraseSharedSignIn(signingOutToken);
    progress = {button: "Signing out…", note: "Finishing this call's sync, then signing out everywhere… Keep this panel open."};
    renderSync();
    let logoutUnreachable = false;
    await enqueueSync(async () => {
      if (syncSession?.id && await uploadPending()) await finishSyncSession();
      await syncClient.logout().catch(error => { logoutUnreachable = error.retryable; });
    });
    await forgetSignIn(signingOutToken);
    if (logoutUnreachable || syncSession) {
      const logoutNote = logoutUnreachable
        ? "Signed out here. The server could not be reached to revoke other sign-ins."
        : "Signed out.";
      syncProblem = {
        badge: "attention",
        note: logoutNote + (syncSession ? " This call may still be open. Log in again to finish syncing." : ""),
      };
    } else if (syncProblem?.badge !== "attention" || syncProblem.note === OPT_IN_RESET_NOTE) {
      syncProblem = null;  // keep a refusal note ("The server stopped the sync of …")
    }
  }

  async function handleSignIn() {
    const email = syncEmailInput.value.trim();
    const password = syncPasswordInput.value;
    if (!email || !password) {
      syncProblem = {badge: "attention", note: "Enter email and password."};
      return;
    }
    syncPasswordInput.value = "";  // never leave a typed password in the panel, even if login fails
    progress = {button: "Logging in…", note: "Logging in…"};  // so that a repeated error is read out again
    renderSync();
    try {
      syncClient.baseUrl = checkServerUrl(syncUrlInput.value);
      // Keep the new token private until the shared pending call has been checked.
      const loginClient = new EnterpriseSyncClient({baseUrl: syncClient.baseUrl});
      const {token, user} = await loginClient.login(email, password);
      if (user?.role !== "agent") {
        syncProblem = {badge: "attention", note: `${email} is a ${user?.role ?? "non-agent"} account: `
          + "only agent accounts can record calls. Log in with an agent account."};
        return;
      }
      // Queued: a request sent before the sign-in was lost may still be running, and its answer must
      // be credited to the call it was sent for, not to the one loaded here.
      await enqueueSync(refreshCall);
      if (!matchesPendingCall(user)) {
        clearPendingTurns();
        syncProblem = {badge: "attention", note: PENDING_LOGIN_NOTE};
        return;
      }
      // The transcript opt-in belongs to the agent who gave it, not to the next one on this profile.
      // Cleared before any panel gets the token (and the login fails if it cannot be), or a call
      // already running could still be reserved with the old opt-in.
      const {lastUserId, syncTranscripts} = await chrome.storage.local.get({lastUserId: null, syncTranscripts: false});
      const otherAgent = lastUserId !== user.id;  // also when nobody is known to have given it
      if (otherAgent) {
        await saveSyncConfig({syncTranscripts: false, sessionTitle: "", lastUserId: user.id});  // one write: both or neither
        syncTranscriptsInput.checked = false;
        syncTitleInput.value = "";  // it may name the other agent's customer
      }
      await persist({baseUrl: syncClient.baseUrl, tokenUrl: loginClient.tokenUrl, email, token, user});
      syncClient.tokenUrl = loginClient.tokenUrl;
      syncClient.token = token;
      syncUser = user;
      syncProblem = otherAgent && syncTranscripts ? {badge: "attention", note: OPT_IN_RESET_NOTE} : null;
      requestSync();  // resume a call that was being synced before the sign-in expired
    } catch (error) {
      // Not "offline": that badge promises a retry, and a login is never retried by itself.
      syncProblem = {
        badge: "attention",
        note: error?.offline ? "Cannot reach the sync server. Is it running?" : error?.message || "Login failed.",
      };
    }
  }

  syncAuthBtn.addEventListener("click", async () => {
    syncAuthBtn.disabled = true;
    try {
      if (syncClient.token) await handleSignOut();
      else await handleSignIn();
    } finally {
      progress = null;
      signingOut = false;
      syncAuthBtn.disabled = false;
      renderSync();
    }
  });

  function onCaptureChange(nextStartedAt) {
    const view = getView();
    if (syncSession && syncSession.captureStartedAt === view.startedAt && nextStartedAt !== view.startedAt) {
      // A new capture replaces this one's windows/turns: keep unsent data and duration for its session.
      syncSession.unsent = unsentEvents();
      if (syncSession.syncTranscripts) syncSession.unsentTurns = unsentTurns();
      captureDuration(view);
      saveCall();
    }
  }

  return {requestSync, onCaptureChange};
}
