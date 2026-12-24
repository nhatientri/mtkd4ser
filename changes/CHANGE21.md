# Change Summary (CHANGE 21): Review fixes for the QA platform and the extension

Fixes from a multi-reviewer pass (UX, simplicity, edge cases, security) over `backend/`, `dashboard/`, `chrome-extension/` and the CLI sync. No new features, no API or database schema change.

## Security and privacy

- **CSV export:** `csv_safe` (`backend/app/routers/qa.py`) now also neutralises a formula character after `;`, tab or a line break. Quoting every field did not protect readers that split on `;` (fr/vi locales): quotes only protect a field when they follow the delimiter that reader uses. The old test asserted the opposite.
- **CLI sync:** plain `http://` (only allowed to this machine) is never sent through `$http_proxy`, which would have received the password and token in clear text. An https proxy still works.
- Logged database errors no longer include statement parameters (transcript text, password hashes).
- `npm run vendor` stops if the installed `onnxruntime-web` is not the pinned version.

## Extension

- **A failed Start no longer wipes the finished call.** The panel and `offscreen.js` keep its timeline, transcript and exports and show the error next to them. A pending sync of a call that has already stopped goes on instead of waiting for the next successful Start.
- After a call the panel says why it stopped, not "Updates about every 2 seconds". Errors have their own live region, and the emotion headline is only rewritten when it changes.
- A window that fails (timeout, server busy, prediction error) is recorded as `skipped`. Before, it was missing from the timeline, the CSV and the synced session.

## Dashboard

- Timeline chart: a speech window between two gaps gets a dot (a line alone draws nothing there), and `skipped` windows no longer count as gaps.
- The live alert banner stays on screen while scrolling. An acknowledge error no longer carries over to the next alert.
- The transcript reloads on Refresh and when the call ends (emotions are aligned at read time), and failed loads have a Retry button. The Alerts page reloads after an acknowledgement even without the live connection, and a failed filter change no longer leaves the other filter's rows.
- Contrast of small text and buttons raised to at least 4.5:1 where it was below.

## Other

- `predict_video.py` checks its output paths before the analysis and the sync.
- NUL characters in request bodies give a 422 naming the field, not a PostgreSQL 500.
- Simplified without changing behaviour: one `spanFromFrames` for both speech gates, transcription settings validated only in `offscreen.js`, shared `appendNew`/`saveBlob` in the dashboard, and unused code removed.

## Second pass

- **Transcript opt-out:** stopping sync (or signing out) while transcript batches are being sent now stops the batches that follow, and a stop in one panel also drops the turns another panel still holds.
- `/ws/alerts` refuses browser origins that are not in `CORS_ORIGINS`. Rejected settings no longer print their value at startup, and startup says so when `ADMIN_EMAIL` belongs to a disabled or non-admin account and no admin is left.
- Extension: Stop keeps the call on screen if the capture document had crashed, shows "Finalizing…" at once, and waits for the agent's last words after an unplugged microphone. Unticking sync during a live call always asks first, and the status line no longer suggests an ended sync can be resumed.
- Dashboard: "Load more" errors appear next to the button, calls without analysed speech show "—" instead of 0%, the sidebar stays in view, live pages keep updating when an answer takes longer than 5 s, supervisors also poll for alerts every 60 s, and a sign-out that could not reach the server says so. API answers are not kept in the browser cache.

## Third pass

- **A missed call is reported.** The extension keeps one pending call, so a call that starts and ends while an earlier one still waits is never synced. The panel used to say its windows "will be retried", then went back to "Signed in". It now warns during the call and, after it, says it was not synced and should be exported.
- **Transcript alignment has a work limit.** Thousands of windows over the same moment (only a script can send them) made one transcript read take minutes. Only the requested page is aligned now, and it stops after `MAX_ALIGN_CHECKS` comparisons.
- The transcript opt-in is cleared when a different agent signs in on the same Chrome profile. A create answer lost halfway is retried with the same key instead of ending the call's sync.
- Dashboard: silence longer than 6 s in a command-line session is a gap in the chart, such a session shows "Uploaded" instead of upload times as call times, a password mismatch shows in the reset form, and QA notes keep their line breaks. In the CSV, the shares of a call without analysed speech are empty, not 0.
- Names and titles of only spaces are refused, and `predict_video.py` refuses an output path that is a folder or not writable before it starts.
- Confirmations of irreversible sync actions stay for 15 s instead of 5 s.

## Fourth pass

- **Reopening the panel mid-call can no longer end the call's sync.** Until its first state reply the panel held an "idle" placeholder, so a transcript line (or a sync setting changed in another panel) arriving first made it complete the live session for good. The placeholder is now `loading`, which sync waits for.
- **The dashboard works on a narrow screen.** The sidebar sat beside the page at a fixed 256 px, which left 16 px of content at 400% zoom. Below 768 px it is now above the page.
- Signing in clears another agent's transcript opt-in before the new token is stored, and says so. The microphone is released when agent transcription ends by itself. A call whose sync was stopped offline is completed without the whole call's duration.
- Dashboard requests time out after 30 s (the CSV export after 180 s), so a half-open connection shows as "Live updates paused". A review whose answer was lost asks the reviewer to check the list first, and a saved one says "Review saved." The "server unreachable" page has a Sign out button. A call uploaded after an outage shows "Uploaded", like a command-line file. Chart values can be read without a mouse.
- `csv_safe` takes linear time on long runs of line breaks.

## Fifth pass

- **A call survives Chrome quitting even if it never reached the server.** Unsent windows were written to disk only after the server had accepted the session. With the server down from the start of a call, or the sign-in lost during it, a browser restart left an empty or shortened call that was then completed without a warning. The panel now saves the windows and the duration before it tries to create the session, and while signed out. A signed-out panel only adds to the stored call, so it cannot undo what another panel did.
- **The panel no longer tells an agent to do something that erases the transcript.** When a recognition ended by itself the note said "Restart the analysis", and a new start clears the call. It now says to stop and export first.
- Signing in as another agent also clears the session title, which may name the previous agent's customer. Notes say that unsent windows are retried only while the panel is open, and "Uncertain" is explained as close *or just changed* scores. Allowing the microphone in Chrome's site settings fills the device list without a reload.
- Dashboard: a failed "Load more" in the transcript is reported next to the button, the transcript export says "Uploaded" where the page does, the emotion chart says "No analysed speech yet" instead of four 0% bars, and chart text is dark enough to read.
- A value PostgreSQL cannot store (a NUL in a path id, a huge `offset`) gets 422 instead of 500. `ADMIN_PASSWORD` longer than the login form accepts is refused at startup. The CLI no longer says a refused session "could not be confirmed".

## Sixth pass

- **A finished call cannot come back from another panel.** With two panels open, one that had been signed out mid-call kept its own copy of the call. When the next call started, or sync was unticked there, it wrote that copy back to disk, after the other panel had completed the call. The next agent on that profile was then signed out ("A call is waiting to sync") and their calls were not synced. A signed-out panel now only merges into a call that is still stored, and a signed-in one checks that the call was not already finished elsewhere before completing it.
- A typed session title is cleared however its call's sync ends, so it cannot name the next customer's call. The sign-out progress stays visible while the panel redraws. The transcription badge says "2-way selected", not "Ready", because the speech pack and the microphone are only checked at Start.
- Request bodies under `/api/auth/` are limited to 64 KB: 2 MB of made-up fields from an anonymous client held up the server for most of a second. `csv_safe` also guards a formula that follows leading spaces.
- Dashboard: signing out from the "server unreachable" page no longer leaves the previous user's page to the next one. The alert list cannot show the rows of the other filter after a failed load. The Retry button and the legend text are shared components.

## Seventh pass

- **Stopping sync while signed out now holds after the panel is reopened.** The stop was saved, but a reopened panel did not connect it to the pending call. It took the windows recorded after the stop for unsent ones and uploaded them at the next sign-in. (The fifth pass, which saves windows while signed out, made this possible.)
- The transcript opt-in can be withdrawn between calls while an earlier call still waits to sync; before, the box stayed locked and the next call could upload its transcript. Withdrawing also covers the waiting call's unsent turns, in every open panel.
- The sync code was also run through random sequences on two panels (two agents, outages, revoked sign-ins, stops, reopened panels): 615 runs without a window or turn uploaded against the agent's choice, lost, or left pending. The same script finds the bug above in the code before this pass.
- Dashboard: a live alert opens its call in a new tab, so a half-written review is not lost. After an account is created the role goes back to "agent". When the server does not answer a password or admin change, the page says that it may have been saved. A call without analysed speech says so instead of showing empty axes, the overview shows when it was loaded, and the call list says "Uploaded" where the call page does.
- The documented start command turns off uvicorn's access log, which recorded transcript search text. The panel's export note says that a new analysis clears the call.

## Eighth pass

- **A slow server can no longer let a mid-call transcript opt-in through.** The opt-in box locks when a call starts, but the redraw that locks it waited for the sync queue. While a request for an earlier call hung, the box stayed open, and ticking it uploaded what had already been said in the new call. The tick is now refused by the state of the call, not by the look of the box.
- **A stop in one panel no longer loses windows held by another.** If a request was still running in the second panel and the first was then closed, the windows recorded in between were never uploaded. The second panel now keeps them as soon as it hears of the stop.
- Both were found by running the random two-panel sequences of the seventh pass against a slow and a hanging server. That pass had used an almost instant one, so its "615 runs" did not cover clicks made while a request was waiting.
- A disabled demo account that still has its public password cannot be enabled until the password is reset (when `SEED_DEMO_DATA` is off).
- `predict_video.py` also refuses an existing read-only output file before the analysis and the sync.
- Dashboard: the review form says that the agent can read the notes, and its status goes back to "Reviewed" after a review is saved. Each page names its browser tab, since alerts open calls in new ones. The alert banner no longer says "Live" for an uploaded call, and the "server unreachable" and "signed out" messages name the other likely causes.
- Extension: "No speech" and "Skipped" cells in the timeline have at least 3:1 contrast, and a signed-out panel speaks only for itself.

## Ninth pass: several panels share one pending call

- **An out-of-date panel can no longer overwrite the pending call.** Each open panel kept its own copy of the call and wrote the whole of it to storage. After an outage, a panel that still held call 1 (finished by the other panel) replaced the stored call 2 with it, reset the record of finished calls, and then said "The server stopped this call's sync" about a call that was fully synced.
- All saves now go through `saveCall()`: under a short Web Lock (`navigator.locks`, never held during a request) it reads the stored call, merges it with the panel's copy and writes the result. Sent and unsent windows are combined, a known session id or duration is kept, and a transcript opt-in can only be withdrawn. A call that another panel has finished or discarded is dropped, never written back. A panel also checks this after a refusal, since two panels often retry together.
- This replaces the separate save paths for signed-in and signed-out panels. A signed-out panel now also keeps the windows of a call that another panel had started and left.
- `tests/sidepanel-sync.test.mjs` can open two panels over one storage. The same outage was run with two panel pages in headless Chrome 159 (fake server, no audio): the old code overwrote call 2 and showed the false message, the new code did neither. In the random sequences, a run that lost a window in 37 of 40 replays now loses none.
- Still possible: a window recorded in the same millisecond or two as a stop in another panel, before Chrome has told this one. Windows arrive every 2 s.

## Tenth pass

- **Setting the computer's clock back no longer stops syncing.** The ninth pass decided which call was newer by comparing start times. After the clock was corrected backwards, every new call looked older than the last finished one: it was never sent, the panel said it was being synced, and it kept re-reading storage without a pause. A panel now remembers that its call was stored; if that copy is gone or replaced, another panel has ended the call. No times are compared.
- **A double-click no longer confirms an action that cannot be undone.** Stopping a call's sync, signing out everywhere and discarding a pending call ask for a second click. That click now counts only after a second, so the question can be read.
- **A double-click on Stop no longer starts a new analysis,** which cleared the call that had just ended. Start and Stop are one button; it is held for a second after it changes meaning.
- The transcript opt-in is also refused while Start is waiting for its answer, when the call may already be listening. A title or language set in one open panel applies whichever panel creates the call, and a signed-out panel drops a call as soon as another panel has finished it. After a lost sign-in the panel says that the last call stays on screen until the next Start.
- Dashboard: a failed Refresh keeps the rows on screen when the filters have not changed. "Average Emotion Share per Call" is named for what it is, the "Escalated" review status says that it flags the call for good, a user without calls reads "No calls yet.", and a CSV download that is cut off gives a readable message.
- The extension tests take 4 s instead of 18 s: the panel's long timers no longer keep the finished tests waiting.

## Eleventh pass

- **Logging in no longer mixes up two calls.** Signing in reloads the stored call, and did so while an older request could still be running. With two panels open, the late answer for call 1 was then credited to call 2: windows with the same times were never uploaded, or call 2's session was closed. The reload now waits its turn in the sync queue, so logging in can take as long as that request (at most 15 s each).
- A 200 answer that is not JSON (a proxy's maintenance page) no longer counts as an acknowledgement; the windows are sent again.
- Signing out during a call always says that the call can then no longer be synced, also when sync is off.
- The toolbar badge no longer keeps the last emotion while the model is failing.
- `predict_video.py` reports a missing model or input file before the password prompt, and an unreadable file without a traceback.
- Dashboard: the browser tab says "Call" instead of the call's title, which may name a customer and would stay in the browser history after sign-out. A long title without spaces wraps. The backend README says when `started_at_utc` in the CSV is an upload time.

## Twelfth pass

Sign-in and sign-out on a Chrome profile that several people use:

- **A transcript opt-in belongs to the agent who gave it.** It can be ticked only while signed in (withdrawing it is always possible between calls). An opt-in whose owner is unknown is cleared at the next sign-in, like one from another agent. Before, the first agent to sign in on a profile inherited whatever was ticked, and their transcripts could be uploaded without their consent.
- **Closing the panel during a slow sign-out leaves nobody signed in.** The sign-in shared by the panels is erased as soon as sign-out is confirmed; the panel keeps the token in memory only to finish the call and to sign out on the server. Closed before that, other devices and the dashboard stay signed in, so the panel asks to be kept open.
- **A call is never sent with another agent's account.** The owner of the waiting call is checked before every sync. Before, it was checked only when the call was loaded, so a call stored by another panel during a sign-in was refused by the server and lost.
- When two panels finish the same call at once, the slower one no longer says "The server stopped this call's sync": it checks first whether any window is missing.

## Thirteenth pass

- **A call started while the panel is still signing out is not sent with the old account.** On a slow server the panel could upload a call that began after sign-out was confirmed, perhaps the next agent's, and then close it mid-call. The sign-out now only finishes the call it was confirmed with. The transcript opt-in is locked meanwhile.
- **An older note no longer hides that a call is not recorded.** With sync off or signed out, no request is sent, so a note such as "Transcript sync was turned off" stayed for the whole next call and replaced "Sync is off, so this call is not recorded". Both are now shown, and a refusal names the call it is about by its start time.
- **The default title of a URL leaves out its credentials.** `predict_video.py "https://…/0042.wav?token=…" --sync-url …` sent the whole query string to the server as the session title, visible to supervisors and in the CSV export.
- **A full disk no longer makes the panel repeat a finished call without end.** When the write that removes a finished call failed, the panel read it back and completed it again, and the next call was never synced. A panel now remembers the last call it dropped.
- **Withdrawing the transcript opt-in, or stopping sync, counts even when it cannot be saved.** It then applies in that panel, which says so, and is written again every 10 s. Other open panels learn of it only once it is saved.
- A repeated sign-in error is read out again by screen readers, and a speech pack that is already downloading no longer asks for a click. Dashboard: Refresh on a call page shows its progress, the acknowledge error in the red banner wraps, and the dash for "no emotion" has enough contrast. The backend README says to keep transcript search text out of a reverse proxy's access log.

## Fourteenth pass

What a full disk (failed `chrome.storage.local` writes) could still undo:

- A stop or transcript withdrawal that could not be saved is now also written again while the panel is signed out.
- **Logging in no longer replaces the panel's copy of a call with an older stored one.** After a failed write, the panel's own copy, which already contains the stored one, stays in use. Before, a login could undo a withdrawal or a stop, and lose windows held only in memory.
- A finished call whose removal could not be written is removed later. Left in storage, it would have kept another agent from signing in on that profile until it was discarded.
- Dashboard: resetting the password of a disabled account says that it is still disabled, and long call titles wrap in the alert list and the red banner.
- The fake storage in `sidepanel-sync.test.mjs` copies what it stores, as Chrome does. Shared objects could make an unsaved window look saved.

## Fifteenth pass

- **A half-saved transcript withdrawal still counts.** The withdrawal is written twice: as a setting and in the pending call. If only the second write failed, or Chrome quit between them, a reopened panel took the call's old opt-in and uploaded its transcript. `readConsent()` now applies the setting to the pending call before every upload.
- Signing in as another agent clears the opt-in and records the new owner in one write. With two writes, one failure could later pass an opt-in back to the previous agent.
- An expired sign-in withdraws an open "Click again to sign out" question. Before, it hid "You were signed out" for up to 15 s, and the second click seemed to do nothing.

## After the review: Start no longer waits for the microphone

Found while testing in real Chrome 159. `start()` waited for the microphone request, and `background.js` handles Stop and "state" only after Start has replied. A request that nobody answered (for example an open macOS permission question) therefore left the panel on "Starting analysis…" with its button disabled, while the tab was already being captured.

- `start()` now waits at most 2 s for the transcription channels (`CHANNEL_START_TIMEOUT_MS`), then the call goes on. `startTranscription()` holds the channel code, moved but otherwise unchanged.
- The panel says that the agent's transcription is still starting. If the microphone is allowed later, the agent joins the running call. If that happens after Stop, the microphone is released at once.
- Chrome itself refuses a request without a stored permission in about 0.2 s, so this needs an unusual delay to show.
