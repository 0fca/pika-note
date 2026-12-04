# ![](https://me.lukas-bownik.net/img/logos/pikacloud_note.svg)
Pika Note SPA application written in Vue.js with Fetch API.

## Main purpose

The main purpose for PikaNote is to be a note application for PikaCloud. I use it myself for leaving there notes or some download links, but in a feature generating a permadownload link in PikaCore will also cause creating a note in PikaNote with information about link and the name of resource.

## Feature list

PikaNote has the following features at the moment:
- [x] It is able to create a note and edit to existing note,
- [x] Note are dynamically formatted from MD to visual form,
- [x] It allows clicking links while viewning saved note.

## TODO

PikaNote will be extended by following features:
- User will be allow to create a permalink and place a note in PikaNote,
- Direct links to notes,
- Notes will be sortable by name, keywords contained in content text, date,
- Notes list will be presented as "endless scroll list".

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
