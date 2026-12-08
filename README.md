# ![](https://me.lukas-bownik.net/img/logos/pikacloud_note.svg)
Pika Note SPA application written in Vue.js with Fetch API.

## Main purpose

The main purpose for PikaNote is to be a note application for PikaCloud. I use it myself for leaving there notes or some download links, but in a feature generating a permadownload link in PikaCore will also cause creating a note in PikaNote with information about link and the name of resource.

## Feature list

PikaNote has the following features at the moment:
- [x] It is able to create a note and edit to existing note,
- [x] Note are dynamically formatted from MD to visual form,
- [x] It allows clicking links while viewning saved note.

## PDF exports and local snapshots

Use the editor tools menu or Ctrl+P (also Cmd+P) to export a saved note or sheet.
Save drafts and pending edits first; export does not save them. Download is the
default. Alternatively store the PDF in the source note's Pika Core bucket, with
an optional attachment. Masked saved fields require explicit consent to export
their real values as plaintext. Close the dialog to cancel. Failed operations
are retried only explicitly; an attachment-pending result retries attachment to
the already stored file. Temporary exports expire on the API (15 minutes by default).
PDF data is never added to browser note snapshots.

Open-note snapshots live in a session-scoped RAM cache (L1), including masked and
encrypted notes. Switching between open pinned tabs reuses the snapshot without
refreshing it. Closing, replacement, bucket reset and inactivity evict the session
and its RAM snapshot; logout and deletion retain hard invalidation. Only unmasked
notes in explicitly unencrypted buckets may enter localStorage (L2), with a 24-hour
TTL. Masking or an encryption-policy change purges persistent data immediately.
Startup and cache reads reject expired, masked, encrypted, unknown and malformed
snapshots. Unchanged snapshot reuse does not renew the TTL. Reload explicitly
invalidates both levels. Local cache cleanup is not physical memory erasure or
cross-browser-tab coordination. Editor ownership and save-lifecycle refactoring
are deliberately deferred; no PR #28 navigation guards or transition orchestration
are included.

## Localization

The UI supports English, Polish and Ukrainian. The first supported browser language
is used (regional variants are accepted), with English as the fallback; there is no
language selector. Vue templates use `$t` and `$d`; imperative code imports `t` and
`formatDate` from `@/i18n`. `formatDate` returns `null` for absent or invalid dates.

Add semantic keys to `src/i18n/messages.mjs`, supplying English, Polish and Ukrainian
in that order. Use named parameters and plural messages for counts. Keep user/server
content, protocol values, filenames and serialized sheet headers unchanged.
Spreadsheet labels use its `localized-label` hook; MediumEditor uses button options
and extensions. The build embeds the updating-page subset in `updating.html`, so
that page translates before redirecting without another network request.

Run localization and regression tests with `node --test src/services/__tests__/*.test.mjs`.

## Deployment updates

Pass a unique CI build number with `docker build --build-arg BUILD_NUMBER="$CI_BUILD_NUMBER"`.
Existing `MAJOR`, `MINOR`, and `BUILD` arguments still set the displayed package version
and provide the fallback build identity. Use a different build number for every deployment.
Local production builds generate a unique identity automatically.

The build embeds its identity in JavaScript and emits `build-version.<hash>.json` beside
`index.html`. An uncached `build-version.json` pointer discovers the current hashed file.
Both requests use fresh query strings and `cache: no-store`; nginx also prevents caching
the manifests, HTML entry point, and standalone `updating.html` screen. Deploy these
files and the matching hashed JavaScript assets together; CDNs must honor these headers.

Production clients check at startup, on return to a visible tab, and every five minutes.
Users can defer a build for the current page session; a different build prompts again.
Updating is disabled while edits are unsaved or a save is in progress. The standalone
updating screen preserves the current route and loads a cache-busted entry point.
If the loaded bundle still differs, the app requests Ctrl+F5 or Ctrl+Shift+R instead
of looping. Browsers do not provide JavaScript with a literal hard-refresh API;
this flow uses uncached navigation and content-hashed assets instead.

## Automatic NoteAsk index synchronization

The workspace schedules POST /notes/index/sync after a successful authenticated notes-list load. It processes only the current bucket, sequentially, with server-provided cooldown between batches. Changing bucket, logout or workspace unmount cancels the loop and the in-flight request. It pauses while the document is hidden, stops after completion or disabled/excluded responses, and bounds retries on transient failures. The request uses same-origin application credentials (cross-origin cookies included for the configured API) without automatic session refresh or user-activity notification, so maintenance cannot reset the dynamic-tab inactivity timer. The server owns the emergency switch; no new frontend configuration. The administrative indexing UI in Pika Core is deferred.
