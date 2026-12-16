# PinHive release and rollback

Current development review names are `release/review-wallet-enabled-v0.9.37-connect49-development` and the external `PinHive-wallet-enabled-v0.9.37-connect49-development-source-review.zip`. These names describe source following the 0.9.37.49 builds. No new packet or executable is approved. Preserve earlier .41 and .44 evidence and both verified .49 builds. Reconcile the website manifest, source and embedded asset commitments before a separately approved [Windows build](../connect/packaging/WINDOWS.md). Neither a private launcher nor its unsigned private MSIX is a distribution artifact.

**Primary product: wallet-enabled.** A guest uses this same build without connecting a wallet. MOOP Verified unlocks eligible features for the session. Local node authority remains separate. The restricted-wallet-free profile is for security recovery only. Both use the same source and retain the privileged local interface boundary. No deployment is authorized.

## Offline qualification and source inventory

From the development root in Git Bash, run `bash tools/preview.sh qualify` with IPFS Desktop and Connect closed normally, hardware wallets disconnected and protection enabled. This uses the existing reviewed runtime and offline Edge profiles. On a source-review machine with an already trusted compatible Node and dependencies, `node tools/qualify-offline.mjs` selects the non-browser groups only. Neither command stages, installs or publishes. The scripts use temporary fixtures, including throwaway Git objects for the publication guard.

The report counts passed, failed, skipped and blocked cases separately. Exit 1 means a failure or incomplete run. Exit 2 indicates outstanding gates or skipped cases. A Windows approval mismatch or a retained packet for different website bytes still prevents release. Missing packets must be supplied and verified separately. Native UI, listeners, downloaded publication fixtures, live nodes and actual package generation are outside the command. Do not enable broad Edge or node overrides. A passing offline run cannot authorize publication.

The private source catalog now covers 190 paths including the hook implementation, synthetic tests and offline command. Its canonical SHA-256 is `8517114d6c22bc32961da6b31b4652d3163c377e03221d1a288f6e7fe93e5e53`. Git metadata and checkout attributes remain outside the ZIP. Use the actual checkout for line-ending and installed-hook verification. The existing source-review archive scan still permits only the previously reviewed exact diagnostics line and scans the remaining bytes.

### Baseline publication inspection at 5d85f61

The unchanged guard accepted 189 of 200 tracked blobs. Review of all eleven other paths found one privacy correction and ten non-secret matches. No credential values are recorded. This classification grants no exception to future edits.

| Affected source | Interpretation and disposition |
|---|---|
| `connect/DEVELOPMENT.md` | Machine-specific checkout path. Replaced with a repository-root instruction. Old commits retain the original bytes. |
| `companion/server.mjs` | Runtime authorization function result. |
| `connect/pinning/operation-review.mjs` | Public MOOP contract reference in the access payload. |
| `connect/tests/peers.mjs` | Runtime peer authorization reference from a disposable fixture. |
| `docs/FOUNDING_HIVE.md` and `founding/service.mjs` | Documentation example and implementation use an environment variable reference. |
| `js/vendor/ethereum-and-cid.js` | Minified authorization assignment. Exact reviewed vendor SHA-256 independently matched. |
| `tests/companion.test.mjs` and `tests/founding.test.mjs` | Generated header templates with runtime fixture variables. |
| `tests/diagnostics.test.mjs` | Intentional synthetic redaction input and a reference to it. |
| `tools/release-evidence.mjs` | The private-key detector expression resembled an assignment. Named the detector separately and expanded PEM coverage with regression tests. |

Nine unchanged baseline files remain sensitively matched. Continue to block their publication when changed until the exact edits pass review. The master hook checks actual changed blobs and outgoing history. The linked Pages tree requires a separately approved deployment selection. No installed guard, remote setting or approval list changed.

## Download availability

Settings → Downloads is the only place to offer the Connect installer. Storage → Personal, installation help, connection settings and Getting started lead there. The Windows control has no destination and stays disabled. The development version is identified separately from any downloadable version. Do not show a projected size as an actual download. IPFS Desktop links go to the [official installation guide](https://docs.ipfs.tech/install/ipfs-desktop/) in a separate tab. Official availability alone does not establish Connect compatibility. During offline preview, external navigation is blocked.

Before any offer, require independently trusted signed metadata, publisher, version, architecture, SHA-256, measured bytes, expiry and release sequence. The release-record comparison includes these display fields, checks independent copies and rejects time regression after a channel review. It never authorizes distribution. The private49 staging profile is restricted to unsigned folder-to-package comparison. Keep the lab identity, restricted content build and experimental themes out of public delivery. See [installer preparation](../connect/packaging/WINDOWS.md#first-installable-candidate-preparation).

Before enabling downloads, independently verify the approved signed package and its release record, actual installation, removal, authenticated updates, downgrade protection, the supported Desktop and Kubo pair, and the delivery channels. Update the status and verification instructions together. Never point the control at a private folder or rehearsal MSIX. See the [current Windows proposal](CONNECT_OPENING_REVIEW.md#final-interface-and-windows-proposal).

## Local publication guards

**Active on this machine since 15 December 2026.** The main checkout and linked Pages directory use the same Git hooks directory. No extra command is needed for ordinary add, commit and push. For this installation run only the check command below. The install command is for separately authorized setup on a new checkout. Run from the reviewed master root in Git Bash. Keep the approved Node runtime and protection intact. Check for existing local customizations before installing. Do not use a copy supplied by an untrusted branch.

```bash
bash tools/preview.sh check &&
./connect/.build/67307f9192097c41/runtime/node.exe tools/publication-hooks.mjs check
```

Only after approval of the exact guard, Pages and release modules, the owner can install and recheck with

```bash
bash tools/preview.sh check &&
./connect/.build/67307f9192097c41/runtime/node.exe tools/publication-hooks.mjs install &&
./connect/.build/67307f9192097c41/runtime/node.exe tools/publication-hooks.mjs check
```

Setup writes two executable shell hooks and three pinned source copies under the shared Git hooks directory. It uses exclusive creation, rechecks installed bytes, accepts identical copies and refuses conflicting hooks, links or a hooks-path override. Other hooks and Git configuration stay untouched. Partial installation is possible on interruption. Re-run check before use. For an update or removal, stop publication and have the owner compare the installed files with the prior reviewed set. Preserve unrelated hooks and local evidence. Never delete mismatched files automatically.

After activation retain the usual add, commit and push sequence for master. The first guard examines changed index objects, including forced additions and rename destinations. The second reads the advertised destination and every new commit on the exact linear fast-forward from the known origin tip, including messages and content subsequently removed. Messages are checked at push time. Inspect messages yourself before committing. No-op pushes, custom indexes, new branches, tags, multiple updates, merges, stale tracking tips, remote rewrites, symlinks and unknown formats require review. Refresh stale tracking information through the owner's normal trusted process before retrying.

The guard checks up to 100 commits, 1,000 changes and 32 MiB of changed blobs per revision, with a 4 MiB individual bound. It rejects unusual paths, credential patterns, private state, diagnostics, package files, executable modes and unreviewed binaries. Only three hash-pinned PNGs are recognized. Git for Windows, its shell utilities and the retained Node runtime must remain available. On refusal inspect changes privately. Never paste the diff or credentials into a ticket. A real exposure requires stopping publication and rotating affected credentials.

For Pages, continue using the separate linked tree and verified artifact instructions below. Both the hook's fixed production selection and the independent Pages approval must match. Both remain closed. A future authorized release must satisfy the exact manifest, current source or approved rollback, primary profile, complete site tree, CNAME, empty .nojekyll and parent checks. Update reviewed local copies when retiring an approval. A valid-looking tree alone cannot authorize publication. No deployment is authorized here.

**Limits.** Hooks depend on local installation, trusted Git and an uncompromised computer. They can be removed, skipped, disabled or redirected and do not cover web edits, other clones or arbitrary secret formats. They do not retroactively scan history or interpret disguised data. Inspect high-risk changes independently. After a fresh clone check setup again. No CI or remote settings have been changed.

For owner approval, enable [GitHub repository push protection](https://docs.github.com/en/code-security/concepts/secret-security/push-protection) for supported secrets and restrict bypass where available. This is a server-side refusal after transmission. A [push-triggered workflow](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#push) can detect a bad push only after GitHub receives it. Prefer a pinned, read-only check from an independently trusted revision, with complete history, no repository secrets, no execution of proposed code and no artifact uploads. Compare changed objects and deployment inventory independently. [Required checks](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) can gate a protected merge but may require changing the direct push workflow. Do not let CI publish or treat a post-push check as a Pages gate.

## Synthetic MOOP preview

For the mobile-first comparison, run this in Git Bash on the development laptop after the safety checks below.

```bash
cd ~/Desktop/pin_hive_website/pin_hive/pin_hive && bash tools/preview.sh themes
```

The four circles in the header select Quantum Hive, Cyber Forest, Digital Network and Bloom Hive, in that order. Hover or focus for names. Tab to the selected circle and use the arrow keys, Home or End. Escape dismisses the name. The ring marks the selection. Each circle has a 44 × 44 CSS pixel target. The group moves below the logo on very narrow screens. Try changing themes with a CID in progress. The choice follows navigation and reloads in this disposable profile. Changing themes keeps your work in place. Reloading the page resets temporary application state and closing the preview discards the profile. Interactive Edge follows actual window resizing. Automated tests retain deterministic dimensions. Choose Explore to browse community requests.

The default opens Pin with a synthetic verified wallet. Append one option to `themes` for a different starting point, such as `themes opening` for guest setup, `themes insufficient` for the access restriction, `themes verified` for Personal or `themes directory` for a generated archive. The signed dashboard and preservation receipt are separate in-memory browser test fixtures. This command never grants local access.

The shared header carries the tagline above the CID workspace. In the intercepted preview the connection strip also displays the offline restrictions. The four palettes stay in that preview. Bloom Hive uses aqua surfaces, lemon selection and pink actions. Only a palette name can be saved by the selector. The selector has no authority over wallets, pairing, viewer frames or preservation. Keep the comparison and the offline notice out of both distributed profiles and the embedded website. Try `bash tools/preview.sh themes PinHive` to inspect a generated static example, then select Source. The isolated frame has its own scroll area. Text and folder listings follow the Pin workspace.

For the complete viewer tour use `bash tools/preview.sh themes directory`. Switch between List and Grid, open assets and choose Thumbnails. Go back to the root, choose Preview index.html, then Source and Info. Open README.txt for a plain file. On phones Details is below the content. Copy CID uses only the preview clipboard. Save file is deliberately blocked here. The separate automated Edge tests compare downloaded synthetic files byte for byte. Preserve selects the displayed CID for a separate decision. No pin occurs in this preview.

For the offline Connect opening prototype run `bash tools/preview.sh opening` from the application root in Git Bash. Press Connect in Storage → Personal. The preview models a welcome request and displays the next steps. It starts no companion, registers no handler and cannot grant node access. Use the existing app-first instructions for any separately approved Windows trial.

In Git Bash from the application root run `bash tools/preview.sh guest`. Choose one option per run. `guest`, `insufficient` and `verified` open Storage → Personal. `personal` is a guest shortcut. `viewer` opens Pin with MOOP Verified and an empty, focused CID field. Type a public CID or paste a plain-text IPFS URL and press Enter. Select all to replace it. `directory` supplies a generated PinHive archive for folder and index navigation. `PinHive` and `MOOP` open the corresponding synthetic website. Close the window before switching. `check` performs the preflight only.

The launcher checks the retained Node runtime hash, both Bitdefender services and whether Connect or IPFS is running. It opens installed Edge in a disposable offline context with extensions disabled. The preview uses the current wallet-enabled website, a public node adapter without local authority and a reserved invalid origin. The synthetic wallet accepts ownership verification only. No listener, real provider or release build is needed.

Keep hardware wallets disconnected, IPFS Desktop and Connect stopped and Bitdefender enabled. Confirm active protection and no new detection in the console before and after. Stop on any alert or unexpected prompt. Leave quarantine and the remaining service alone. Use **only** the generated fixtures and the preview tab. Never enter real wallet details, import files or navigate elsewhere. The page is intercepted offline. This does not establish host network isolation for native testing.

In Windows PowerShell choose one mode on the first line. Run the entire block for each inspection. Close the preview tab and wait for PowerShell to return before changing modes. No administrator session or changes to host settings are needed.

```powershell
$mode = 'guest'  # guest, insufficient or verified
& {
  $ErrorActionPreference = 'Stop'
  # Begin in the application root beside package.json.
  if (!(Test-Path -LiteralPath '.\tools\preview-access.mjs' -PathType Leaf)) { throw 'Open PowerShell in the PinHive project root.' }
  $node = '.\connect\.build\67307f9192097c41\runtime\node.exe'
  if ($env:NODE_OPTIONS -or $env:NODE_PATH -or $env:PWDEBUG -or $env:PINHIVE_BROWSER) { throw 'Unexpected runtime override' }
  if ((Get-FileHash -LiteralPath $node -Algorithm SHA256).Hash -cne '0F5ADBD4CE3862A1E2105A32F0EEEF8343CE57292547CA2E41B2F82FFB86DC73') { throw 'Runtime mismatch' }
  if (@(Get-Service -Name VSSERV,BDProtSrv | Where-Object Status -eq Running).Count -ne 2) { throw 'Check protection' }
  # For a synthetic static site replace the next line with one of these.
  # & $node .\tools\preview-access.mjs verified PinHive
  # & $node .\tools\preview-access.mjs verified MOOP
  & $node .\tools\preview-access.mjs $mode
  if ($LASTEXITCODE -ne 0) { throw 'Preview failed. Stop here.' }
  Get-Service -Name VSSERV,BDProtSrv | Select-Object Name,Status
}
```

| Mode | What to inspect in Storage → Personal and the wallet menu |
| --- | --- |
| `guest` | No provider. The setup guide, contribution plan and safety information remain available. The private panel stays locked. |
| `insufficient` | A generated account holds one base unit below 1 MOOP. The menu shows **Insufficient balance**. The private panel stays locked. |
| `verified` | A generated account holds exactly 1 MOOP. The harness clicks **Verify ownership** and signs only that synthetic challenge. Look for **MOOP Verified** and the open dashboard. Node readings stay unavailable. After five minutes or a reload the proof is gone. |

All three modes allow public browsing and basic CID checks. The guest setup label refers to the node connection. A verified wallet gives no local node access. Clipboard button actions stay in memory. File selection, downloads, external page requests and transaction or publication signing are outside this preview. The key stays in the temporary Node process. Close the window to discard the profile. Do not switch to the ordinary development server or a regular browser profile as a fallback.

## Profile and packet verification

The primary website, new manifest and private packet use the wallet-enabled profile in their directory names. The immutable schema 1 releases pinhive-v0.9.34 and pinhive-v0.9.35 and the old review-v0.9.35 packet are restricted-wallet-free history only. Their unlabelled paths are never selected for deployment. Preserve them and their original hashes. Use the checked runtime under the same protection prerequisites.

```bash
sha256sum release/pinhive-wallet-enabled-v0.9.37/manifest.json
./connect/.build/67307f9192097c41/runtime/node.exe --permission --allow-fs-read=. tools/release.mjs verify wallet-enabled 0.9.37
./connect/.build/67307f9192097c41/runtime/node.exe --permission --allow-fs-read=. tools/release-evidence.mjs verify
```

The synthetic preview is the only current operator browser procedure. Do not run a server to inspect wallet behavior. The restricted profile has a separate loopback verification harness for future approved use.

## Build and verify locally

Stage 39A workspace note. The standard retained `release/pinhive-v0.9.31` now verifies against the signed-audit manifest beginning `70e66768`. The pending development source differs. Preserve that artifact and keep review-branch source separate from website publishing. Use the release source equality check before selecting any future artifact.

The following full release workflow is for a separately authorized clean environment. It involves downloads, executable tooling, Git inventory and additional browser tests. It was **not** run under the current hold. For 0.9.34 the checked-in full bundle remains separate from `js/vendor/verification.js`. Use the locked Windows x64 esbuild tool through `node tools/build-verification.mjs --check` only when cleared. In a clean build folder without that generated output, `--create` creates it exclusively. Compare against the approved verification digest and retain the complete license set. No fallback install is allowed. See the candidate record for the scoped checks performed.

```sh
npm ci
npm ls ws --all
npm audit --json
npm run build:vendor
npm test
npm run test:browser
npm run release:build
npm run release:verify
```

Supply the original public publication JSON fixture through `PINHIVE_PUBLICATION_FILE` to run its exact-byte import/export regression without a skip. Use the independently verified revision-one bytes. Keep live keys, service credentials, and Kubo outside the test environment. Compare the regenerated vendor files with the reviewed release sources.

The package scripts `release:build` and `release:verify` select wallet-enabled. The underlying release CLI requires an explicit profile. Use `build restricted-wallet-free` only for a separately requested new recovery candidate. Both create a fresh `release/pinhive-<profile>-v<version>/` with a schema 2 manifest covering profile, intended target, asset hashes and headers. Text is canonical LF. An existing directory, missing module, modified policy, incorrect profile or digest mismatch must stop selection. The pinned vendor bundles are different. No build establishes release approval.

Run `node tools/release.mjs check-paths` to check the tracked inventory separately. The check reports a count and reads no file contents. Review flagged filenames locally. The check complements the explicit public allowlist and a history and content review. Keep real encrypted environment files private. Use the documented `.env.example`, `.env.sample` or `.env.template` naming for public placeholder templates. The matching `.gpg` and `.age` forms are reserved for encrypted templates that contain synthetic material only.

The Pages workflow selects the standard versioned directory and checks it against the source being approved. The signed-audit candidate originally had a separate suffix. Use the verified manifest digest to identify the retained artifact. Live external audit discovery remains disabled.

```sh
node --input-type=module -e "import { verifyRelease } from './tools/release.mjs'; console.log((await verifyRelease('release/pinhive-v0.9.30-audit-discovery', '0.9.30')).files.length, 'verified public files')"
```

The build writes the final size of the allowlisted `site/` bytes into a fixed-width HTML field and verification checks it against the manifest. The development server calculates the same size from the current source when serving its HTML and retains the local connection policy. A source tree with missing release inputs shows “Build size unavailable.” Release CID and independent copy counts require separately verified evidence. The immutable site contains no embedded CID for itself.

```powershell
Get-FileHash -Algorithm SHA256 release/pinhive-wallet-enabled-v0.9.37/manifest.json
```

Publish **only** the contents of `site/`. It contains the entry HTML, CSS, referenced logo, frontend modules, trusted checkpoint module, checked-in browser bundle and attribution notices. The sibling `manifest.json` is release evidence and `headers.json` is an operator input. They stay outside the web root. Git exclusions protect developer files from staging. Packaging uses a separate positive allowlist and never copies a directory from the source tree wholesale. Review the approved frontend files for accidental secrets and verify the artifact from a separate copy before publishing. The manifest compares a set of bytes with a record. Record or distribute its digest through an authenticated channel separately from the artifact.

The production preservation audit source remains unset pending public discovery qualification. Any future activation requires approval of the dedicated name, verifier fingerprint and checkpoint. The opt-in local gateway is served only by the development server. The release artifact must exclude that override and all loopback access. Keep signing keys, enrollment details and unpublished observations out of the website. [Audit discovery and pilot configuration](COMMUNITY_FEED_PROTOCOL.md#automatic-discovery-and-trust)

The 128 × 128 transparent PNG is a checked-in derivative for the header and favicon. The release copies its bytes and needs no image encoder. The original 1,254 × 1,254 PNG retains its embedded provenance chunk in source. Only the derivative is on the current public allowlist. The retained v0.9.27 artifact retains its original image and manifest.

## GitHub Pages test host

Keep development source on `master`. Public visibility does not establish the owner's intended license. Publish the verified contents of `release/pinhive-<PROFILE>-v<VERSION>/site/` at the root of the separate `gh-pages` branch. The two hosting-only files are an empty `.nojekyll` and `CNAME` containing the exact approved bytes `pinhive.xyz` with no trailing newline. Both stay outside the application manifest and IPFS directory. The publishing tool preserves the approved CNAME in updates and rollbacks and verifies HTTPS at the custom domain. [GitHub Pages source settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

The initial branch-based deployment at `5b135487` served the development repository root. The v0.9.29 cutover to `gh-pages` passed the live audit at commit `0a3f5620dcf0346bc16820870284622f13d1e4c9`. The operator subsequently reported that v0.9.30 is served from the custom domain. GitHub Pages remains a test host. The approved `headers.json` stays outside its web root. The custom origin's actual response policy, same-origin rollback and independent discovery remain Stage A gates. [Pages deployment run](https://github.com/GeoffStengel/pin_hive/actions/runs/48156225841) · [Follow-up audit](QUALITY_AUDIT.md#v0929-live-pages-follow-up)

**Hold.** No entry in the independently reviewed approval list in tools/pages.mjs is active. Every Pages command requires the approved origin, target, profile, version, manifest SHA-256 and forward or rollback action. Production accepts only wallet-enabled. Recovery accepts only restricted-wallet-free. Neither a CLI argument nor a candidate digest authorizes release. Register an exact approval only after independent review of the revision, security gates and host policy and explicit owner approval. The following historical workflow is for subsequent separately authorized work.

### One-time owner setup

Use this reference for initial setup on a new checkout. PinHive already has a dedicated publishing branch from the v0.9.29 cutover. Keep both worktrees closed to concurrent edits during each publishing operation. If Pages still serves `master` in another setup, hold pushes to that branch until cutover is verified.

1. Review and commit development changes locally on `master`. First compare the list to the independent inventory, resolve all pre-existing tracked paths outside that list and inspect history as described in [source publication](BETA_REVIEW.md#owner-publication-after-approval). A source-only ZIP does not remove prior files from Git. Check filenames before reviewing staged contents. Stage only reviewed changes, including new tooling and tests, and repeat the path check before committing.

   ```bash
   (
     set -e
     test "$(git branch --show-current)" = master
     node tools/release.mjs check-paths
     git status --short
     git diff --cached --quiet
     sha256sum --check --strict "${REVIEWED_SOURCE_SUMS:?Supply the independently verified source.sha256 path}"
     git --literal-pathspecs add --pathspec-from-file=tools/release-source.txt
     git diff --cached --check
     git diff --cached --name-status
     node tools/release.mjs check-paths
     git diff --cached --stat
     git diff --cached
   )
   ```

   After reviewing the staged changes, run this separately.

   ```bash
   test "$(git branch --show-current)" = master &&
     node tools/release.mjs check-paths &&
     git commit -m "Prepare PinHive publishing"
   ```

2. Select the reviewed release and create a separate linked worktree for a new `gh-pages` branch. A branch is a pointer to a line of commits. An orphan branch starts without a parent, and a linked worktree lets you use it while the original folder stays on `master`. Git shares its object store between worktrees. The publishing folder will contain roughly one copy of the public site plus Git bookkeeping.

   ```bash
   TARGET=${APPROVED_TARGET:?Supply production or recovery}
   PROFILE=${APPROVED_PROFILE:?Supply the approved profile}
   VERSION=${APPROVED_VERSION:?Supply the separately reviewed release version}
   SHA=${APPROVED_SHA256:?Supply the independently approved manifest digest}
   PAGES=../pinhive-pages
   ROLLBACK=()
   (
     set -e
     node tools/pages.mjs check "$TARGET" "$PROFILE" "$VERSION" "$SHA"
     REMOTE_PAGES=$(git ls-remote --refs origin refs/heads/gh-pages)
     if [ -n "$REMOTE_PAGES" ] || git show-ref --verify --quiet refs/heads/gh-pages; then
       echo 'gh-pages already exists. Review its history and use the existing-branch procedure.'
       exit 1
     fi
     git -c core.autocrlf=false worktree add --orphan -b gh-pages "$PAGES"
   )
   ```

   Use the separate folder only for publishing. If an independently reviewed publishing branch already exists remotely and you have no local copy, use `git fetch origin` and `git -c core.autocrlf=false worktree add -b gh-pages "$PAGES" origin/gh-pages`. If the local branch already exists, use `git -c core.autocrlf=false worktree add "$PAGES" gh-pages` only when it has no other registered worktree. Stop if the branch is derived from `master`, contains unreviewed commits, or differs from the expected release layout.

3. Follow the publish steps below to push the first verified `gh-pages` commit. Once the approved branch exists on GitHub, open **Repository → Settings → Pages → Build and deployment**. Select **Deploy from a branch**, then **gh-pages** and **/(root)**. Save. Wait for the managed Pages run for that commit before checking the live site. Verify the configured source before resuming `master` pushes. [GitHub Pages source settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

### Publish the selected release

For subsequent releases, verify the new local artifact and substitute its version and independently reviewed digest. Set `ROLLBACK=()`. From `master`, check the linked worktree and bring it up to date before preparing files. The first orphan publication skips this block.

```bash
(
  set -e
  node tools/pages.mjs check "$TARGET" "$PROFILE" "$VERSION" "$SHA" "${ROLLBACK[@]}"
  MASTER_GIT=$(git rev-parse --path-format=absolute --git-common-dir)
  PAGES_GIT=$(git -C "$PAGES" rev-parse --path-format=absolute --git-common-dir)
  test "$MASTER_GIT" = "$PAGES_GIT"
  test "$(git -C "$PAGES" branch --show-current)" = gh-pages
  PAGES_STATUS=$(git -C "$PAGES" status --porcelain --untracked-files=all --ignored=matching)
  test -z "$PAGES_STATUS"
  git fetch origin
  git -C "$PAGES" -c core.autocrlf=false merge --ff-only --no-overwrite-ignore origin/gh-pages
)
```

Stop on any failure. Review a dirty or divergent worktree before taking further action.

Prepare and verify the actual index. The Git conversion setting here applies to the single stage command. The index check compares raw Git blob hashes and modes with the approved bytes even if another conversion rule is present. A prepare failure leaves Git untouched. If copying is interrupted, review the partial publishing folder before resuming. Keep the verified artifact intact.

```bash
(
  set -e
  node tools/pages.mjs prepare "$TARGET" "$PROFILE" "$VERSION" "$SHA" "$PAGES" "${ROLLBACK[@]}"
  git -C "$PAGES" -c core.autocrlf=false add -A -- .
  node tools/pages.mjs verify-staged "$TARGET" "$PROFILE" "$VERSION" "$SHA" "$PAGES" "${ROLLBACK[@]}"
  git -C "$PAGES" diff --cached --stat
)
```

Once staging passes and you have reviewed the result, commit from the linked worktree. Then verify and push only the exact object selected by the verifier. The explicit destination keeps the development branch outside this operation. A normal push rejects a conflicting remote update. Stop on rejection and review the remote change.

```bash
node tools/pages.mjs verify-staged "$TARGET" "$PROFILE" "$VERSION" "$SHA" "$PAGES" "${ROLLBACK[@]}" &&
  git -C "$PAGES" commit -m "Publish PinHive v$VERSION"
```

After publication approval, run the verified push separately.

```bash
(
  set -e
  APPROVED_COMMIT=$(command node.exe tools/pages.mjs verify-commit "$TARGET" "$PROFILE" "$VERSION" "$SHA" "$PAGES" "${ROLLBACK[@]}")
  [[ "$APPROVED_COMMIT" =~ ^[0-9a-f]{40}([0-9a-f]{24})?$ ]]
  git -C "$PAGES" push --no-follow-tags origin "$APPROVED_COMMIT:refs/heads/gh-pages"
)
```

The helper checks the repository and both origin URLs, the clean `master` checkout, and the separate `gh-pages` history. A missing build, wrong version or digest, changed source, unexpected or ignored file, staged byte difference, or extra outgoing commit stops the relevant step. For updates it checks the previous worktree against its Git tree before removing any obsolete allowlisted file. It never stages, commits, switches branches, fetches, pushes, or changes settings.

Windows Git Bash uses the Node executable directly for command substitution. A `node` alias or wrapper that invokes `winpty` expects terminal output and can fail with `stdout is not a tty`. On macOS or Linux use `command node` in the same command. The push still uses the exact verified commit.

### Verify the test site after each deployment

Run once after the managed Pages run succeeds. It uses normal TLS validation, no redirects, bounded response sizes and one request per approved path. It reads the application bytes once and checks representative development-only paths for `404`.

```bash
node tools/pages.mjs verify-live "$TARGET" "$PROFILE" "$VERSION" "$SHA" "${ROLLBACK[@]}"
```

The verifier now requires the exact final URL, approved response headers on 47 primary assets and 11 representative HEAD errors (44 assets and 14 errors for recovery), expected MIME types, identity transfer and matching bytes. Cache policy must require revalidation or prevent storage. It refuses redirects, cookies, origin-data clearing, unsolicited preloads and stale-serving extensions. A missing header fails even when every byte is correct. The request budget remains one attempt per path, with ten seconds per request and two minutes overall. No automatic retries. HEAD cannot establish the content or policy of a GET error.

Open `https://pinhive.xyz/` in a fresh browser profile without wallet extensions. Check the displayed version, navigation and Explore checkpoint. Record the Pages run, verified commit, digest and time. If any path or hash differs, stop and inspect the configured source and the completed run. Apply the separate HTTPS host qualification below before Stage A.

### Roll back without rewriting history

The [script-free withdrawal proposal](PUBLIC_WEBSITE_CANDIDATE.md#withdrawal-and-restoration-rehearsal) is available only for offline review. It has no publication command. Obtain separate approval for exact maintenance bytes and actual hosting controls before relying on it. Verify both fresh and returning tabs and preserve saved data. Reject stale modules, service workers, redirects or any reappearance of signing or local permissions.

No previous production release or recovery artifact is approved for rollback. Use a separately reviewed, explicitly profiled recovery candidate or the approved withdrawal procedure if required. No historical artifact may be renamed or relabelled to bypass selection.

For later updates, keep a separately approved prior wallet-free artifact, manifest hash and host policy. With explicit authorization select a profile-labelled schema 2 recovery artifact older than the current release. Set `TARGET=recovery`, `PROFILE=restricted-wallet-free`, its exact `VERSION` and `SHA`, set `ROLLBACK=(--rollback)` and follow the same owner-controlled preparation, staging and exact commit checks. Verify the rollback target, including both metadata files, on the same origin. Use a new fast-forward commit. Confirm the displayed version, CSP, errors, signed imports, wallet exclusion and retained local state in fresh and returning profiles. Never reset history, copy the working tree or move IPNS as part of this procedure. Set `ROLLBACK=()` for the next forward release.

### Git safeguards and their limits

- For `master`, the path check sees tracked and staged filenames, including force-added ignored paths. Review staged content and relevant history separately. Filename rules cannot detect a secret embedded in an approved source file. GitHub push protection is useful for supported credential patterns and has coverage and bypass limits. [GitHub push protection](https://docs.github.com/en/code-security/concepts/secret-security/command-line-push-protection)
- The [local publication guards](#local-publication-guards) supplement these explicit checks. This release procedure does not install hooks. Check each clone separately. [Git hooks](https://git-scm.com/docs/githooks)
- For `gh-pages`, consider server-side rules that block force pushes and deletion, require linear history, and limit writes where your repo plan and ownership type support it. Review administrator bypass settings. A rule requiring pull requests or status checks changes the owner workflow and should only be enabled with a corresponding tested process. Branch rules can enforce Git operations. PinHive's local checks establish artifact bytes. Direct Git pushes or administrator changes can bypass the local sequence. [GitHub protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)

## Canonical IPFS release importer

Use this approved specification to calculate the immutable directory CID of a verified release. Set `SITE` to that release's `site/` directory only. Keep `manifest.json` and `headers.json` outside the directory. Run the appropriate version of `release:verify` and check its manifest digest before hashing. Use a verified Kubo executable with its own version-matched disposable repository, an explicit `IPFS_PATH`, offline mode, and no daemon or API endpoint.

```bash
ipfs --offline --timeout=45s --cid-base=base32 add \
  --only-hash --pin=false --recursive --quieter \
  --cid-version=1 --hash=sha2-256 --raw-leaves=true \
  --chunker=size-262144 --trickle=false --wrap-with-directory=false \
  --inline=false --preserve-mode=false --preserve-mtime=false \
  --max-file-links=174 --max-directory-links=1024 --max-hamt-fanout=256 \
  -- "$SITE"
```

| Kubo | Verified encoding configuration |
| --- | --- |
| v0.36.0 | Set `Import.UnixFSHAMTDirectorySizeThreshold=256KiB`. The version uses legacy link-size estimation and links-first DAG-PB field order. The command selects balanced layout with `--trickle=false`. |
| v0.43.1 | Set `Import.UnixFSHAMTDirectorySizeThreshold=256KiB`, `Import.UnixFSHAMTDirectorySizeEstimation=links`, `Import.UnixFSPBNodeFieldOrder=links-first`, and `Import.UnixFSDAGLayout=balanced`. The command also selects balanced layout. |

Require a known release to reproduce its recorded root before using a different Kubo version or importer configuration. Verify the artifact again after hashing. Keep the manifest digest and directory CID together in the release record. The former identifies the verification manifest, and the latter identifies the UnixFS directory. [Kubo v0.36.0 importer settings](https://github.com/ipfs/kubo/blob/v0.36.0/docs/config.md#import) · [Kubo v0.43.1 field ordering](https://github.com/ipfs/kubo/blob/v0.43.1/docs/config.md#importunixfspbnodefieldorder)

| Release | Verified manifest SHA-256 | Reproduced UnixFS directory CID |
| --- | --- | --- |
| v0.9.27 | `2ae7850a711be348ca02f34c818b87198ced1145505ce87f1f23af271afb24ee` | `bafybeigrhedwezntzzdq23iitp5mu253ljlw6js3nxlx2hv5wm3z426wou` |
| v0.9.28 | `902d31d6ab8ca7c5b1c27d276185cdc0fed0c7e9a457dcc73cb31a927eb07572` | `bafybeiayat3atn7fox4a57auhgglerpq2pfdtxbrcxee2zht3ptjbohpiq` |

Both Windows AMD64 versions reproduced both CIDs on repeat runs. Hash-only calculation writes no release blocks or pins. Independent preservation still requires a separately approved recursive pin, complete offline readback, and manifest verification on a separate node. Public availability needs independent retrieval evidence. [Eight-run verification record](QUALITY_AUDIT.md#v0929-research-milestones)

## Host policy and origin

Use a dedicated HTTPS origin for the initial read-only release. Serve only the manifest paths, serve the proper MIME type for each path, allow GET and HEAD, and return 404 for unknown paths including `/api/hive`. Do not proxy or fall back to another application for those paths. Configure the headers from `headers.json` on the real HTTPS service and use revalidation for stable URLs. Switch whole versions atomically to avoid mixing HTML and module versions. HTTP should redirect to HTTPS. Confirm the final certificate, hostname and chain, and configure HSTS for the dedicated host after verifying HTTPS. The supplied policy has no subdomain inheritance or preload directive.

| Control | Where it is enforced |
| --- | --- |
| Same-origin scripts, styles and images; restricted gateway connections; blocked native form submissions and unreviewed destinations | CSP in the document and in the HTTPS response policy |
| No framing | HTTP CSP frame-ancestors and X-Frame-Options |
| No referrer | Document meta policy and HTTP Referrer-Policy |
| Restricted camera, microphone, geolocation, payment, USB and Local Network Access where supported | HTTP Permissions-Policy |
| No MIME sniffing and HTTPS transport policy | HTTP X-Content-Type-Options and HTTPS Strict-Transport-Security |

Starting with v0.9.32 the public build also removes local-only HTML, packages `js/public-pinning.js` at the stable `js/local-pinning.js` path and includes only the two numeric display limits from the companion configuration. Source equality uses these transformations. Never publish the working tree or the packaged local website. The public policy omits loopback and denies native form submissions. Public host transport and frame protection must be measured at the final response. The development website has a separate policy for the supported local-site workflow.

The restricted recovery transformation strips provider and signing code and selects the verification-only bundle. The primary profile retains wallet discovery, signing, MOOP Access and offline inspection. Both require approved origin and response protections.

An IPFS CID subdomain or a dedicated DNSLink/IPNS hostname can give the site an isolated origin. Different CID subdomains also have separate browser storage and wallet permissions, so a new CID origin will not inherit an earlier origin's preferences. The gateway operator controls HTTP response headers, MIME types and TLS. Verify those before using a gateway for this beta. Shared path gateways put unrelated content on the same browser origin and are unsuitable for a wallet-capable PinHive deployment. Continue to distinguish external gateway navigation from the controlled offline Content Viewer. [IPFS gateway resolution styles](https://docs.ipfs.tech/concepts/ipfs-gateway/#resolution-styles) · [CSP specification](https://www.w3.org/TR/CSP3/)

## Verify the intended deployment after approval

1. Retain the previous immutable artifact, manifest, exact origin and header configuration. Confirm you can switch back without changing browser origins, publisher names or local node settings. Record the approved manifest's digest and release scope.
2. Deploy the selected artifact to the approved origin, then inspect its HTTPS response and redirects with normal certificate validation. In PowerShell, set `$origin` to the approved HTTPS origin without a trailing slash. Run the following and compare the headers with the candidate's `headers.json`. Verify that the stylesheet, entry module and checkpoint module also return their correct MIME types.

   ```powershell
   curl.exe --silent --show-error --head "$origin/"
   curl.exe --silent --show-error --head "$origin/js/script.js"
   curl.exe --silent --show-error --head "$origin/js/founding-checkpoint.js"
   curl.exe --silent --show-error --head "$origin/api/hive"
   ```

3. In a fresh browser profile without a wallet or pairing, open **Explore**, check the bundled checkpoint and import known publication JSON with its expected CID. Export the verified copy and compare its hash. Inspect the compact mobile, tablet and desktop layouts. Confirm that no loopback requests originate from the hosted app and that the private API path returns 404. Verify that a synthetic provider receives no access, including when previously selected or announced late. No real wallet interaction is authorized.
4. In an existing disposable profile, retain a followed publisher, signed request and storage preference, switch the HTTPS origin back to the retained build, and reload. Verify the HTTPS policy, displayed version, and previously recorded state. Reapply the approved version and repeat. Keep host rollback separate from immutable IPFS content and the publisher's mutable IPNS pointer. Changing the web release does not require publishing a feed or moving IPNS.
5. Suspend an affected public release by switching the isolated web host to the verified previous artifact or a static maintenance response. Keep private services unreachable at the public edge. Preserve approved evidence and local state. Public intake must stay disabled through the Stage D gate.

## Independent reader and beta stages

The Founding Hive independent discovery pilot is **9 of 12**. Do the following once from a separate network using a fresh profile without a wallet or pairing. Keep the built-in revision-one checkpoint at `bafkreidkdeygq4velv6gdd6h2tktuhdwflrwitbwgkp3obtxt5kb633wia`.

1. Verify that the original IPNS identity resolves publicly to revision two, `bafkreifnr3f4fvbqmbot5gpaycxx5rjtvjw75bbf67is2vpmgaa2dxngd4`. Record the resolver, time and outcome. If a gateway responds with rate limiting, wait at least its Retry-After interval before the next permitted attempt. Avoid retries during failures.
2. Open **Explore** and let it advance automatically. Verify version two, the exact CID, and the trusted publisher without importing a snapshot or changing the built-in checkpoint. Record discovery separately from request expiration.
3. Only after successful advancement, open **DevTools → Network request blocking** and block `https://ipfs.io/ipns/*`, the configured name lookup path. Choose **Check Founding Hive publications** and verify that the app retains the exact revision-two publication and reports the failed refresh. Remove the block after the observation and honor any cooldown. [Founding Hive read-only verification](FOUNDING_HIVE.md#read-only-verification-after-the-update)

| Stage | Capability boundary and exit gate |
| --- | --- |
| A · Read-only hosted beta | Static artifact and exact origin/header gates, verified publication browsing, metadata and import. No local privileged access or public intake. Complete the independent reader checks before advertising automatic public advancement. Browser-local drafts and exports do not submit or publish anything. |
| B · Personal IPFS workspace | Start the verified local PinHive launcher, which serves the exact loopback origin. Pilot install, pairing, timeout, revocation, explicit pin approval, offline previews, inventory, storage and advisory bandwidth behavior. The hosted artifact continues to exclude local privileges. Test real node disk limits and recovery under separate approval before promising them. |
| C · Community volunteers | Require Stage B and independent retrieval and offline readback of a benign fixture on an unrelated node. Record voluntary confirmation, actual local preservation, and independent evidence separately. Use reporting and operator review before expanding participation. |
| D · Public Founding Hive intake | No public route before separate authorization and isolated intake infrastructure. Independently verify the signer and MOOP. Enforce queue, retrieval, rate, capacity and abuse limits at the service, with content review, legal readiness and end-to-end recovery of publisher and ledger state. Keep Kubo and operator endpoints private. |

### v0.9.30 readiness

At the v0.9.30 qualification checkpoint, the two-node preservation audit and automatic dashboard load had been verified locally. Pi boot recovery and restricted SSH checks passed. The Windows read-only task had been configured and its first scheduled run awaited verification. Signing and publication remain manual. [Operator evidence](QUALITY_AUDIT.md#operator-verification-and-outstanding-checks)

- **Candidate qualification.** Select and approve exact artifact bytes, manifest, and public file allowlist. Preserve rollback artifacts and verify the selected candidate after any approved build. This documentation update does not change release bytes.
- **Discovery.** Complete the three independent Founding Hive checks above. Qualify browser-readable public preservation audit discovery and fallback independently before enabling the production audit source. Initial local dashboard loading establishes no live automatic advancement.
- **Hosting.** Qualify the final dedicated HTTPS origin, headers, MIME, loopback exclusion, private-path 404s, and same-origin rollback. GitHub Pages remains a test host until the applicable requirements pass.
- **Recovery and distribution.** The separate website IPNS identity was unpublished at that checkpoint. The operator has since reported publishing it and resolving the v0.9.30 CID on the second node. The four encrypted key backups and isolated recovery tests passed, and encrypted recovery state and ledger snapshots were verified. A separate physical backup remains pending. Live recovery, independent release preservation and production deployment require their own checks and operator approval. [v0.9.31 operator context](QUALITY_AUDIT.md#v0931-public-discovery-and-resource-protection) · [Roadmap and gates](ROADMAP.md#public-beta-security-gates)
