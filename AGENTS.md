# AGENTS.md

The VS Code extension for [Compose Preview](https://github.com/yschimke/compose-ai-tools).
This repository is **only** the extensions — Compose Preview, plus the Compose UI
Builder and Compose Preview Simulator split out of it (see below): TypeScript, the
webview, the Playwright harness and its fixtures. Everything it drives is a **published artifact** from
somewhere else, and "somewhere else" is now three repositories on three release
trains:

| Train | Repository | What it publishes | Latest seen here |
| --- | --- | --- | --- |
| `2.x` | [`compose-ai-tools`](https://github.com/yschimke/compose-ai-tools) | the Gradle plugin, the CLI, `render-host`, `daemon-launch-builder` — `compose-ai-tools-bom` | `2.35.0` (the pin) |
| `3.x` | [`compose-preview-daemon`](https://github.com/yschimke/compose-preview-daemon) | the daemons, the three renderers, `preview-annotations`, the `data-*` extractors — `compose-preview-daemon-bom` | `3.13.2` (what the pin resolves) |
| `3.x` | [`compose-preview-contracts`](https://github.com/yschimke/compose-preview-contracts) | the wire contracts — `compose-preview-contracts-bom` | via the plugin |

The version numbers are unrelated to each other and to this extension's. What ties
them together is that every compose-ai-tools POM *imports* the daemon BOM, so a
consumer that names only the plugin cannot skew from the daemon that plugin was
compiled against — and this repository names only the plugin.

## PR workflow

- **Merge only when explicitly requested.** Only merge a PR or enable auto-merge
  when the user specifically asks. If the request or intended PRs are unclear,
  ask for clarification before merging. A request to implement, fix, review,
  or open a PR does not by itself authorize merging. Honor required checks,
  reviews, and branch protections.

## The one rule that is different here

**This repo cannot build the plugin it depends on.** That is the whole point of the
split ([compose-ai-tools#4732](https://github.com/yschimke/compose-ai-tools/issues/4732)),
and almost every gotcha below follows from it.

`plugin-version.json` pins the plugin coordinate the extension injects into a user's
build (`composeAiPlugin`). It is a compatibility assertion about *another repository's
releases*, so:

- **Bump it in its own PR.** Adopting a new plugin release is a reviewable change, not
  a side effect of a release train. In the monorepo the version came from
  `.release-please-manifest.json` and moved on its own. Renovate now proposes exact published
  plugin pins in a separate PR and auto-merges it once CI is green; the `Sync daemon
  pin` workflow pushes the derived daemon pin and fixtures onto that PR (see below).
- **The committed pin must be a release, never a `-SNAPSHOT`.** The `Plugin Pin`
  workflow rejects a SNAPSHOT and fails if the pinned version does not resolve on
  Maven Central.
- **Use `PLUGIN_VERSION` for local SNAPSHOT loops** against a `publishToMavenLocal`
  from a compose-ai-tools checkout. `scripts/generate-version.mjs` honours it, and
  `initScript.ts` turns mavenLocal on automatically for any `-SNAPSHOT` coordinate.

The same file carries a second value, `composePreviewDaemon`, and it is **derived,
not chosen**. Since the daemon left compose-ai-tools, the protocol fixtures and the
daemon wire live in a repository whose tags have nothing to do with the plugin's
version, so this repository has to write down which daemon release the pinned plugin
resolves in order to fetch from the right tag. That value is a published fact — the
`compose-preview-daemon-bom` import in `compose-ai-tools-bom-<composeAiPlugin>.pom` — so
`scripts/check-daemon-pin.mjs` reads it back off Maven Central and fails when the two
have skewed. Run it after bumping `composeAiPlugin`; it prints the value to use.

`daemon-launch-builder` did **not** move — it is still versioned with the plugin, so
`scripts/check-daemon-launch-schema.mjs` keeps reading its schema metadata at
`composeAiPlugin`.

## Three extensions, one repository

The extension is split the way
[compose-preview-ide](https://github.com/yschimke/compose-preview-ide) splits its
IntelliJ plugins, so each feature installs on its own:

| Extension | ID | Source | Depends on |
| --- | --- | --- | --- |
| **Compose Preview** | `yuri-schimke.compose-preview` | the repo root (`src/`) | `vscjava.vscode-gradle` |
| **Compose UI Builder** | `yuri-schimke.compose-ui-builder` | `packages/ui-builder` | nothing |
| **Compose Preview Simulator** | `yuri-schimke.compose-preview-simulator` | `packages/simulator` | nothing |

- **Compose Preview stays at the root on purpose.** Moving it under `packages/`
  would rewrite every path the harness, the protocol-fixture scripts, Renovate's
  custom manager and the workflows depend on, for no change in behaviour. The
  other two are npm workspaces (`"workspaces": ["packages/*"]`) and share the
  root's `node_modules` and devDependencies.
- **No runtime code is shared.** The UI Builder needs nothing from Compose Preview.
  Compose Preview reaches the simulator only through the API its `activate()`
  returns, typed by `packages/simulator/api.d.ts` and imported with `import type`.
  Change that contract compatibly; a breaking change bumps `apiVersion`, which
  `connectSimulatorExtension()` in `src/extension.ts` checks. Without the simulator,
  the device picker offers ADB devices and an entry to install it.
- **A command or setting lives in exactly one manifest.** VS Code refuses an
  extension that declares one another installed extension already declares. The
  moved ones kept their IDs (`composePreview.uiBuilder.*`,
  `composePreview.stopSimulators`) so keybindings and settings carry over;
  `src/test/extensionManifest.test.ts` fails on a duplicate.
- **One version.** All three release together on the root's version; see
  [Releasing](#releasing).

## Commands

```sh
npm ci
npm run compile          # host + webview; regenerates src/version.generated.ts
npm test                 # mocha unit/integration, then each workspace's tests
npm run test:electron    # VS Code integration tests (xvfb-run -a … on Linux)
npm run format           # prettier, --tab-width 4; format:check is a CI gate
npm run package          # vsce package, Compose Preview only
npm run package:all      # all three VSIXes (CI and release run this)
npm run compile -w packages/ui-builder   # one workspace at a time
```

Harness (Playwright, captures into `preview-harness/out/`):

```sh
npm run harness:contract   # assert each fixture's expectedPosts
npm run harness:snapshot   # page captures
```

Run the formatter before committing — `npm run format:check` is a hard CI gate.

`package.json` still carries a `lint` script, but there is no ESLint config and no
`eslint` dependency: it was already dead in the monorepo (CI never invoked it) and
came across as-is rather than being silently deleted during the migration. Either
wire up ESLint properly or drop the script — don't add it to CI expecting it to work.

## What is NOT here, and where it went

| You are looking for | It is in |
| --- | --- |
| Gradle plugin, CLI, `daemon-launch-builder` | [`compose-ai-tools`](https://github.com/yschimke/compose-ai-tools) |
| The daemon, the renderers, the `data-*` extractors, the protocol fixtures | [`compose-preview-daemon`](https://github.com/yschimke/compose-preview-daemon) |
| The wire contracts | [`compose-preview-contracts`](https://github.com/yschimke/compose-preview-contracts) |
| `compose-preview serve` and its harness | [`compose-preview-server`](https://github.com/yschimke/compose-preview-server) |
| The `:samples:*` (mavenLocal) e2e suite | `compose-ai-tools` — it tests a plugin only that repo can build |
| Consumer skill docs | [`yschimke/skills`](https://github.com/yschimke/skills) |

Two generators still need a compose-ai-tools checkout, and **only to regenerate** —
their outputs are committed, so CI and the harness never need it:

- `preview-harness/fixtures/a11y-wear.gen.mjs` — set `WEAR_SAMPLE_RENDERS` to a
  checkout's `samples/wear/build/compose-previews/renders`.
- `preview-harness/fixtures/spatial-xr-real.gen.mjs` — needs a real XR render.

## Visual evidence

A change that can move the panel's pixels gets a before/after table on its PR
automatically: `preview-comment.yml` renders every `preview-harness` fixture ×
dark/light, diffs it against the baselines on `preview/main`, and posts a sticky
comment. `preview-baselines.yml` republishes `preview/main` on every merge.

- **The harness runs there, not in `ci.yml`.** Running it in both would pay for
  Chromium and the whole fixture sweep twice per PR.
- **The diff is perceptual, not byte-exact.** Chromium's rasterisation is not
  bitwise-deterministic between runs, so pixelmatch (AA-aware) filters the ±1-channel
  edge jitter. Without that filter every PR shows fake "changed" rows.
- **A new surface needs a fixture** in `preview-harness/fixtures/`, or the next change
  to it is invisible to the diff.
- `harness:contract` runs alongside the captures and catches what pixels cannot — e.g.
  a chip that stops posting `setDataExtensionEnabled` moves nothing visually.

This machinery is a **copy** of the pipeline in yschimke/compose-ai-tools, which still
diffs the `compose-preview serve` page captures with the same script. Copied rather
than shared: the two repositories diff different surfaces, `preview-diff.py` is generic
(it keys on the filename and nothing else), and a cross-repo `uses:` would re-couple
this repo's CI to that repo's default branch. If you fix a real bug in the differ,
consider whether the other copy has it too — that is the accepted cost.

## Vendored protocol fixtures

`protocol-fixtures/` is a **copy** of `docs/daemon/protocol-fixtures/` from
[`compose-preview-daemon`](https://github.com/yschimke/compose-preview-daemon), at the
release `composePreviewDaemon` names — not from compose-ai-tools, and not at the
plugin's version. Do not hand-edit it. Bump the pins, then run
`scripts/sync-protocol-fixtures.sh`, and commit them together — the `Protocol
Fixtures` workflow checks them against each other and fails on any difference.

## The UI Builder (`packages/ui-builder`)

`.uid` files open in a custom text editor running the
[compose-ui-builder](https://github.com/yschimke/compose-ui-builder) Kotlin/Wasm
editor, split the way that repository's IntelliJ plugin splits it: the **editor**
tab is the canvas and inspector, and two **views** in the Compose UI Builder side
bar follow the focused design — Design Layers (a native tree built from the
document) and Design Preview (the same Wasm archive in its `preview` role).
Installing the extension is the opt-in: it no longer reads Compose Preview's
`composePreview.earlyFeatures.enabled`. Start at
`packages/ui-builder/src/uiBuilderEditorProvider.ts`.

- **The TextDocument is the design.** Editor edits become WorkspaceEdits
  (`packages/ui-builder/src/uiBuilderSync.ts`), so dirty state, save, revert, hot exit and SCM diffs are
  VS Code's. The editor and this extension speak compose-ui-builder's host bridge
  (`HostBridgeApp.kt` there), versioned by `hostBridge` in the archive's
  `ui-builder-web.json`; `SUPPORTED_HOST_BRIDGE` in `packages/ui-builder/src/uiBuilderDist.ts` is this
  side of that contract.
- **The archive is not in the VSIX.** It is ~20 MB zipped and ~90 MB unpacked. It
  comes from `composePreview.uiBuilder.webDistPath` (a checkout's
  `:ui-builder-web:webArchive` zip, or an unpacked directory), else the release
  pinned in `packages/ui-builder/src/uiBuilderPin.ts`, downloaded once and checked against its sha256.
  Bump that pin like `plugin-version.json`: in its own change, with the asset's
  sha256. A release older than the bridge is refused with a message naming the
  setting.
- **Testing it in a real VS Code:** [`docs/UI_BUILDER_LOCAL_TESTING.md`](docs/UI_BUILDER_LOCAL_TESTING.md)
  is a checklist for an agent or person with a desktop VS Code, with sample designs
  in `docs/ui-builder-testing/`. It covers what no automated suite here does yet:
  the webview origin, VS Code's title-bar actions, the two views, save/revert and
  a live theme switch.
- **Testing it without VS Code:** `spikes/ui-builder-wasm/bridge.mjs` drives the
  extension's real page in Chromium across two origins and plays the host's side of
  the bridge. Use Playwright's headless shell; a full Chromium under
  `--use-angle=swiftshader` never paints in a software-GL container.

## Testing posture

`npm run test:e2e-external` is the extension's end-to-end suite. It drives a real
third-party Compose Multiplatform consumer (Confetti) that resolves the plugin **from
Maven Central**, which is the only path this repo can honestly test.

`scripts/setup-external-e2e.sh` rewrites that consumer's version catalog to the pins
in `plugin-version.json`, and since the split it has to write **two** versions.
Confetti refs one `composeai-preview` key from both the plugin alias and its
`preview-annotations` library, and `preview-annotations` now publishes from the
daemon repository on the 3.x train — its last release on the plugin's train is
`2.4.1`. So `scripts/rewrite-external-catalog.py` adds a `composeai-preview-daemon`
key and repoints the daemon-train libraries at it. It fails loudly on any other
`ee.schimke.composeai:` library still riding the plugin version rather than letting
it resolve wrongly. **This is what a real consumer hits too**: a catalog with one
`composeai` version ref stops resolving the moment it moves to a 2.x plugin. It runs nightly
rather than on every PR, because it tracks upstream `main` and can go red without
anything here changing.

## Releasing

Merging the `chore(main): release X.Y.Z` pull request is the entire release.
release-please keeps that PR up to date from conventional-commit history; merging
it cuts the tag, creates the GitHub Release, then `release.yml` builds the three
VSIXes, attaches them, and publishes each to both marketplaces.

All three extensions carry the root's version. release-please's `node` strategy
only bumps the root `package.json` and lockfile entry, so the two workspace
manifests and their lockfile entries are `extra-files` in
`release-please-config.json`; the release refuses a tag that any of the three
`package.json` files disagrees with.

**Releases are deliberately infrequent.** The release PR accumulates and sits open
until someone decides to ship — merging to `main` does not release. Nothing forces
a release, and there is no schedule.

### The version is the extension's own

This is the thing most likely to trip you up if you know the monorepo. There,
`vX.Y.Z` was the *plugin* version and the extension was stamped with it, so the
two numbers were the same by construction. Here they are unrelated:

| Number | Lives in | Means |
| --- | --- | --- |
| Extension version | `package.json`, managed by release-please | What users install |
| Plugin coordinate | `plugin-version.json`, hand-bumped | What the extension injects into a Gradle build |

`1.46.2` is seeded in `.release-please-manifest.json` only so the first
independent release is strictly greater than the last one the monorepo published
(the marketplaces require a strictly increasing version). **They diverge from
there and are not expected to line up again.** An extension release does not
imply a plugin release, or the reverse.

The concrete trap: **`release.yml` must never set `PLUGIN_VERSION` from the tag.**
The upstream job did, correctly, because the tag *was* the plugin version. Doing
it here would bake a plugin coordinate that does not exist into
`BUNDLED_PLUGIN_VERSION`, and the failure would surface as an unexplained Gradle
resolution error in a user's build. The workflow instead lets
`scripts/generate-version.mjs` read the pin, and then asserts that the compiled
`src/version.generated.ts` carries it.

### release-please runs in two halves, deliberately

`release-please.yml` invokes the action twice: once to cut the release
(`skip-github-pull-request: true`) and once afterwards to open or update the
release PR (`skip-github-release: true`). Do not collapse them.

A single invocation does both, and the PR half then runs while the release it
just cut is still a **tagless draft** — `"draft": true` in the config, and a draft
release creates no tag ref. With no tag to read, that half falls back to the
previous release as its baseline and re-proposes the version being released,
opening a phantom PR whose compare link reads `vX.Y.Z...vX.Y.Z`. That is
[#5](https://github.com/yschimke/compose-preview-vscode/pull/5), which happened
on the very first release.

`update-release-pr` also skips when a release was cut but publishing failed —
same reason: the baseline is still stale.

**Known gap:** an ordinary push merged during a release holds a separate
concurrency slot, so it can still run the PR half against a stale baseline.
Upstream guards this with `.github/scripts/release-pr-race-guard.sh`; this repo
does not, on the grounds that it releases rarely and merge bursts are unlikely.
If a duplicate release PR ever shows up, that is the cause — port the guard.

### Tags are `vX.Y.Z`

`include-component-in-tag: false` in `release-please-config.json` is load-bearing,
not tidying. release-please derives a *component* from `package-name`, and with
the default (`true`) it would tag `compose-preview-v1.47.0`. `release.yml` parses
the version as `${TAG_NAME#v}`, the `Plugin Pin` and install docs assume
`vX.Y.Z`, and the upstream repo uses the same shape. Removing the flag does not
produce a wrong version — the tag/`package.json` guard fails the release
outright — but it does block it.

### Secrets

Two repository secrets, both required to publish:

| Secret | What it is |
| --- | --- |
| `VSCE_PAT` | Azure DevOps PAT for publisher `yuri-schimke`, scope **Marketplace → Manage** |
| `OVSX_PAT` | Access token from open-vsx.org for the `yuri-schimke` namespace |

They cannot be copied from another repository — GitHub never exposes a secret's
value through the API, and this account has no org-level shared secrets. Set them
under **Settings → Secrets and variables → Actions**. If either is missing the
publish job fails immediately with a step that names it, rather than skipping
quietly.

### What the release checks before it ships

- **The pinned plugin still resolves on Maven Central.** `Plugin Pin` checks this
  when `plugin-version.json` changes; the release re-checks it, which catches a
  pin that was fine at merge and got yanked before shipping.
- **The daemon-launch reader matches the pinned plugin's schema.** The extension
  checks `DAEMON_DESCRIPTOR_SCHEMA_VERSION` against the machine-readable schema
  metadata published with that exact `daemon-launch-builder` release, and scans
  its own TypeScript tree for unregistered copies of the version constant.
- **The daemon pin is the one the pinned plugin resolves.** `Plugin Pin` reads the
  `compose-preview-daemon-bom` import out of the plugin release's published POM, so
  a `composeAiPlugin` bump cannot leave the fixture source pointing at a daemon
  release that plugin never speaks to.
- **The tag matches `package.json`.** A mismatch means the tag was cut by hand;
  stamping over it would publish a VSIX whose version is not the one in the
  repository.
- **The built `src/version.generated.ts` carries the pinned plugin version**, so a
  broken generator fails the release rather than a user's build.
- **The GitHub Release stays a draft until all three VSIXes are attached**, so
  `/releases/latest` never points at a version whose asset has not uploaded.

Marketplace publishing runs in parallel with attaching the asset — the two
distribution channels are independent, and neither blocks the other. Both publish
steps treat "already published" as success, so re-running `release.yml` via
`workflow_dispatch` over a partly-published tag completes the half that failed.
That is the recovery path for a missing secret or a marketplace outage.

## Dependency updates

Renovate, configured in `renovate.json` at the repo root, extending the shared
preset [`yschimke/renovate-config`](https://github.com/yschimke/renovate-config).
The preset owns the schedule, the grouping-by-release-train philosophy, the
kotlinx `-compat` filter, `rangeStrategy: pin`, and automerge of minor/patch once
CI is green. Repo-specific rules go in this repo's own `packageRules`, which are
appended after the preset and therefore override it.

**One config file, at the root.** Renovate refuses to run at all if it finds more
than one of `renovate.json`, `.github/renovate.json`, `.renovaterc` and friends —
it fails with "Found multiple config file names" rather than picking one. Do not
add a second one.

**Renovate also handles GitHub Actions** (the preset has a `github-actions`
group), so there is deliberately no `dependabot.yml` here. Upstream
`compose-ai-tools` splits the work the other way — Dependabot for actions,
Renovate with `github-actions` disabled — because it predates the preset. Do not
copy its `dependabot.yml` across: two bots on the same files means duplicate PRs.

These updates remain held or require review:

| Held | Why |
| --- | --- |
| `playwright` + `@playwright/test` | Playwright bundles its own Chromium, and every baseline on `preview/main` was captured with this one. A bump invalidates the whole set at once and the next PR's visual diff reports fake changes on every fixture. Adopt a new Playwright and republish baselines **in the same change**. Grouped so the two halves cannot desync, and `automerge: false` because a bot cannot do the baseline half. |
| `@types/vscode` | Has to stay in step with `engines.vscode`. Bumping the types alone compiles against APIs older editors lack; bumping both drops users. A support-policy call. |
| `@types/node` | Held below 23: the extension runs on VS Code's Electron Node, and the `engines.vscode` floor (1.115.0) ships Electron 39.8.5, Node 22.22.1. Raise the ceiling with the floor. package.json still carries the 26.x that predates the rule; Renovate does not roll it back. |
| `engines.vscode` | Renovate is switched **off** for it, not merely gated. It is a semver *range* matched against the running editor, so the preset's `rangeStrategy: pin` produced a bare `1.135.0` in [#11](https://github.com/yschimke/compose-preview-vscode/pull/11) — which VS Code reads as *only* 1.135.0, and every later editor then refuses to load the extension ("Extension is not compatible with Code 1.138.0"). It broke both Electron suites the day stable moved past the pin, on `main` as much as on any branch. Keep the caret; `src/test/extensionManifest.test.ts` fails if it is ever pinned again. |
| `plugin-version.json` | Renovate tracks the pin through a custom manager and opens a separate PR that auto-merges once CI is green. It looks the version up as `compose-preview-plugin`, not the `.gradle.plugin` marker or `compose-ai-tools-bom`: Renovate never queries Maven Central for a `.gradle.plugin` name, and `compose-ai-tools-bom` publishes even when `gradle-plugin/` was skipped, whereas `compose-preview-plugin` publishes in lockstep with the plugin marker. The derived `composePreviewDaemon` pin and protocol fixtures must still be synchronized against that release BOM; CI verifies both, and `sync-daemon-pin.yml` writes both on the `renovate/compose-ai-tools` branch (`scripts/check-daemon-pin.mjs --write`, then `scripts/sync-protocol-fixtures.sh`), pushes them as `github-actions[bot]` and dispatches the required checks on the new head, since a `GITHUB_TOKEN` push starts none. That bot is in `gitIgnoredAuthors`, so Renovate keeps the branch as its own and still automerges it. |

The first two are dashboard-gated rather than disabled, so the upgrade stays
*visible* and is taken deliberately.

## Conventional commits

Commit subjects and PR titles use conventional-commit prefixes (`fix:`, `feat:`,
`docs:`, `test:`, `ci:`, …), matching the upstream repo's convention.
