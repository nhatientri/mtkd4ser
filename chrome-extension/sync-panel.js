import {LABELS} from "./smoothing.js";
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
  syncing: "Syncing",
  offline: "Offline (will retry)",
  attention: "Action needed",
};
const SYNC_RETRY_MS = 10_000;
// An action that cannot be undone needs a second click within CONFIRM_MS. A native confirm()
// dialog is not used: a side panel is not an ordinary page, so it is not something to rely on.
const CONFIRM_MS = 5000;
const PENDING_LOGIN_NOTE = "A call is waiting to sync. Sign in with its original agent account and server.";

// Pure helper: derives the sync badge state and human-readable status message.
function computeSyncStatus({loggedIn, live, syncEnded, syncEnabled, syncSession, syncProblem, syncUser, armed}) {
  const who = syncUser?.full_name || syncUser?.email || "user";
  let badge;
  let note;
  if (syncProblem) {
    ({badge, note} = syncProblem);
  } else if (!loggedIn) {
    // Only a call that should be synced but cannot be needs attention.
    const missed = syncSession || (syncEnabled && live && !syncEnded);
    badge = missed ? "attention" : "disconnected";
    note = syncSession ? "Signed out: log in to resume syncing this call."
      : missed ? "This call is not being synced: log in first." : "Not signed in";
  } else if (syncSession && live && !syncEnded) {
    badge = "syncing";
    // Syncing runs in this panel: closed, it pauses (and catches up when reopened).
    note = `Signed in as ${who} · this call is being synced. Keep this panel open: closing it pauses sync and live alerts.`;
    // Kept on the session, so the next successful window (which clears syncProblem) cannot hide it.
    if (syncSession.transcriptsStopped) note += " Transcript sync was stopped for this call by the server.";
  } else if (live && !syncEnabled) {
    badge = "attention";  // "Signed in" would suggest this call is being recorded
    note = `Signed in as ${who} · sync is off, so this call is not recorded (tick "Enable enterprise sync")`;
  } else if (live && syncEnded) {
    badge = "authenticated";
    note = `Signed in as ${who} · sync of this call has ended; the next call will be synced`;
  } else {
    badge = "authenticated";
    note = `Signed in as ${who}`;
  }
  if (armed) note = armed.question;
  return {badge, note};
}

/**
 * Create the Enterprise Sync controller bound to a side panel instance.
 * All mutable state lives inside this closure so repeated panel imports in tests stay isolated.
 */
export function createSyncPanel({$, getView, percent}) {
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
  let syncProblem = null;  // {badge, note} of the last failure, until a request succeeds
  let syncQueue = Promise.resolve();
  // At most one syncNow waits behind the running one: it reads the latest state when it starts, so
  // more would only repeat it (and on a stalled network, pile up 15 s timeouts ahead of a sign-out).
  let queuedSync = null;
  let syncRetryTimer = 0;
  // The capture whose server session ended while it was still running (sync switched off, sign-out,
  // or refused by the server). A capture gets one session at most: opening a second one would upload
  // the same windows again, doubling its analytics and alerts. Saved with the session, so this still
  // holds after the panel is closed and reopened during the call.
  let endedCaptureStartedAt = null;
  // A stop applies to every open panel, even if sync is re-enabled for the next call.
  let stoppedCapture = null;
  let armed = null;  // {action, question, until} while waiting for the second click

  // Saves sync settings; a failed storage write only loses them at the next panel reload, so it is ignored.
  const persist = patch => saveSyncConfig(patch).catch(() => {});

  function confirmedTwice(action, question) {
    if (armed?.action === action && Date.now() < armed.until) {
      armed = null;
      return true;
    }
    armed = {action, question, until: Date.now() + CONFIRM_MS};
    setTimeout(renderSync, CONFIRM_MS);  // renderSync drops the expired question
    renderSync();
    return false;
  }

  function renderSync() {
    const view = getView();
    const loggedIn = Boolean(syncClient.token);
    if (armed && Date.now() >= armed.until) armed = null;
    syncAuthBtn.textContent = armed?.action === "sign-out" ? "Click again to sign out"
      : loggedIn ? "Sign out everywhere" : "Log in";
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
    if (syncTranscriptsInput) {
      // Locked for the whole call, not only once its session exists: the choice made before the
      // call starts is the one that applies, even if the agent signs in partway through it.
      const locked = Boolean(syncSession) || live;
      syncTranscriptsInput.disabled = locked;
      syncTranscriptsInput.title = locked ? "Locked for this call; changes apply to the next call" : "";
    }

    const syncEnded = view.startedAt === endedCaptureStartedAt || view.startedAt === stoppedCapture;  // this call's sync is over for good
    const {badge, note} = computeSyncStatus({
      loggedIn,
      live,
      syncEnded,
      syncEnabled: syncEnabledInput.checked,
      syncSession,
      syncProblem,
      syncUser,
      armed,
    });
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

  function clearPendingTurns(target = syncSession) {
    if (!target) return;
    target.unsentTurns = [];
    target.sentTurnIds?.clear?.();
  }

  async function forgetSignIn(token = syncClient.token, {preservePendingTurns = false} = {}) {
    syncClient.token = null;
    syncUser = null;
    if (!preservePendingTurns) clearPendingTurns();
    clearSyncAlert();
    if (token && (await chrome.storage.session.get({token: null})).token === token) {
      await persist({token: null, tokenUrl: null, user: null});
    }
  }

  /** Record a failed request for the status line; a 401 also means our token is no longer valid. */
  function noteSyncError(error) {
    if (error?.status === 401 && syncClient.token) {
      forgetSignIn(syncClient.token, {preservePendingTurns: true});
      syncProblem = {badge: "attention", note: "You were signed out (expired, or signed out in the dashboard). Log in again to resume syncing."};
    } else if (error?.retryable) {
      syncProblem = {badge: "offline", note: "Sync server unreachable. Unsent windows will be retried."};
      scheduleSyncRetry();
    } else {
      syncProblem = {badge: "attention", note: error?.message || "Sync failed."};
    }
    renderSync();
  }

  function saveSyncSession() {
    const stored = syncSession
      ? {
          id: syncSession.id,
          captureStartedAt: syncSession.captureStartedAt,
          sentKeys: [...syncSession.sent],
          agentId: syncSession.agentId,
          baseUrl: syncSession.baseUrl,
          syncTranscripts: Boolean(syncSession.syncTranscripts),
          transcriptsStopped: Boolean(syncSession.transcriptsStopped),
          durationS: Number.isFinite(syncSession.durationS) && syncSession.durationS >= 0
            ? syncSession.durationS
            : null,
          unsent: syncSession.unsent,
          creation: syncSession.creation,
        }
      : null;
    persist({syncSession: stored, endedCaptureStartedAt});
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

  /**
   * The session's windows the server has not acknowledged, oldest first: those kept in
   * syncSession.unsent (on disk too) plus any new ones in `view` while it still shows this capture.
   * Windows only leave this list once acknowledged, so a new capture replacing `view` loses none.
   */
  function unsentEvents() {
    const view = getView();
    // The panel's windows belong to this session only while its capture is still being synced: once
    // that sync has ended (sync switched off, or the call is over), only its saved `unsent` remain.
    const live = view.startedAt === syncSession.captureStartedAt && syncSession.captureStartedAt !== endedCaptureStartedAt;
    const entries = live ? view.entries : [];
    return pendingEvents(entries, syncSession.sent, syncSession.unsent);
  }

  /**
   * The session's opt-in transcript turns not yet acknowledged by the server (memory-only).
   */
  function unsentTurns() {
    if (!syncSession || !syncSession.syncTranscripts) return [];
    const view = getView();
    const live = view.startedAt === syncSession.captureStartedAt && syncSession.captureStartedAt !== endedCaptureStartedAt;
    const turns = live ? (view.transcripts ?? []) : [];
    return pendingTurns(turns, syncSession.sentTurnIds, syncSession.unsentTurns);
  }

  function captureDuration(view = getView()) {
    if (syncSession && syncSession.captureStartedAt === view.startedAt
        && Number.isFinite(view.durationS) && view.durationS >= 0) {
      syncSession.durationS = view.durationS;
    }
  }

  function completionOptions() {
    return Number.isFinite(syncSession?.durationS) && syncSession.durationS >= 0
      ? {durationS: syncSession.durationS}
      : undefined;
  }

  /** Send every window (and opt-in transcript turn) not yet acknowledged, oldest first. */
  async function uploadPending() {
    if (!(await checkSyncAccess())) return false;
    const pending = unsentEvents();
    syncSession.unsent = pending;
    for (let i = 0; i < pending.length; i += MAX_EVENTS_PER_BATCH) {
      const batch = pending.slice(i, i + MAX_EVENTS_PER_BATCH);
      let result;
      try {
        result = await syncClient.sendEvents(syncSession.id, batch);
      } catch (error) {
        noteSyncError(error);
        if (error.retryable || error.status === 401) {
          saveSyncSession();  // with its unsent windows, so they survive a new capture or a closed panel
          return false;  // kept: sent again later, in order
        }
        const refused = (error.rejected ?? []).filter(j => j >= 0 && j < batch.length);
        if (refused.length > 0) {
          // A 422 named the bad windows: drop only those and send the rest of the batch again, so one
          // bad window cannot end a live call's sync (stopping is for refusals of the whole session).
          for (const j of refused) syncSession.sent.add(eventKey(batch[j].start_s, batch[j].end_s));
          saveSyncSession();
          return uploadPending();
        }
        // Any other refusal (an admin ended the call, the session is full or not ours, a request the
        // server will never take): stop syncing this capture. Silently skipping windows could join two
        // separate anger runs into one alert, and a new session would upload the same windows twice.
        if (![403, 404].includes(error.status)) {
          // The session is still ours: close it with the windows it already has. After a 409 it may
          // already be completed (completing again is harmless) or full (it must not stay "active").
          await syncClient.completeSession(syncSession.id, completionOptions()).catch(() => {});
        }
        endCaptureSync();
        syncProblem = {badge: "attention", note: `The server stopped this call's sync: ${error.message}`};
        renderSync();
        return false;
      }
      for (const event of batch) syncSession.sent.add(eventKey(event.start_s, event.end_s));
      saveSyncSession();
      if (result) {
        syncProblem = null;
        showSyncAlerts(result.triggered_alerts);
      }
    }

    const pendingT = unsentTurns();
    if (syncSession.syncTranscripts && pendingT.length > 0) {
      syncSession.unsentTurns = pendingT;
      for (const batch of chunkTurnBatches(pendingT)) {
        try {
          await syncClient.sendTranscripts(syncSession.id, batch);
        } catch (error) {
          noteSyncError(error);
          if (error.retryable || error.status === 401) {
            saveSyncSession();
            return false;
          }
          const refused = (error.rejected ?? []).filter(j => j >= 0 && j < batch.length);
          if (refused.length > 0) {
            const refusedSet = new Set();
            for (const j of refused) {
              const bad = batch[j];
              if (bad?.client_turn_id) syncSession.sentTurnIds.add(bad.client_turn_id);
              refusedSet.add(bad);
            }
            syncSession.unsentTurns = syncSession.unsentTurns.filter(
              t => !refusedSet.has(t) && !syncSession.sentTurnIds.has(t.client_turn_id),
            );
            return uploadPending();
          }
          // Any other refusal (the per-session turn cap, an oversized batch) is about transcripts
          // only: stop transcript sync for this call, but keep its emotion windows and live alerts
          // flowing. The session's own lifecycle stays with the events path above: if the session
          // was completed or deleted, the next window is refused there and ends the call's sync.
          syncSession.syncTranscripts = false;
          syncSession.transcriptsStopped = true;
          clearPendingTurns();
          saveSyncSession();
          syncProblem = {
            badge: "attention",
            note: `Transcript sync stopped for this call (${error.message}). Emotion sync continues.`,
          };
          renderSync();
          return true;
        }
        for (const turn of batch) {
          if (turn?.client_turn_id) syncSession.sentTurnIds.add(turn.client_turn_id);
        }
        syncSession.unsentTurns = syncSession.unsentTurns.filter(t => !syncSession.sentTurnIds.has(t.client_turn_id));
        syncProblem = null;
      }
    }
    return true;
  }

  /** End this capture's sync for good: it is never synced again and its pending data is dropped. */
  function endCaptureSync() {
    endedCaptureStartedAt = syncSession.captureStartedAt;
    clearPendingTurns();
    syncSession = null;
    saveSyncSession();
  }

  /** Complete the server session; kept for a retry when the server is unreachable. */
  async function finishSyncSession() {
    // This capture's sync is over (also when it ends mid-call): it is never synced again.
    endedCaptureStartedAt = syncSession.captureStartedAt;
    saveSyncSession();  // now, even if completing has to wait for the server
    try {
      await syncClient.completeSession(syncSession.id, completionOptions());
      syncProblem = null;  // the server answered: any "offline" note is out of date
    } catch (error) {
      noteSyncError(error);
      if (error.retryable || error.status === 401) return false;
      // 403/404: the session is gone or not ours, so there is nothing left to complete.
    }
    endCaptureSync();
    clearSyncAlert();  // the alert belonged to the call that just ended
    // A typed title named that call: the next one gets its own (its start time, unless typed again).
    syncTitleInput.value = "";
    persist({sessionTitle: ""});
    return true;
  }

  function reserveCurrentCall() {
    const view = getView();
    if (syncClient.token && Number.isFinite(view.startedAt) && !syncSession && syncEnabledInput.checked && view.status === "active"
        && view.startedAt !== endedCaptureStartedAt && view.startedAt !== stoppedCapture) {
      clearSyncAlert();
      // Reserve the capture before awaiting the server. A stop or replacement can now freeze
      // its windows even if creation is slow or needs retrying after a lost response.
      const captureStartedAt = view.startedAt;
      const creation = {
        title: syncTitleInput.value.trim() || `Call ${new Date(captureStartedAt).toLocaleString()}`,
        language: syncLangSelect.value,
        clientKey: `chrome:${captureStartedAt}`,
      };
      syncSession = {
        id: null,
        captureStartedAt,
        creation,
        agentId: syncUser.id,
        baseUrl: syncClient.baseUrl,
        syncTranscripts: Boolean(syncTranscriptsInput?.checked),
        durationS: Number.isFinite(view.durationS) && view.durationS >= 0 ? view.durationS : null,
        sent: new Set(),
        unsent: [],
        sentTurnIds: new Set(),
        unsentTurns: [],
      };
      saveSyncSession();
      renderSync();
    }
  }

  /**
   * Bring the server in line with the capture: the one place that talks to the sync server, always
   * run through `syncQueue` so requests never overlap. Safe to call any number of times.
   */
  async function syncNow() {
    await syncConfigReady;
    if (!syncClient.token) return renderSync();
    if (!(await checkSyncAccess())) return;
    const view = getView();
    // An error with no startedAt is ambiguous (a failed start, or a live call whose offscreen page
    // did not answer): wait for a real snapshot rather than ending a pending call's session.
    if (!Number.isFinite(view.startedAt) && (view.status === "active" || view.error)) return;

    reserveCurrentCall();
    if (syncSession) {
      captureDuration(view);
      if (!syncSession.id) {
        try {
          const created = await syncClient.startSession(syncSession.creation);
          syncSession.id = created.id;
          delete syncSession.creation;
          saveSyncSession();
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

  function restoreCall(config) {
    endedCaptureStartedAt = config.endedCaptureStartedAt ?? null;
    stoppedCapture = config.stoppedCapture;
    const prev = syncSession;
    const stored = config.syncSession;
    syncSession = stored?.id || stored?.creation
      ? {
          id: stored.id,
          captureStartedAt: stored.captureStartedAt,
          sent: new Set(stored.sentKeys ?? []),
          agentId: stored.agentId,
          baseUrl: stored.baseUrl,
          syncTranscripts: Boolean(stored.syncTranscripts),
          transcriptsStopped: Boolean(stored.transcriptsStopped),
          durationS: Number.isFinite(stored.durationS) && stored.durationS >= 0 ? stored.durationS : null,
          unsent: stored.unsent ?? [],
          creation: stored.creation,
          sentTurnIds: new Set(),
          unsentTurns: [],
        }
      : null;
    if (syncSession && prev
        && syncSession.captureStartedAt === prev.captureStartedAt
        && syncSession.id === prev.id
        && syncSession.agentId === prev.agentId
        && syncSession.baseUrl === prev.baseUrl) {
      syncSession.sentTurnIds = prev.sentTurnIds ?? new Set();
      syncSession.unsentTurns = prev.unsentTurns ?? [];
      if (!Number.isFinite(syncSession.durationS) && Number.isFinite(prev.durationS)) {
        syncSession.durationS = prev.durationS;
      }
    }
  }

  // A signed-out panel can stay open while another panel starts, ends or discards a call.
  async function refreshCall() {
    restoreCall(await chrome.storage.local.get({
      syncSession: null, endedCaptureStartedAt: null, stoppedCapture: null,
    }));
  }

  const syncConfigReady = loadSyncConfig().then(config => {
    syncUrlInput.value = config.baseUrl || DEFAULT_SYNC_URL;
    syncEmailInput.value = config.email || "";
    syncLangSelect.value = config.language || "en";
    syncTitleInput.value = config.sessionTitle || "";
    syncEnabledInput.checked = Boolean(config.syncEnabled);
    if (syncTranscriptsInput) syncTranscriptsInput.checked = Boolean(config.syncTranscripts);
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
    if (syncClient.token && syncClient.token !== token) {
      forgetSignIn(null);
      syncProblem = {badge: "attention", note: "Sign-in changed in another panel. Reopen this panel or log in again."};
      renderSync();
    }
    return Boolean(syncClient.token);
  }

  async function checkSyncAccess() {
    const [session] = await Promise.all([chrome.storage.session.get({token: null}), readConsent()]);
    if (!checkSharedToken(session.token)) return false;
    if (!syncSession && getView().status === "active") {
      await refreshCall();
      if (!matchesPendingCall(syncUser)) {
        forgetSignIn(null);
        syncProblem = {badge: "attention", note: PENDING_LOGIN_NOTE};
        renderSync();
        return false;
      }
    }
    return Boolean(syncClient.token);
  }

  // Another panel can stop sync while a create request is in flight.
  async function readConsent() {
    const saved = await chrome.storage.local.get({syncEnabled: false, syncTranscripts: false, stoppedCapture: null});
    syncEnabledInput.checked = saved.syncEnabled;
    if (syncTranscriptsInput) syncTranscriptsInput.checked = Boolean(saved.syncTranscripts);
    stoppedCapture = saved.stoppedCapture;
    if (syncSession && stoppedCapture === syncSession.captureStartedAt) {
      endedCaptureStartedAt = stoppedCapture;
    }
  }

  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area === "session" && changes.token) checkSharedToken(changes.token.newValue);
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
      stoppedCapture = view.startedAt;
      change.stoppedCapture = stoppedCapture;
      if (syncSession?.captureStartedAt === stoppedCapture) {
        syncSession.unsent = unsentEvents();
        syncSession.syncTranscripts = false;
        clearPendingTurns();
        captureDuration(view);
        endedCaptureStartedAt = stoppedCapture;
        saveSyncSession();
      }
    }
    persist(change);
  }

  syncTranscriptsInput?.addEventListener("change", () => {
    const checked = Boolean(syncTranscriptsInput.checked);
    if (syncSession) {
      if (!checked) {
        syncSession.syncTranscripts = false;
        clearPendingTurns();
        saveSyncSession();
      }
      persist({syncTranscripts: checked});
      renderSync();
      return;
    }
    persist({syncTranscripts: checked});
    renderSync();
  });

  syncEnabledInput.addEventListener("change", () => {
    const view = getView();
    // Switching off mid-call completes this call's session, and it cannot be resumed: ask first.
    if (!syncEnabledInput.checked && syncSession && view.status === "active"
        && !confirmedTwice("stop-sync", "Untick again within 5 s to stop syncing this call. Its session is "
          + "ended and cannot be resumed. Sync stays off until you enable it again for a future call.")) {
      syncEnabledInput.checked = true;
      return;
    }
    if (syncEnabledInput.checked) persist({syncEnabled: true});
    else stopCurrentSync({syncEnabled: false});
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
    if (!confirmedTwice("discard", "Click again within 5 s to permanently lose unsent windows. "
        + "You or an admin may need to end the call in Call Sessions.")) return;
    const pending = syncSession;
    await enqueueSync(async () => {
      if (syncClient.token) return;
      await refreshCall();
      if (!syncSession || syncSession.captureStartedAt !== pending.captureStartedAt
          || syncSession.id !== pending.id || syncSession.agentId !== pending.agentId
          || syncSession.baseUrl !== pending.baseUrl) {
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
    const liveCall = syncSession && getView().status === "active";
    if (!confirmedTwice("sign-out", "Click again within 5 s to sign out everywhere. This also signs out "
        + (liveCall ? "the dashboard and ends this call's sync; it cannot be resumed." : "the dashboard."))) return;
    reserveCurrentCall();  // a new call may still be waiting in the sync queue
    stopCurrentSync();
    // Finish the current call's session first (it needs the token), then revoke the token.
    syncAuthBtn.textContent = "Signing out…";
    syncAuthStatus.textContent = "Finishing this call's sync, then signing out…";
    let logoutUnreachable = false;
    await enqueueSync(async () => {
      if (syncSession?.id && await uploadPending()) await finishSyncSession();
      await syncClient.logout().catch(error => { logoutUnreachable = error.retryable; });
    });
    clearPendingTurns();
    await forgetSignIn(signingOutToken);
    if (logoutUnreachable || syncSession) {
      const logoutNote = logoutUnreachable
        ? "Signed out here. The server could not be reached to revoke other sign-ins."
        : "Signed out.";
      syncProblem = {
        badge: "attention",
        note: logoutNote + (syncSession ? " This call may still be open. Log in again to finish syncing." : ""),
      };
    } else if (syncProblem?.badge !== "attention") {
      syncProblem = null;  // keep a refusal note ("The server stopped this call's sync: …")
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
    renderSync();
    syncAuthBtn.textContent = "Logging in…";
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
      await refreshCall();
      if (!matchesPendingCall(user)) {
        clearPendingTurns();
        syncProblem = {badge: "attention", note: PENDING_LOGIN_NOTE};
        return;
      }
      syncClient.tokenUrl = loginClient.tokenUrl;
      syncClient.token = token;
      syncUser = user;
      syncProblem = null;
      await persist({baseUrl: syncClient.baseUrl, tokenUrl: syncClient.tokenUrl, email, token, user});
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
      saveSyncSession();
    }
  }

  return {requestSync, onCaptureChange};
}
