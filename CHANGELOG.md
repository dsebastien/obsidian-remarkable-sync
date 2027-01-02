# Changelog

All notable changes to this project will be documented in this file.

## [2.7.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/2.6.0...2.7.0) (2027-01-02)

### Features

- Draw the page template under your handwriting (#64). Turn on **Draw page templates** in the settings (off by default) to get the background of a notebook page (lines, grid, planner) in the page images and in the notebook PDF.
    - Templates from reMarkable Methods and custom templates in your cloud are downloaded when a page uses them. Nothing to set up.
    - The built-in templates of the device are not in the cloud and belong to reMarkable, so the plugin cannot include them. Copy their files from your device into a vault folder once, then enter that folder in **Template folder**. The [configuration guide](https://dsebastien.github.io/obsidian-remarkable-sync/configuration#page-templates) has the steps. Read them first if you have a Paper Pro: the copy needs developer mode, and turning that on erases the device.
    - If a template is missing, the page is saved on white, and a notice names the template.

Notebooks that are already synced do not change by themselves. Sync them by hand once.

Page images of imported PDFs still have the ink only (the annotated copy has both). An option for that is planned (#77).

### Bug Fixes

- A page image that cannot be encoded now counts as a failed page. It used to end the sync of the whole notebook.

## [2.6.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/2.5.0...2.6.0) (2026-12-31)

### Features

- Sync one notebook by name from the Obsidian command line, without the prompt. This is handy for scripts, and works on desktop (#73):

    ```bash
    obsidian remarkable-synchronizer:sync-notebook name="Folder/My journal"
    ```

    - `name` is the exact name of the notebook, or its full path.
    - The command waits for the end of the sync, then prints an answer that starts with `Synced` or `Error:`. A script should read this text, not the exit code.
    - If something is missing, for example a PDF that is too large to annotate, the answer has a `Warning:` with the reason.
    - If several notebooks have that name, nothing is synced, and the answer lists the full path of each one. If there is none, it names the ones that look alike.

Run the commands one after the other, not at the same time. The [usage guide](https://dsebastien.github.io/obsidian-remarkable-sync/usage) has the details.

The **Sync a notebook** command works as before.

## [2.5.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/2.4.1...2.5.0) (2026-10-22)

### Features

* **plugin:** always write a PDF-backed document's original and annotated copy ([8f13354](https://github.com/dsebastien/obsidian-remarkable-sync/commit/8f133543e6d966bf5392bf54fcb4d7a8674988ed)), closes [#55](https://github.com/dsebastien/obsidian-remarkable-sync/issues/55)
* **plugin:** annotate PDFs locked with an owner password ([41d273b](https://github.com/dsebastien/obsidian-remarkable-sync/commit/41d273b3cb495c712564052c65ce4e0a5840376b)), closes [#47](https://github.com/dsebastien/obsidian-remarkable-sync/issues/47)

### Bug Fixes

* **plugin:** keep a locked source's trailer in the annotated copy ([3e7310f](https://github.com/dsebastien/obsidian-remarkable-sync/commit/3e7310fb564d9bde131c7aa30789b1bb500e274e))
* **plugin:** map an older format 1 PDF without redirectionPageMap page by page ([edcd9da](https://github.com/dsebastien/obsidian-remarkable-sync/commit/edcd9dad73d5b7eca1e00e799edc60638578f8b8))
* **plugin:** map format 1 PDF layers through redirectionPageMap ([f3af48c](https://github.com/dsebastien/obsidian-remarkable-sync/commit/f3af48cf441f78b79437542c4f801129f171ac4a))
* **plugin:** never draw a text highlight or highlighter stroke in a dark colour ([ac2be2f](https://github.com/dsebastien/obsidian-remarkable-sync/commit/ac2be2f5a55484e02b95b8755516ffee05c8a466)), closes [#47](https://github.com/dsebastien/obsidian-remarkable-sync/issues/47)
* **plugin:** only swap near-black highlight colours for yellow ([c085c8e](https://github.com/dsebastien/obsidian-remarkable-sync/commit/c085c8e83edf74fb5407ca59d5761d9a62e80dd2))
* **plugin:** read a palette text highlight by its palette colour ([27cd81a](https://github.com/dsebastien/obsidian-remarkable-sync/commit/27cd81a67cf3d0c00b88d0a378cb2866acc455fc)), closes [#47](https://github.com/dsebastien/obsidian-remarkable-sync/issues/47)
* **plugin:** report ink that matched no source page ([563a5a2](https://github.com/dsebastien/obsidian-remarkable-sync/commit/563a5a2d017d27e76877db3c1c6dcd0e0bc1862b))

## [2.4.1](https://github.com/dsebastien/obsidian-remarkable-sync/compare/2.4.0...2.4.1) (2026-10-22)

### Bug Fixes

* **settings:** handle a cleared device token secret picker ([4da7cff](https://github.com/dsebastien/obsidian-remarkable-sync/commit/4da7cff63480f8895db434bc49ddedd9f97b7e6f))

### Reverts

* Revert "chore(deps-dev): bump conventional-changelog-conventionalcommits" ([4b7c1b4](https://github.com/dsebastien/obsidian-remarkable-sync/commit/4b7c1b4cdc3c638e4cbedc0a37ea448c6ce33fa2))

## [2.4.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/2.3.0...2.4.0) (2026-10-03)

### Improved

- **Your reMarkable credentials no longer travel with your vault.** The device token now lives in Obsidian's secret storage, on each device, instead of in the plugin's data file, which is synced along with your vault by Obsidian Sync, Git, Syncthing or a cloud folder. The data file only keeps the name of the secret.
- **Nothing to do when you update.** Every device moves the token into its own secret storage the next time it starts, so you stay connected on all of them. The old plain-text copy is kept in the data file for 60 days so the devices you open less often can migrate too, and is then removed automatically. Once all your devices run this version, you can remove it right away with **Settings → Remarkable Synchronizer → Remove plain-text copy now**.
- **A clear message on a device that has no token.** If a device starts after the plain-text copy is gone and has never migrated, the plugin says the vault is paired, but not on this device, instead of failing. Connect once on that device; your other devices stay connected.

## [2.3.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/2.2.1...2.3.0) (2026-10-01)

### Improved

- **A notebook that keeps failing no longer drains automatic sync.** Automatic sync used to download it again on every run, without telling you. Now it retries less often each time (up to every 16 runs), and tells you once, with the reason, after the second failure in a row. It tries again right away when the notebook changes on your device, and syncing it from the panel always tries immediately.
- **One unreadable notebook no longer blocks cleanup.** If the reMarkable cloud cannot serve one item, the plugin still forgets notebooks you deleted on the device, and stops asking the cloud for that item until it changes.
- **Quieter warning for the same unreadable items.** When a refresh cannot read the same items as the previous one, the panel shows a short muted note instead of the red banner.

### Fixed

- A notebook whose cloud index listed one of its files twice failed to download on every sync.

## [2.2.1](https://github.com/dsebastien/obsidian-remarkable-sync/compare/2.2.0...2.2.1) (2026-10-01)

### Fixed

- Syncing works again for accounts on the newer reMarkable cloud format. Since 2.2.0, these accounts saw "1 item(s) could not be read from the reMarkable cloud", and every notebook failed to download. The plugin read a header line of the cloud's index as if it were a file. (#44, #45)

### Maintenance

- Updated dependencies and build tooling.

## [2.2.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/2.1.0...2.2.0) (2026-09-28)

### Sync you can trust

- **Edited notebooks are picked up again.** A notebook you changed on the device after its first sync could stay marked as synced forever, so automatic sync skipped it. Sync now compares the cloud's own timestamps, so edits are detected. After updating, notebooks you edited since their last sync will all show "Needs sync" at once: that is real work catching up, not a new bug.
- **Untouched notebooks are no longer downloaded again and again.** A failed or partial cloud listing (offline, a timeout, a rate limit) used to erase the plugin's sync state, and the next run downloaded your whole library again. The state is now only cleaned up after a complete listing.
- **Notes no longer land in a shorter folder path when a folder cannot be read.** When the cloud could not return a folder's details, its notebooks could be written to a shorter path, then to the right one on the next sync, leaving a copy behind. Such notebooks are now held back until their folder can be read.
- **A notebook is only marked synced when every file arrived.** A download with missing pages now fails instead of being processed with pages absent.

### Kinder to large accounts and flaky connections

- At most 6 requests run at once per listing or download, rate limits and server errors are retried with backoff, and an outage now stops the sync quickly instead of retrying for a long time.
- The sidebar keeps showing your last known notebooks when a refresh fails or is partial. The ones it could not refresh are greyed out and cannot be synced until a refresh succeeds, and a banner says what happened.
- Messages say what went wrong: "reconnect" when the reMarkable cloud refuses your device's credentials, "try again later" when it could not be reached.

### Safer files in your vault

- The highlights note's link to the annotated PDF now works for notebook names containing `[`, `]`, `|` or `^` (a name that also contains `#` or `:` is shown as plain text instead of a link).
- The target folder is checked in the settings (no absolute paths, `..` or characters other systems reject), and a hand-edited value is kept inside the vault on load.
- A folder or file already sitting where the plugin wants to write now produces a clear error naming the path.
- The documentation now warns that generated files are overwritten when their notebook syncs again: annotate on the device, or rename a file to keep your edits (the plugin then recreates the original next to it).

### Thanks

Many of these fixes come from delize's careful reports and patches.

## [2.1.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/2.0.0...2.1.0) (2026-09-17)

### Features

* **build:** fail the build on a lockfile the catalog review cannot parse ([5adaba3](https://github.com/dsebastien/obsidian-remarkable-sync/commit/5adaba37bf6d7aac511627641cb124b99ab46052))
* **build:** make the rule floor check that it is still wired in ([7d2fcf3](https://github.com/dsebastien/obsidian-remarkable-sync/commit/7d2fcf3815d94de7833e9d041bee609a4bf32562))
* **build:** refuse commits that loosen the rules instead of fixing the finding ([bbfeacf](https://github.com/dsebastien/obsidian-remarkable-sync/commit/bbfeacf47f854a996ae554c86cdbf16bf628e34f))
* **parser:** render images placed by the capture tool ([8f12086](https://github.com/dsebastien/obsidian-remarkable-sync/commit/8f12086548b7bdda0bb22ca68bcb29a487370cc2)), closes [#36](https://github.com/dsebastien/obsidian-remarkable-sync/issues/36)

### Bug Fixes

* **build:** exclude bun-types alongside @types/bun from the release-age gate ([9268e05](https://github.com/dsebastien/obsidian-remarkable-sync/commit/9268e05a0bfbb76b68190495660048c8b551cea3))
* **deps:** move the fast-uri override off the vulnerable line ([617e45b](https://github.com/dsebastien/obsidian-remarkable-sync/commit/617e45b7f6b6e0ca37006277541c4b3621cbaae5))
* **deps:** move the js-yaml override off the vulnerable line ([3d4cd2d](https://github.com/dsebastien/obsidian-remarkable-sync/commit/3d4cd2d450344a3238a9b2be760613fb97bb5890))

## [2.0.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.16.0...2.0.0) (2026-08-29)

### ⚠ BREAKING CHANGES

* **plugin:** minAppVersion moves from 1.8.7 to 1.13.0 — the
declarative settings API (getSettingDefinitions) only exists there.

getSettingDefinitions() replaces the display() tab and its eight section
renderers wholesale. The per-section redisplay callbacks are dead under
this API (display() never runs), so the connect/disconnect flows, the
legacy-token removal and every visibility-affecting write now re-render
through update() instead. The conditional rows (server URL, cloud-change
warning, sync interval, image quality) declare visible: hooks over live
state; the connection status row renders both its description and its
Connect/Disconnect button from live state; the cloud-change warning is
an info row with the mandatory no-op render hook (definitions with
neither control nor render are skipped entirely).

updateSettings is now persist-then-commit INSIDE the same write queue as
the token writes: the produce() derives from the previously committed
state, the merged data.json (settings plus sibling token entries) is
saved first, and memory is swapped only after the write lands — a
settings save can no longer clobber a concurrent token refresh, and the
old commit-before-save ordering is gone. setControlValue rejects type
mismatches, non-finite/out-of-range numbers, out-of-enum dropdown values
and unknown keys; an invalid rmfakecloud URL is now refused with the
framework's inline error where the old tab painted an error span but
persisted the value anyway.

9 new tests cover the write path — persist-then-commit ordering and
write serialization are mutation-checked (deliberately regressed
implementations fail them) and the token-preservation property is
asserted against the merged write. 482 tests, tsc, lint
--max-warnings 0 and build green; the prefer-setting-definitions
advisory from the previous commit is now satisfied.

### Features

* **plugin:** declare the settings tab (Obsidian 1.13 declarative settings) ([980aef4](https://github.com/dsebastien/obsidian-remarkable-sync/commit/980aef4f4ce4a577cd70fa911a58d6e5dd042076))

### Bug Fixes

* **build:** align with the catalog reviewer's archive, ruleset and audit ([012a405](https://github.com/dsebastien/obsidian-remarkable-sync/commit/012a405ba7e27ba9a489b342305f673da3b3cea7))
* **build:** harden the release path after adversarial review ([632b7a6](https://github.com/dsebastien/obsidian-remarkable-sync/commit/632b7a6244bcdbca3da730ddda844856a78af18e))

## [1.16.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.15.0...1.16.0) (2026-08-20)

### Features

* **domain:** scale ink per device across all five models ([a55be17](https://github.com/dsebastien/obsidian-remarkable-sync/commit/a55be1784c9f7475eaea0e30f9f6a15d93595fd2))
* **highlights:** parse text highlights and embed them in the PDF ([f3dba8e](https://github.com/dsebastien/obsidian-remarkable-sync/commit/f3dba8e36ffc1769b7d73e000c2fbef869c9f81e))
* **output:** add a deterministic PDF writer ([91b00e9](https://github.com/dsebastien/obsidian-remarkable-sync/commit/91b00e9582b62c507ceeb4480f237ec601450ba3))
* **output:** burn annotations back onto source PDFs ([47f1d78](https://github.com/dsebastien/obsidian-remarkable-sync/commit/47f1d78550194ff9cb0aa69eea97c97dea6fcc8e))
* **output:** write one PDF per notebook behind a save-as-PDF toggle ([125f94d](https://github.com/dsebastien/obsidian-remarkable-sync/commit/125f94d1a5939d70771f6675368de324e6761070))
* **parser:** extract typed text into a note ([d42e98f](https://github.com/dsebastien/obsidian-remarkable-sync/commit/d42e98f5da91fd64892b80232ff3e0e9b3fc9791))
* **parser:** read the colour a glyph range carries ([89f5656](https://github.com/dsebastien/obsidian-remarkable-sync/commit/89f56562bca77c88ad5d0c1fde5d938619675b2c)), closes [#acff85](https://github.com/dsebastien/obsidian-remarkable-sync/issues/acff85)
* **renderer:** read per-stroke colour, opacity and fixed nib widths ([68e45a9](https://github.com/dsebastien/obsidian-remarkable-sync/commit/68e45a9dc40cd7f3de0ce1ac6a6c46c222d25685))
* **settings:** make the highlights note opt-in ([30a46d9](https://github.com/dsebastien/obsidian-remarkable-sync/commit/30a46d930e17de9b251a54c595fc4a666c4f022b))

### Bug Fixes

* **domain:** give the shading marker its real width ([943202b](https://github.com/dsebastien/obsidian-remarkable-sync/commit/943202bbe0848abee93b48b69768626f5df5afd0))
* **domain:** take pen colours and widths from the reference renderer ([5984b5f](https://github.com/dsebastien/obsidian-remarkable-sync/commit/5984b5f32a890edc68177935b741917a2011ee4e))
* **output:** safe highlight text encoding and correct rotated-page mapping ([e54bd9d](https://github.com/dsebastien/obsidian-remarkable-sync/commit/e54bd9d096cd84ec1d9fcc6ab2924f2fb9f022d4))
* **output:** skip vault writes when the bytes are unchanged ([b00ac95](https://github.com/dsebastien/obsidian-remarkable-sync/commit/b00ac955d503ac147652b01205ca3557a1b350d5))
* **output:** write EPUB sources under their own extension ([8c7aad0](https://github.com/dsebastien/obsidian-remarkable-sync/commit/8c7aad0164edc9affe05d8706e5f6178ded619c4))
* **output:** write unannotated sources, stop buffering unused pages, surface failures ([42da885](https://github.com/dsebastien/obsidian-remarkable-sync/commit/42da8857b830b2fd104a83c3ab4f43d29e47d2a5))
* **parser:** correct the typed text layout against a real notebook ([6cb2bd4](https://github.com/dsebastien/obsidian-remarkable-sync/commit/6cb2bd4c57b8bf43bf611abdc20fe7ef3e4a12fd))
* **parser:** order typed text per position so mid-run insertions survive ([a71be91](https://github.com/dsebastien/obsidian-remarkable-sync/commit/a71be91029c09ba2b7cfe1740daca6a90dd168c9))
* **pdf:** give highlight annotations an explicit appearance stream ([e6181af](https://github.com/dsebastien/obsidian-remarkable-sync/commit/e6181af7395378dfa3e1f3bb9100abe28404803f)), closes [#acff85](https://github.com/dsebastien/obsidian-remarkable-sync/issues/acff85)
* **pdf:** place pages at their physical size, not a fixed 1872 units ([52098fe](https://github.com/dsebastien/obsidian-remarkable-sync/commit/52098fe67029b19643408dd27b6fde7bdbbdff35))
* **renderer:** highlighter compositing and typed-only pages ([52d20eb](https://github.com/dsebastien/obsidian-remarkable-sync/commit/52d20eb54942234d0272eb6d8127ec67ff01ffe7))
* **renderer:** map the newer firmware stroke colours ([b589cdf](https://github.com/dsebastien/obsidian-remarkable-sync/commit/b589cdf0b3f5f37e6cd6512bfaf768c80773b7f2))
* **renderer:** port the real per-pen width response ([c87e0ae](https://github.com/dsebastien/obsidian-remarkable-sync/commit/c87e0aeae380deb507a0fce8ab19b242f8a1ad50))
* **settings:** stop savePdf resetting to false on every restart ([ead0318](https://github.com/dsebastien/obsidian-remarkable-sync/commit/ead0318f23ecbee403d8712bd922d7019cc0c23e))
* **settings:** validate constrained values on load ([9965e7a](https://github.com/dsebastien/obsidian-remarkable-sync/commit/9965e7a2aa7081d7bf6597b1c90f02392b0d4b9c))

## [1.15.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.14.0...1.15.0) (2026-08-12)

### Features

* **panel:** sort notebooks within each folder ([#15](https://github.com/dsebastien/obsidian-remarkable-sync/issues/15)) ([1c8ef24](https://github.com/dsebastien/obsidian-remarkable-sync/commit/1c8ef24ba3efc36b3847f2502a0c3ba90709b53e))

### Bug Fixes

* **panel:** render icon buttons on mobile ([e797716](https://github.com/dsebastien/obsidian-remarkable-sync/commit/e79771630bb7eff17164c978e8e61acbd61c0cf7)), closes [#19](https://github.com/dsebastien/obsidian-remarkable-sync/issues/19)
* **plugin:** stop shipping Tailwind Preflight in the stylesheet ([46819ae](https://github.com/dsebastien/obsidian-remarkable-sync/commit/46819ae93f8960d300dfba5d257d366fe59c9cc5)), closes [#19](https://github.com/dsebastien/obsidian-remarkable-sync/issues/19) [#19](https://github.com/dsebastien/obsidian-remarkable-sync/issues/19) [#19](https://github.com/dsebastien/obsidian-remarkable-sync/issues/19)
* **renderer:** map the stroke colours newer firmware emits ([#14](https://github.com/dsebastien/obsidian-remarkable-sync/issues/14)) ([865998c](https://github.com/dsebastien/obsidian-remarkable-sync/commit/865998c5d827298bf54961bc188bb82ea395026e))

## [1.14.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.13.0...1.14.0) (2026-07-30)

### Features

* **plugin:** enable experimental mobile support ([7b37e7d](https://github.com/dsebastien/obsidian-remarkable-sync/commit/7b37e7d9315db8f86a9188d23a6f1ba6936d2373))
* **plugin:** replace JSZip with fflate for .rmdoc extraction ([1a59e0a](https://github.com/dsebastien/obsidian-remarkable-sync/commit/1a59e0a22450747e3998868896c5094224bc7ef2))

### Bug Fixes

* **plugin:** generate the device id without crypto.randomUUID ([2bd9b10](https://github.com/dsebastien/obsidian-remarkable-sync/commit/2bd9b1002efff8011b3401aed764906a7203850b))

## [1.13.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.12.0...1.13.0) (2026-07-30)

### Features

* **plugin:** show what's new in a tab instead of a modal dialog ([5197c10](https://github.com/dsebastien/obsidian-remarkable-sync/commit/5197c10c3ec03c5809922848b58609c5d0eecda6))
* **plugin:** store reMarkable tokens in plugin data ([bd525fe](https://github.com/dsebastien/obsidian-remarkable-sync/commit/bd525feb5c28b12b9b903b63514d6ddfcf09e0bc)), closes [#13](https://github.com/dsebastien/obsidian-remarkable-sync/issues/13)
* **plugin:** surface support CTAs everywhere users can see them ([db4e601](https://github.com/dsebastien/obsidian-remarkable-sync/commit/db4e6016e2fb3c65e29feeb685143ae60592386b))

## [1.12.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.11.0...1.12.0) (2026-07-29)

### Features

* **plugin:** aggregate what's new dialogs across simultaneously updated plugins ([edbcedb](https://github.com/dsebastien/obsidian-remarkable-sync/commit/edbcedbf2e06ec02f537e62c3703b485f2f1abc9))

## [1.11.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.10.0...1.11.0) (2026-07-29)

### Features

* **plugin:** add Knowii community to the what's new dialog and harden it ([ea31fa7](https://github.com/dsebastien/obsidian-remarkable-sync/commit/ea31fa7414ba055f24e03692fe4bd32388c2f143))

## [1.10.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.9.1...1.10.0) (2026-07-29)

### Features

* **plugin:** surface per-page render failures instead of dropping silently ([a776a8e](https://github.com/dsebastien/obsidian-remarkable-sync/commit/a776a8e5235e12701a82c1172185bdc9e65885ce)), closes [#12](https://github.com/dsebastien/obsidian-remarkable-sync/issues/12)

## [1.9.1](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.9.0...1.9.1) (2026-07-29)

### Bug Fixes

* **plugin:** parse version-1 line blocks (24-byte float points) ([3abd751](https://github.com/dsebastien/obsidian-remarkable-sync/commit/3abd7515de929de9bd9e0e88827077d6631ef55d)), closes [#12](https://github.com/dsebastien/obsidian-remarkable-sync/issues/12)
* **plugin:** warn on unknown line-block versions instead of failing silently ([3f8bfb4](https://github.com/dsebastien/obsidian-remarkable-sync/commit/3f8bfb4911328c1e395c97baec84c43cdab4497f))

## [1.9.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.8.0...1.9.0) (2026-07-29)

### Features

* **plugin:** add automatic background sync on a configurable interval ([3ee0110](https://github.com/dsebastien/obsidian-remarkable-sync/commit/3ee011008724954d095ad84557f95a43ad1525d5)), closes [#8](https://github.com/dsebastien/obsidian-remarkable-sync/issues/8)
* **plugin:** prune orphaned sync state after each cloud refresh ([7eef6ec](https://github.com/dsebastien/obsidian-remarkable-sync/commit/7eef6ec0e48c326dcf41a1bd725355de31c6d736)), closes [#9](https://github.com/dsebastien/obsidian-remarkable-sync/issues/9)

### Bug Fixes

* **build:** keep the release build compatible with older Bun versions ([adee72c](https://github.com/dsebastien/obsidian-remarkable-sync/commit/adee72c39c4d42457457c540f7dbf58a82749b7a))
* **deps:** bump fast-uri and brace-expansion past vulnerability advisories ([8a52fc4](https://github.com/dsebastien/obsidian-remarkable-sync/commit/8a52fc43efced223be03b54913aa64677f5efdb6))
* **plugin:** drop 1.13-only declarative settings API for stable Obsidian ([8da625c](https://github.com/dsebastien/obsidian-remarkable-sync/commit/8da625c4f2c17eb2a5b4a9ab1fcb0c211c8c7e63)), closes [#11](https://github.com/dsebastien/obsidian-remarkable-sync/issues/11)

## [1.8.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.7.0...1.8.0) (2026-07-27)

### Features

* **plugin:** show a what's new dialog once after plugin updates ([9b78aa5](https://github.com/dsebastien/obsidian-remarkable-sync/commit/9b78aa589ce059f97b6b592e05b691aad02d6657))

### Reverts

* Revert "feat(plugin): require Obsidian 1.13 and drop the deprecated imperative settings fallback" ([fb7c3ee](https://github.com/dsebastien/obsidian-remarkable-sync/commit/fb7c3eeef48eb0c9cb72be5cd64f26bd71643a0c))

## [1.7.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.6.0...1.7.0) (2026-07-17)

### Features

* **plugin:** add hover tooltip to notebook sync status dot ([add020c](https://github.com/dsebastien/obsidian-remarkable-sync/commit/add020cab7e77b8921e7f3a8e7035c1430359c50))

## [1.6.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.5.0...1.6.0) (2026-07-17)

### Features

* **plugin:** require Obsidian 1.13 and drop the deprecated imperative settings fallback ([99637fc](https://github.com/dsebastien/obsidian-remarkable-sync/commit/99637fc090ccf954419bb90147e7bf4c25e6ab4b))

### Bug Fixes

* **plugin:** use createSpan helper and enum-typed reads flagged by catalog review ([e017844](https://github.com/dsebastien/obsidian-remarkable-sync/commit/e017844827be9a3ab8665241630d2ae559587413))

## [1.5.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.4.4...1.5.0) (2026-07-17)

### Features

* **plugin:** make settings searchable via declarative settings API (Obsidian 1.13+) ([04d5d00](https://github.com/dsebastien/obsidian-remarkable-sync/commit/04d5d0090cd539deeed1ac5f117fac2eb5a1beb4))

### Bug Fixes

* **plugin:** address community review warnings (createEl, redundant assertions, unsafe any) ([1d1e69d](https://github.com/dsebastien/obsidian-remarkable-sync/commit/1d1e69d819c0bdfb140c0b263f963825870ba17d))

## [1.4.4](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.4.3...1.4.4) (2026-07-16)

### Bug Fixes

* **auth:** never fail plugin load on malformed token file ([a696a08](https://github.com/dsebastien/obsidian-remarkable-sync/commit/a696a083ecb52f2e9ccf4bd1d16f5a3455460e1c))

## [1.4.3](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.4.2...1.4.3) (2026-06-17)

## [1.4.2](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.4.1...1.4.2) (2026-05-30)

### Bug Fixes

* **sync:** send rm-filename header on /sync/v3/files requests ([3602a2e](https://github.com/dsebastien/obsidian-remarkable-sync/commit/3602a2ef14dc26cfabd9730ef8ac9cb9fda8e2df)), closes [#6](https://github.com/dsebastien/obsidian-remarkable-sync/issues/6)

## [1.4.1](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.4.0...1.4.1) (2026-05-15)

### Bug Fixes

* **all:** fixed bounds calculation before rendering the images ([13adc67](https://github.com/dsebastien/obsidian-remarkable-sync/commit/13adc6794b8ba42d1780aed3a766f25e7544f44e)), closes [#3](https://github.com/dsebastien/obsidian-remarkable-sync/issues/3)

## [1.4.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.3.7...1.4.0) (2026-05-15)

### Features

* **all:** enable folding folders in the panel ([6ae88cf](https://github.com/dsebastien/obsidian-remarkable-sync/commit/6ae88cf00c678521cca5bedc07e2f962943626ef)), closes [#4](https://github.com/dsebastien/obsidian-remarkable-sync/issues/4)

## [1.3.7](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.3.6...1.3.7) (2026-05-15)

## [1.3.6](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.3.5...1.3.6) (2026-05-15)

## [1.3.5](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.3.4...1.3.5) (2026-05-15)

## [1.3.4](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.3.3...1.3.4) (2026-05-15)

## [1.3.3](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.3.2...1.3.3) (2026-05-14)

### Bug Fixes

* **plugin:** rename sync command id to satisfy lint rule ([fe5350f](https://github.com/dsebastien/obsidian-remarkable-sync/commit/fe5350fd786faad4057a7169cfb698a2215ad5ca))

## [1.3.2](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.3.1...1.3.2) (2026-05-13)

## [1.3.1](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.3.0...1.3.1) (2026-05-13)

## [1.3.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.2.0...1.3.0) (2026-03-25)

### Features

* **all:** added refresh button in remarkable panel ([1e7c3ff](https://github.com/dsebastien/obsidian-remarkable-sync/commit/1e7c3ff8e1d9e6ebd69a680c0ad3fc58905172d7)), closes [#2](https://github.com/dsebastien/obsidian-remarkable-sync/issues/2)
* **all:** updated ([8751bb8](https://github.com/dsebastien/obsidian-remarkable-sync/commit/8751bb8ed8fcf87eae7ff6e099f6b7f9b8d7a7eb))

## [1.2.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.1.0...1.2.0) (2026-03-08)

### Features

* **all:** updated ([179b4d4](https://github.com/dsebastien/obsidian-remarkable-sync/commit/179b4d428a9483e818c07a1ffc3eb2e9f37f5b31))

## [1.1.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/1.0.0...1.1.0) (2026-03-08)

### Features

* **all:** optimized images. Added support for WebP. Set JPG by default ([f1de2bb](https://github.com/dsebastien/obsidian-remarkable-sync/commit/f1de2bbe37163920c1f6c4431526e5b1549a3054))

## [1.0.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/0.2.0...1.0.0) (2026-03-08)

### Features

* **all:** added rmFakeCloud support ([4f6ca03](https://github.com/dsebastien/obsidian-remarkable-sync/commit/4f6ca03e2c7cc8be0d325b678171f638506ba6dc))

## [0.2.0](https://github.com/dsebastien/obsidian-remarkable-sync/compare/0.1.0...0.2.0) (2026-03-07)

### Features

* **all:** added support for importing rmdoc files ([2e981f7](https://github.com/dsebastien/obsidian-remarkable-sync/commit/2e981f7594253eff8db4580a7709bef497cedf7e))

## 0.1.0 (2026-03-07)

### Features

* **all:** added fuzzy search ([97736fd](https://github.com/dsebastien/obsidian-remarkable-sync/commit/97736fd8f69efb762db10ebede096a59c89b3a1d))
* **all:** automatically list the notebooks when the panel opens ([f82448c](https://github.com/dsebastien/obsidian-remarkable-sync/commit/f82448c917647ecc3d0108fe0d1507391c144f92))
* **all:** better sync pages ([748515b](https://github.com/dsebastien/obsidian-remarkable-sync/commit/748515b70ed6dafcf23c2b15f1e47b597d229476))
* **all:** code cleanup ([3ac02dd](https://github.com/dsebastien/obsidian-remarkable-sync/commit/3ac02dd764a55fc41019b69b4c8f45e1a83e27ae))
* **all:** handle token expiration and renewal ([cbe6e11](https://github.com/dsebastien/obsidian-remarkable-sync/commit/cbe6e1130f3927286c53a98dd4db06a3cb1a8d1c))
* **all:** improved buttons and search behavior ([4f5dfa3](https://github.com/dsebastien/obsidian-remarkable-sync/commit/4f5dfa3d72a0b45e038f3bb794be9e1d721f1ef4))
* **all:** improved stroke sizes ([1fc8c6f](https://github.com/dsebastien/obsidian-remarkable-sync/commit/1fc8c6f05c723bb55ce936fd0da38dc271ed6965))
* **all:** improved stroke width in images (was still too thick) ([28c8cec](https://github.com/dsebastien/obsidian-remarkable-sync/commit/28c8cec6ac9baac9bce1869741b051c6c5fd50fa))
* **all:** initial commit ([6cb55d8](https://github.com/dsebastien/obsidian-remarkable-sync/commit/6cb55d89d6f88dc2048930791fa0b1b2686ad59b))

### Bug Fixes

* **all:** fixed logging ([8debbd4](https://github.com/dsebastien/obsidian-remarkable-sync/commit/8debbd4a201d386aff7833db68cbf982cafaed0c))

## [0.1.0] - 2026-03-07

### Features

- reMarkable cloud authentication via one-time device code
- Sidebar panel view listing notebooks with folder hierarchy
- Per-notebook download (images)
- .rm v6 binary file parsing for stroke data extraction
- Page rendering via OffscreenCanvas with 9+ pen types, colors, and opacity
- Per-page image output
- Inline progress indicators per notebook in panel
- Settings for target folder, image format
- Token storage outside vault for security









































