# Business Rules

This document defines the core business rules. These rules MUST be respected in all implementations unless explicitly approved otherwise.

---

## Documentation Guidelines

When a new business rule is mentioned:

1. Add it to this document immediately
2. Use a concise format (single line or brief paragraph)
3. Maintain precision - do not lose important details for brevity
4. Include rationale where it adds clarity

---

## Authentication

- The device token is stored in Obsidian's SecretStorage (device-local, works on desktop and mobile). `PluginSettings` holds only the secret NAME (`deviceTokenSecretName`, `''` = not paired). Token values MUST NEVER be written to `data.json` or `PluginSettings` (the settings object is written to the debug log and pasted into bug reports)
- The user token is memory-only, regenerated from the device token
- Legacy plaintext `tokens` in `data.json` (≤ 2.3) is a read-only bootstrap source: on load, any device whose secret storage lacks the token copies it in (idempotent), so every synced device stays connected with zero action. It is removed 60 days after the first migration (`legacySecretMigratedAt`), when the device re-pairs, when the secret name changes, on disconnect, or via the settings button. Deleting it on the first device to migrate would log out every other device (user requirement, 2026-10-03)
- A first pairing/migration never overwrites a different secret already using the default name; it picks a suffixed name
- Paired (name set) but no token in this device's secret storage and no plaintext copy: shown as "paired, but not on this device" (status row, panel, one Notice on load), never an error; the user connects once on that device. Nothing is regenerated silently
- Disconnect clears this device's secret (set to `''`, no delete API), the plaintext copy and the name: every synced device is signed out, as before
- Every `data.json` write goes through `plugin.persistData()` / `updateSettings()`, which merge into the last known contents and serialize writes — `saveData` replaces the whole file
- Desktop installs that predate `data.json` storage keep their tokens in `~/.remarkable-sync/token.json`; that file is imported into secret storage once per vault on first read and is deliberately never deleted automatically (it is machine-global and shared by every vault on the machine). Users remove it explicitly from the settings tab
- The legacy file is consulted at most once per vault, tracked via the `legacyTokensImported` key in `data.json` — otherwise disconnecting would be undone by a re-import on the next read
- Device tokens are long-lived; user tokens expire after 24h and auto-refresh using the device token
- All HTTP requests use Obsidian's `requestUrl` for plugin compliance and CORS handling
- Users authenticate via a one-time code from `my.remarkable.com/device/desktop/connect` (official) or the rmfakecloud web interface
- Plugin load must never fail because of stored token contents: malformed tokens (in `data.json` or in the legacy file) are treated as disconnected, validated on read

## Document Processing

- A page is skipped only when it has no ink, no text highlight, no typed text and no placed image; testing for strokes alone silently dropped pages written entirely on a keyboard, and later pages holding only a capture
- The plugin supports .rm v6 binary format for stroke data, including the image info (`0x0e`) and image placement (`0x0f`) blocks used by placed images (firmware 3.27+, whether dragged in from the desktop app or made with the 3.28 capture tool)
- Placed images are stored by the device beside their page (`<documentId>/<pageId>/<fileName>`). The placement names the file but not the folder, so the folder is what ties an asset to a page. Asset collection MUST NOT filter by file extension: the .rm file is the authorization, since assets resolve by the exact name the page declared, and an extension allowlist silently drops any format not on it
- Placed images are drawn beneath strokes, so handwriting annotating an image stays on top, and they count toward the page's canvas bounds the same way strokes do
- A .rm block that fails to parse costs that block only. The block length restores the stream, so parsing continues with the next block; a page's remaining content is never discarded because one block was unreadable
- A page that renders nothing MUST NOT be written. Whether an image decodes is only knowable at the draw call, so a page whose only content failed to draw returns no image and counts as a failed page rather than a blank one saved as a success. A page carrying typed text or highlights keeps its blank ink layer, which is correct for it
- An image placement rectangle beyond a generous multiple of the page size is treated as a misparse and ignored, so a bad placement degrades to a page without its capture rather than an allocation that freezes the UI or drops the page
- CRDT text data is parsed: keyboard-typed text is ordered from the sequence and written into a note as text, never drawn into the page image, so it stays searchable and linkable. Handwriting is stroke data and is never converted
- Page templates are drawn only when `renderTemplates` is on (default off, #64), directly on the white canvas, under images and ink. Without it output stays byte for byte what it was: turning a default on would rewrite every synced page
- A template is never content: it does not make a blank page worth saving, and it does not hide that nothing else could be drawn
- A template that is missing, unreadable, broken or too large for the canvas of a device MUST NOT cost the page: it is saved on white, with a `Warning:` for the command line every time and a Notice once per template per session
- reMarkable's built-in templates are copyrighted and MUST NOT be in the repository or the bundle, test fixtures included. They come from `templateFolder`, where the user puts them. Templates that are entries of the cloud (Methods, custom) are downloaded by their id
- A template name comes from the document, so it is compared with the names of the files in `templateFolder` and never made into a path
- Expressions in a `.template` file are parsed by the plugin, never evaluated as code, and a layout stops after a fixed amount of work (cells, shapes, path points, letters and the length of expressions together): a template can come from anyone
- With a template the canvas is at least the sheet recorded in the page file (`0x0d` block), since `customZoomPageWidth/Height` in `.content` is wrong for some Paper Pro documents. Without one the minimum stays 1404 × 1872
- A page of an imported document has no template: its background is the document, and page images never carry the source (ADR 0003). A page inserted on the device does have one
- Text ordering happens per **position**, not per item: each item is expanded into one unit per position it claims (counted in code points, not UTF-16 units) before the topological sort. An insertion into the middle of a run anchors both its `leftId` and `rightId` inside the same item, which whole-item ordering read as a cycle and dropped the page's entire text
- An anchor naming a position that does not exist adds no ordering constraint; the unit still sorts by id. Only a genuine cycle (which a well-formed file cannot produce) abandons the page's text

## Sync

- Sync state persists across sessions (stored in plugin data alongside settings)
- A notebook needs syncing when the cloud's CURRENT `lastModified` is greater than the `lastModifiedCloud` recorded at its last sync. Both sides are cloud timestamps: the local clock never takes part, so clock skew cannot affect the decision. `lastSyncedAt` is display only
- A cloud `lastModified` that is not a plain integer is treated as unknown, and an already-synced notebook is left alone rather than re-downloaded on every pass. The listing logs a warning the first time it meets one in a session
- "Sync all" only processes notebooks with `needs-sync` or `never-synced` status
- Sync state is cleared when user disconnects from reMarkable cloud
- Users can sync individual notebooks, multiple selected notebooks, or all notebooks at once
- Sync-state entries are pruned ONLY for ids known to be absent from the cloud index (`syncIdsToKeep`): a complete listing keeps what it listed; a partial listing keeps what it listed plus its `unreadableIds`; a listing whose unreadable ids are unknown (failed, or root index lines rejected) never prunes. An unreachable cloud returns no notebooks, and reading that as "every notebook was deleted" erases the sync store and forces a full re-download. Before 2.3, any partial listing blocked pruning, so one notebook the cloud never serves blocked it forever (changed with the user's approval, 2026-10-01). Generated vault files are never deleted automatically
- A cloud listing reports failure separately from emptiness. "No notebooks" and "could not reach the cloud" are distinct outcomes and must never collapse into the same empty value
- Cloud requests run through a bounded pool (`CLOUD_REQUEST_CONCURRENCY`, 6) for listings and downloads. Mapping every entry into one `Promise.allSettled` fired two requests per document and folder at once
- Transient failures (429, 5xx, network errors) are retried up to `MAX_REQUEST_ATTEMPTS` (4) times, honouring `Retry-After` (seconds or HTTP date) and otherwise with exponential backoff from 1 s; every wait is capped at 30 s. Other 4xx are terminal and never retried
- One failure budget (`RequestBudget`) is shared by every request of a listing or a download. The operation stops making requests after `MAX_CONSECUTIVE_FAILED_REQUESTS` (3) requests in a row failed after all their retries (an answered request resets the count), when a `Retry-After` exceeds the 30 s cap, when the plugin unloads, and for listings only after `LISTING_DEADLINE_MS` (10 min); downloads have no deadline. Stopping ends every pending backoff wait. A stopped listing is incomplete (the entries it never reached count as unreadable, so pruning keeps them) and reports the stop reason; a stopped download fails
- A root index with any line the parser rejects yields an incomplete listing with unknown unreadable ids: the rejected line is an entry that cannot be named, and pruning would read it as deleted
- After a partial refresh the panel keeps the last known entry of every notebook the listing could not read (its `unreadableIds`; every absent one when those are unknown). Kept entries are STALE: shown greyed out, never synced (row, Sync all, Sync selected), since their folder or trash state may be out of date. After a failed refresh every shown entry is stale
- A partial refresh reporting the same message and the same unreadable ids as the previous one (`unreadableKey`) shows a muted one-line note instead of the error banner: one notebook the cloud never serves must not keep an alarm up for good. A failed refresh resets the comparison
- A document index with any line the parser rejects fails the download: the line is a file that cannot be named
- Index headers are the schema version line, then a count line (schema 3) or an info line `0:{. or docId}:{count}:{size}` (schema 4). The info line names no file and is never an entry: read as one, it is a blob with hash `0` the cloud refuses (HTTP 400), which made every listing incomplete and every download fail in 2.2.0 (#44, #45)
- A sync (row, Sync all, Sync selected) resolves each notebook's CURRENT entry from the panel list when its turn comes, by id; a notebook gone or stale by then is skipped. A summary captured before a refresh is never synced
- "Reconnect" is asked only when there is no connection or the token endpoint refuses the device token (401/403). An unreachable token endpoint (offline, 5xx, 429) reports a transient failure, never a reconnect
- A failed download says why (authentication, budget stop reason, notebook gone), not a bare failure
- Entry metadata is cached in memory by the entry's index hash, which changes whenever the entry changes; an unchanged entry is never re-fetched within a session. So is an entry whose content is unusable (no `.metadata` in its index, or metadata that is not JSON): the same hash fails the same way, so it stays unreadable without new requests until it changes. A failed request is never cached
- A write path is never derived from an incomplete parent chain. If a folder in a notebook's chain is in the index but its metadata could not be read, the notebook is withheld from the listing (which is then incomplete) rather than written to a shortened path in the wrong vault folder. A parent genuinely absent from the index (or deleted) still ends the chain early
- A document download with any blob missing after retries fails as a whole. Processing the rest would mark the notebook synced with pages silently absent, and nothing would retry them. Files are counted by id (an id listed twice in the index is one file, not a missing one)
- Automatic background sync is opt-in (default off); the interval is clamped to 5–240 minutes (default 30); runs are skipped while disconnected or when a previous run is still in progress; timers are registered via `registerInterval` so they are cleaned up on unload
- Automatic sync backs off per notebook: after its k-th consecutive failure a notebook is skipped for 2^(k-1) runs, capped at `MAX_AUTO_SYNC_BACKOFF_RUNS` (16). A success or a new cloud `lastModified` resets it. The second consecutive failure shows one notice per notebook per session, with the reason. In memory only; manual syncs (row, Sync all, Sync selected) ignore it

## Command line

- `remarkable-synchronizer:sync-notebook` syncs ONE notebook, the one whose visible name or full path (folders plus name) is exactly `name`. Same case, same spaces; only the encoding of accents (NFC/NFD) is evened out. Never a guess: nobody watches a script pick the wrong notebook
- Several matches sync nothing: the error lists the full path of each, and every listed path MUST work as input. So a notebook at the root is listed and accepted as `/Work`, since `Work` also names `Folder/Work`; a value with a leading slash is read as a path from the root first, and as a name only when no path matches. Two notebooks with the same full path cannot be told apart, and the error says so
- No match syncs nothing; near names (at most 5) are a suggestion in the error, never a target
- An entry whose name in the cloud is missing or not a text matches nothing and is never suggested; it must not stop the search for the others. The listing and the picker keep it
- A flag without a value arrives as the string `true`, so `name=true` counts as missing; a notebook called "true" is reached by its full path
- The command and the CLI share the connection check, the listing and the sync (`single-notebook-sync.ts`): no second path. A listing with an error, partial ones included, stops both
- The handler answers when the sync has ended, always with ONE line: `Synced …` (with failed pages counted) or `Error: …`. What is missing from the output adds `Warning: …`: an expected PDF that was not written (not built, not annotated, ink that matches no source page; the words of the notice), and what is only logged: pages whose file cannot be read, a PDF or EPUB document without its original, ink of some pages that the annotated copy does not have. So do pages that are in no file because `saveImages` and `savePdf` are off (for an EPUB `saveImages` alone), unless a note has their text; the text names the settings as the settings tab does. The caller sees no notice and no log, and a plain `Synced` would hide it. When no page could be rendered, the answer is `Error: …` if no file was written, and `Synced …` with a `Warning: …` that names the files if there are any (the original, the annotated copy, a note). Any other failure that left no file (no page could be read, no original in the cloud, the only PDF not built) is an `Error: …` too; settings that leave everything out are not. The sync itself counts as done either way, as everywhere else. It never throws, and the answer never carries a credential: an unexpected exception is logged, not repeated. In a reason, `[address]` stands for a whole address
- Desktop app only. A CLI registration that throws or is missing must never stop the plugin from loading

## Local Import

- .rmdoc files can be imported without a cloud connection
- Imported files are processed through the same parse → render → save pipeline as cloud-synced notebooks
- Imported notebooks use the metadata `visibleName` if available, otherwise the file name (minus `.rmdoc` extension)
- Imported files are saved under the configured target folder with no subfolder hierarchy (empty folder path)
- Imported files are not tracked in sync state (they are one-shot imports)

## Render failures

- Content pages that fail to render are never dropped silently: the pipeline counts them, the panel shows "Done — N pages failed to render" (warning color), and the completion Notice reports processed/total counts
- Failed pages are excluded from `syncedPageCount`; the notebook itself is still marked synced (a deterministic render failure would otherwise re-sync forever, especially with automatic sync)

## Panel

- Notebooks are sorted within each folder by the `panelSortOrder` setting (default: recently modified first). Folders keep their own ordering: the top-level group first, then the rest alphabetically
- An unrecognised `panelSortOrder` falls back to the default rather than breaking the list, so an old or hand-edited value is harmless
- Name comparison is case-insensitive and numeric-aware, so "Notebook 2" precedes "Notebook 10"
- Sorting by date breaks ties on name, so the order is total and the list cannot reshuffle between renders

## Output

- reMarkable folder hierarchy is preserved under the target folder
- A stored target folder is contained on load (`containVaultFolderPath`): `\` is a separator on every platform, since a vault synced to Windows would otherwise read `..\..` as an escape. A literal `\` in a Linux/macOS folder name therefore becomes nested folders; the settings field refuses `\`, so only a pre-2.2.0 or hand-edited value is affected
- Images are saved when `saveImages` is enabled
- Notebook PDF export is opt-in via `savePdf` (default false) and is independent of `saveImages`: either, both, or neither may be enabled. `savePdf` governs notebooks only; a source-backed document's PDFs are always written (below)
- A notebook PDF is written to `<targetFolder>/<folderPath>/<notebookName>.pdf`, beside the per-notebook image folder rather than inside it, so both outputs can be produced without colliding
- PDF page size is derived from the rendered image at 226 DPI, so a page whose canvas grew for scrolled content becomes a taller PDF page rather than a cropped one
- A PDF has no WebP filter: when `imageFormat` is `webp`, pages are embedded as JPEG at the configured quality while loose image files stay WebP. This is the only case where a page is rendered twice
- Generated PDFs carry no creation date, modification date, producer or file ID (`updateMetadata: false`), so re-processing an unchanged notebook produces byte-identical output
- Generated output paths are owned by the plugin. When the bytes differ, the file is REPLACED, including when the difference came from the user editing it: there is no user-modification check, so a hand-annotated generated PDF is lost on the next sync of that notebook. Documented in `docs/usage.md` under "Generated files are overwritten"; renaming a file moves it off a plugin-owned path and protects it permanently
- The write guard compares file CONTENTS, never modification times, so an external touch (another sync tool, a backup job) cannot cause a rewrite and cannot feed back into any sync decision
- Vault writes are skipped entirely when the new bytes match the existing file, for images as well as PDFs. Without this, deterministic output still bumped the mtime on every re-sync and read as a change to Obsidian Sync, Git or Dropbox — a device bumps `lastModified` for benign reasons such as opening a notebook, and automatic sync repeats that on a timer
- Blank pages and pages that failed to render are absent from an assembled PDF, so its page numbers do not necessarily match reMarkable page numbers

## Source-backed documents (imported PDFs and EPUBs)

- A document whose `content.fileType` is `pdf` or `epub` keeps its source blob; it is never discarded. Previously it was downloaded and dropped, so annotated books synced as ink floating on blank pages
- An annotation layer maps to a source page via `cPages[i].redir.value`. A `.content` format 1 file has no `cPages`: there the mapping is `redirectionPageMap[i]` for `pages[i]`, by position, and `cPages` wins when both exist. Reading only `cPages` left every format 1 layer unmapped, so no annotated copy was written (#47). Pages inserted on the device carry no `redir` (a negative or missing `redirectionPageMap` entry in format 1) and are given no source page, so their ink is never drawn onto page 0 by default. A format 1 PDF or EPUB with no `redirectionPageMap` at all (older firmware) had no inserted page: `pages[i]` maps to source page `i`. A notebook never gets a mapping
- A source-backed PDF with ink where no layer matched a source page writes the original only and shows a notice saying so. Silently writing the original alone looks like a successful sync of an untouched file
- A source-backed document always writes the original through unmodified at `<name>.pdf` (or `.epub`) and, for a PDF, an annotated copy at `<name> (annotated).pdf`, whatever `savePdf` says (ADR 0003, #55). The source is the document, and page images carry the ink only, never the source; with `savePdf` off a fresh install synced only ink floating on blank images. Page images stay governed by `saveImages`. The original is never edited in place
- Page images are never assembled into a PDF for a source-backed document: that would discard the original, which is the defect this rule exists to prevent
- Annotation coordinates map to the page at its true physical size: one rm unit is one screen pixel of the device the document was written on (`pointsPerRmUnit(screen)`), never a fit of the page width to 1872 units. x is centred on the width of the page **as displayed** — under a 90 or 270 degree `/Rotate` that is the crop box's height — and y is measured down from the displayed top. `/Rotate` is normalised into [0, 360) before use, since the specification allows negative multiples of 90
- In both renderers, highlighter ink composites with multiply regardless of its recorded alpha: a v2 highlighter records ARGB alpha 255, and drawing that normally paints an opaque bar over what it was meant to highlight. The shading marker composites normally with its own recorded alpha
- A text highlight's recorded ARGB is its colour only when the colour id is 9; a palette id (3, 4, 5, 8) carries an all-zero placeholder and is drawn in the device's highlight shade (`HIGHLIGHT_PALETTE`). Highlights and highlighter strokes are never drawn near-black (relative luminance below 0.05): that is drawn in the default highlighter yellow. Only near-black: a dark but real colour (palette grey or blue, a custom colour) is the user's choice and stays
- Annotating preserves the source document's own metadata (`updateMetadata: false`) and produces byte-identical output across runs
- A source PDF locked with an owner password only (how library databases restrict copying and printing; it opens in any reader without a prompt and the device annotates it normally) is decrypted with the empty user password and annotated like any other. This needs `@cantoo/pdf-lib`, since upstream pdf-lib 1.17.1 refuses every encrypted file (#47). A PDF that needs a real password, one too large, or one that cannot be read is reported with its own reason (never a vague "may be encrypted or too large") and the original is still written through; annotations are not burned in. An encrypted file is never annotated from an `ignoreEncryption` parse: it succeeds and then produces garbage. That parse is the first one for every source (an unencrypted file is used from it directly, so it is parsed once); for an encrypted file it only reads the trailer before the decrypting parse
- Decrypting garbles a trailer kept in a cross-reference stream (most current PDFs): `/Info` and `/ID` are lost. Both are read from the first parse and restored, so the annotated copy keeps the source's title, author and dates. The dead cross-reference streams and the encryption dictionary are removed, so no reader can rebuild `/Encrypt` from them. An encrypted source without `/ID` cannot be decrypted and is reported `unreadable`
- The annotated copy of a locked source is written unencrypted, so it no longer carries the source's copy and print restrictions. The original is written through with its lock
- `@cantoo/pdf-lib` imports bare `fflate`, whose Node entry probes `worker_threads` through `require('module')` at load time and would stop the plugin loading on mobile. `scripts/build.ts` redirects bare `fflate` to `fflate/browser` at bundle time (`BROWSER_ENTRY_PACKAGES`), resolved from the importing package so a nested copy is honoured; the bundle must contain no `require` other than an external module, and the production build fails if it does (`findUnexpectedRequires`)
- Source PDFs above 80 MB are refused rather than loaded, since the source bytes, the parsed object graph and the output are all live at once
- Text highlights (made by selecting text on the device) are `GlyphRange` items inside `SceneGlyphItemBlock` (0x03) in the `.rm` file, **not** a separate `.highlights` file. They carry the selected text, its colour and its rectangles
- Text highlights are embedded in the annotated PDF as real `/Highlight` annotations with `QuadPoints`, never as painted ink, so a reader can select, display and extract them. The selected text goes in `/Contents` as a **hex string** (`PDFHexString.fromText`): pdf-lib's `PDFString.of` does no escaping, so an unbalanced parenthesis or backslash corrupted the object and non-ASCII text was mis-decoded
- The markdown note listing a document's text highlights is opt-in via `saveHighlightsNote` (default false) and independent of `savePdf`. It only produces a file for documents that actually contain highlights
- The toggle governs the markdown note only. Text highlights are always embedded in the annotated PDF, since that is part of reproducing the document faithfully rather than an extra output
- The device strips the source PDF's line breaks, so highlighted text arrives with joins like "DeviceTrust" and "Backupservers". Only case-transition joins with at least three alphanumeric characters on each side are repaired, bounded to at most one repair per line break (rectangle count minus one). Ambiguous lowercase joins are left intact: without a dictionary "Backupservers" and "Backups ervers" are equally consistent, and corrupting real words is worse than leaving them joined
- EPUB sources are written through **under their own `.epub` extension** but never annotated: the device renders them to its own layout, so there is no page-for-page original to draw on. Writing the EPUB bytes under a `.pdf` name produced a file no reader could open

## rmfakecloud

- When rmfakecloud is enabled, both auth and sync endpoints use the same user-provided base URL
- Tokens from the official cloud are not valid on rmfakecloud (and vice versa); users must disconnect and reconnect when switching
- The rmfakecloud URL must be a valid HTTP or HTTPS URL
- When rmfakecloud is enabled but no URL is configured, the plugin falls back to the official cloud
- When rmfakecloud is enabled, network requests go to the user's self-hosted server instead of reMarkable cloud

## Privacy & Security

- No telemetry or analytics
- No data sent to third-party services other than reMarkable cloud (or rmfakecloud when enabled)
- Credentials live in device-local SecretStorage, not in the vault; only the secret name syncs with `data.json`. During the 60-day grace period the legacy plaintext copy still syncs; users must be told how to remove it early
- Node builtins (`fs`/`os`/`path`) must never be imported at the top level of any module under `src/`: the bundler hoists them into a top-level `require`, which throws on mobile and prevents the plugin from loading. Require them lazily inside a `Platform.isDesktopApp` guard
- Dependencies that ship a browser entry point must be imported through it (e.g. `fflate/browser`, not `fflate`). `scripts/build.ts` uses `target: 'node'`, so Bun otherwise resolves the Node entry and can pull top-level Node builtins into the bundle. Do not switch the build to `target: 'browser'` to fix this: Bun then silently rewrites `require('node:fs')` to an empty-object stub, which would break the legacy token import without any error
- After changing or adding a bundled dependency, check `dist/main.js` for unexpected `require(...)` calls and for `createElement("script")` / `new Worker` / `createObjectURL`, all of which the community-plugin reviewer flags
- The shipped stylesheet must never contain a global reset. A plugin's `styles.css` is injected into the whole Obsidian document, so Tailwind Preflight would restyle the entire app, not just this plugin's views. Import `tailwindcss/theme` and `tailwindcss/utilities` explicitly, never bare `tailwindcss`. Anything the plugin needs from a reset is scoped to `[class^='remarkable-']`, and never as a blanket descendant `margin`/`padding` reset: those rules are unlayered and would outrank Obsidian's own `.markdown-rendered` spacing
- Icon-only buttons must carry Obsidian's `clickable-icon` class in addition to the plugin's own classes. Obsidian's mobile stylesheet forces a touch-target padding onto every `button:not(.clickable-icon)`, which at 0,2,1 outranks plugin classes and collapses any fixed-width icon button's content box to zero on Android and iPad (issue #19). Use the `ICON_BUTTON_CLASSES` constant rather than repeating the class list

## Settings

- **Declarative settings pane (Obsidian 1.13+)**: The settings tab is declared via `getSettingDefinitions()` — `display()` never runs, which sets `minAppVersion` to 1.13.0. The old per-section `redisplay` callbacks are dead under this API; every state change that used to redisplay (connect, disconnect, legacy-token removal, visibility-affecting writes) calls `update()` instead.
- **Single serialized write path**: Every settings mutation goes through `updateSettings(recipe)`, which runs INSIDE the same write queue as token writes (`persistData`) — the produce() derives from the previously committed state, the merged `data.json` (settings + sibling token entries) is persisted first, and memory is swapped only after the write lands. A settings save can therefore never clobber a concurrent token refresh, and a failed save rolls the control back to the on-disk truth.
- **`setControlValue` rejects invalid writes**: type mismatches, non-finite or out-of-range numbers, dropdown values outside the declared options, invalid rmfakecloud URLs, and unknown keys all throw. Note the behavior change from the old tab: an invalid rmfakecloud URL used to be persisted (with only a painted error span); it is now refused with the framework's inline error.
