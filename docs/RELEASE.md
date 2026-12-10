# PinHive release and rollback

The v0.9.31 candidate is a static website. The public artifact has no Kubo, companion, operator, ledger, or public Founding Hive submission service. Browser-local actions such as verifying an import, preparing an off-chain signature, saving browser data, and explicitly exporting JSON still work. Serving an artifact and approving a live deployment are separate operations.

## Build and verify locally

From the PinHive project directory, use the pinned Node-compatible lockfile and a clean, reviewed source copy. Node 22.15.0 and npm 10.9.2 were used for this candidate.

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

`release:build` checks tracked paths for names associated with private artifacts, reads only the explicit public allowlist in `tools/release.mjs`, rejects file links, and creates `release/pinhive-v0.9.31/`. It refuses to overwrite an existing output. Starting in v0.9.29, the builder normalizes CRLF to LF in public text files so the manifest can be reproduced from a reviewed Windows or Linux checkout. Binary assets are copied byte for byte. `release:verify` checks exact paths, byte counts, SHA-256 hashes, and the expected policies. The ordered JSON has no path-dependent or time-dependent fields. Record the manifest digest before approving distribution. Verify retained artifacts under their original rules with `npm run release:verify -- 0.9.30`, `npm run release:verify -- 0.9.29` or the corresponding previous version.

Run `node tools/release.mjs check-paths` to check the tracked inventory separately. The check reports a count and reads no file contents. Review flagged filenames locally. The check complements the explicit public allowlist and a history and content review. Keep real encrypted environment files private. Use the documented `.env.example`, `.env.sample` or `.env.template` naming for public placeholder templates. The matching `.gpg` and `.age` forms are reserved for encrypted templates that contain synthetic material only.

The v0.9.30 candidates remain in their existing directories. The Pages workflow selects the standard versioned directory and checks it against the source being approved. The approved sequence 2 static checkpoint is in `release/pinhive-v0.9.31-signed-audit/`. Keep the existing v0.9.31 candidate intact when placing the signed-audit artifact at the standard path for publishing. Live external audit discovery remains disabled.

```sh
node --input-type=module -e "import { verifyRelease } from './tools/release.mjs'; console.log((await verifyRelease('release/pinhive-v0.9.30-audit-discovery', '0.9.30')).files.length, 'verified public files')"
```

The build writes the final size of the allowlisted `site/` bytes into a fixed-width HTML field and verification checks it against the manifest. The development server calculates the same size from the current source when serving its HTML and retains the local connection policy. A source tree with missing release inputs shows “Build size unavailable.” Release CID and independent copy counts require separately verified evidence. The immutable site contains no embedded CID for itself.

```powershell
Get-FileHash -Algorithm SHA256 release/pinhive-v0.9.31/manifest.json
```

Publish **only** the contents of `site/`. It contains the entry HTML, CSS, referenced logo, frontend modules, trusted checkpoint module, checked-in browser bundle and attribution notices. The sibling `manifest.json` is release evidence and `headers.json` is an operator input. They stay outside the web root. Git exclusions protect developer files from staging. Packaging uses a separate positive allowlist and never copies a directory from the source tree wholesale. Review the approved frontend files for accidental secrets and verify the artifact from a separate copy before publishing. The manifest compares a set of bytes with a record. Record or distribute its digest through an authenticated channel separately from the artifact.

The production preservation audit source remains unset pending public discovery qualification. Any future activation requires approval of the dedicated name, verifier fingerprint and checkpoint. The opt-in local gateway is served only by the development server. The release artifact must exclude that override and all loopback access. Keep signing keys, enrollment details and unpublished observations out of the website. [Audit discovery and pilot configuration](COMMUNITY_FEED_PROTOCOL.md#automatic-discovery-and-trust)

The 128 × 128 transparent PNG is a checked-in derivative for the header and favicon. The release copies its bytes and needs no image encoder. The original 1,254 × 1,254 PNG retains its embedded provenance chunk in source. Only the derivative is on the current public allowlist. The retained v0.9.27 artifact retains its original image and manifest.

## GitHub Pages test host

Keep the full open-source project on `master`. Publish the verified contents of `release/pinhive-v<VERSION>/site/` at the root of the separate `gh-pages` branch. The two hosting-only files are an empty `.nojekyll` and `CNAME` containing the exact approved bytes `pinhive.xyz` with no trailing newline. Both stay outside the application manifest and IPFS directory. The publishing tool preserves the approved CNAME in updates and rollbacks and verifies HTTPS at the custom domain. [GitHub Pages source settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

The initial branch-based deployment at `5b135487` served the development repository root. The v0.9.29 cutover to `gh-pages` passed the live audit at commit `0a3f5620dcf0346bc16820870284622f13d1e4c9`. The operator subsequently reported that v0.9.30 is served from the custom domain. GitHub Pages remains a test host. The approved `headers.json` stays outside its web root. The custom origin's actual response policy, same-origin rollback and independent discovery remain Stage A gates. [Pages deployment run](https://github.com/GeoffStengel/pin_hive/actions/runs/48156225841) · [Follow-up audit](QUALITY_AUDIT.md#v0929-live-pages-follow-up)

### One-time owner setup

Use this reference for initial setup on a new checkout. PinHive already has a dedicated publishing branch from the v0.9.29 cutover. Keep both worktrees closed to concurrent edits during each publishing operation. If Pages still serves `master` in another setup, hold pushes to that branch until cutover is verified.

1. Review and commit development changes locally on `master`. Check filenames before reviewing staged contents. Stage only reviewed changes, including new tooling and tests, and repeat the path check before committing.

   ```bash
   (
     set -e
     test "$(git branch --show-current)" = master
     node tools/release.mjs check-paths
     git status --short
     git add -p
     git add -- tools/pages.mjs tests/pages.test.mjs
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
   VERSION=0.9.30
   SHA=4cbd23fa35df0b995de29175a661c44da5305978b8009319c9b94d45cd059de7
   PAGES=../pinhive-pages
   ROLLBACK=()
   (
     set -e
     node tools/pages.mjs check "$VERSION" "$SHA"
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
  node tools/pages.mjs check "$VERSION" "$SHA" "${ROLLBACK[@]}"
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
  node tools/pages.mjs prepare "$VERSION" "$SHA" "$PAGES" "${ROLLBACK[@]}"
  git -C "$PAGES" -c core.autocrlf=false add -A -- .
  node tools/pages.mjs verify-staged "$VERSION" "$SHA" "$PAGES" "${ROLLBACK[@]}"
  git -C "$PAGES" diff --cached --stat
)
```

Once staging passes and you have reviewed the result, commit from the linked worktree. Then verify and push only the exact object selected by the verifier. The explicit destination keeps the development branch outside this operation. A normal push rejects a conflicting remote update. Stop on rejection and review the remote change.

```bash
node tools/pages.mjs verify-staged "$VERSION" "$SHA" "$PAGES" "${ROLLBACK[@]}" &&
  git -C "$PAGES" commit -m "Publish PinHive v$VERSION"
```

After publication approval, run the verified push separately.

```bash
(
  set -e
  APPROVED_COMMIT=$(command node.exe tools/pages.mjs verify-commit "$VERSION" "$SHA" "$PAGES" "${ROLLBACK[@]}")
  [[ "$APPROVED_COMMIT" =~ ^[0-9a-f]{40}([0-9a-f]{24})?$ ]]
  git -C "$PAGES" push --no-follow-tags origin "$APPROVED_COMMIT:refs/heads/gh-pages"
)
```

The helper checks the repository and both origin URLs, the clean `master` checkout, and the separate `gh-pages` history. A missing build, wrong version or digest, changed source, unexpected or ignored file, staged byte difference, or extra outgoing commit stops the relevant step. For updates it checks the previous worktree against its Git tree before removing any obsolete allowlisted file. It never stages, commits, switches branches, fetches, pushes, or changes settings.

Windows Git Bash uses the Node executable directly for command substitution. A `node` alias or wrapper that invokes `winpty` expects terminal output and can fail with `stdout is not a tty`. On macOS or Linux use `command node` in the same command. The push still uses the exact verified commit.

### Verify the test site after each deployment

Run once after the managed Pages run succeeds. It uses normal TLS validation, no redirects, bounded response sizes and one request per approved path. It reads the application bytes once and checks representative development-only paths for `404`.

```bash
node tools/pages.mjs verify-live "$VERSION" "$SHA" "${ROLLBACK[@]}"
```

Open `https://pinhive.xyz/` in a fresh wallet-free profile. Check the displayed version, navigation and Explore checkpoint. Record the Pages run, verified commit, digest and time. If any path or hash differs, stop and inspect the configured source and the completed run. Apply the separate HTTPS host qualification below before Stage A.

### Roll back without rewriting history

Keep the current `master` checkout and linked worktree. Fetch and fast-forward the worktree as for a normal update. Choose a retained, separately approved older release, then follow the same prepare, stage, commit, push and live-verification steps. For example, the verified v0.9.28 rollback uses the following inputs.

```bash
VERSION=0.9.28
SHA=902d31d6ab8ca7c5b1c27d276185cdc0fed0c7e9a457dcc73cb31a927eb07572
ROLLBACK=(--rollback)
```

Rollback creates a new verified commit on `gh-pages` and keeps the same browser origin. It changes no prior commit, pin or IPNS record. To return to the newer version, select its reviewed version and digest and set `ROLLBACK=()`.

### Git safeguards and their limits

- For `master`, the path check sees tracked and staged filenames, including force-added ignored paths. Review staged content and relevant history separately. Filename rules cannot detect a secret embedded in an approved source file. GitHub push protection is useful for supported credential patterns and has coverage and bypass limits. [GitHub push protection](https://docs.github.com/en/code-security/concepts/secret-security/command-line-push-protection)
- A future local pre-commit hook could run the path check, and a pre-push hook could reject pushes to `gh-pages` that omit verification. Hooks run from local Git configuration and can be missing in another clone or bypassed. The documented sequence uses explicit checks and installs no hooks. [Git hooks](https://git-scm.com/docs/githooks)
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

The public build changes only the HTML policy relative to source assets. The public policy omits loopback and denies native form submissions. PinHive handles trusted import, export and off-chain signing in its own code. It keeps untrusted content inert. Public host transport and frame protection must be measured at the final response. The browser source application's CSP permits the fixed companion address for the supported local-site workflow.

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

3. In a fresh browser profile without a wallet or pairing, open **Explore**, check the bundled checkpoint and import known publication JSON with its expected CID. Export the verified copy and compare its hash. Inspect the compact mobile, tablet and desktop layouts. Confirm that no loopback requests originate from the hosted app and that the private API path returns 404. Repeat with a disposable wallet in supported browsers for any wallet features in beta scope. Verify the correct origin, MOOP gating and typed-data approval, and cancel on any unexpected provider or network prompt.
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
