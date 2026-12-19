# PinHive quality and security audit

Historical results by version. For applicable requirements use [security policy](SECURITY.md). Confirm the exact tested build before citing a result. Earlier test counts may overlap.

## Stage 39A.1 interface qualification

The subsequent [Storage recovery](../connect/DEVELOPMENT.md#stage-39a1-storage-recovery) observed a rejected initial snapshot during a packaged browser fixture. The diagnostic identifies snapshot validation as the stopping point for that run. The underlying cause and any link to older startup failures remain unconfirmed.

The [local package record](../connect/DEVELOPMENT.md#stage-39a1-interface-qualification) covers guest startup, browser fixtures, one live counts-only observer check and the narrow Explore layout correction. The live check used the packaged observer directly. The current native approval journey, assistive technology and suspend/resume still need manual acceptance. The [handoff](archive/DEVELOPMENT_HISTORY.md) records the operator’s Pages observations and remaining publication gates.

## Stage 39A local qualification

The packaged Connect fixture passed 37 tests, including eight Edge scenarios using synthetic approvals and local node responses. An abrupt worker exit confirmed that inventory cleared but a session diagnostic was dropped before the allowlist correction. The final test verifies the warning without a CID. The older intermittent launch failure remains unexplained. See the [local handoff](archive/DEVELOPMENT_HISTORY.md#qualification) and [Connect qualification record](../connect/DEVELOPMENT.md#stage-39a-historical-view-and-source-review) for the tested build, retests, measurements and outstanding live acceptance. This does not qualify a new website release.

### Stage 39A findings

| Priority | Evidence and disposition |
| --- | --- |
| High before writes | The old service uses in-memory pin state and a late confirmation check (`companion/server.mjs`, `runPin`). A process crash loses uncertainty. Connect has no write route and no current live profile enables terminal writes. Require durable operation IDs, resource enforcement and recovery before expanding authority. |
| High before distribution | The Windows launcher is unsigned. Hash checks in `connect/native/Bundles.cs` depend on the launcher itself. Review signing, installer permissions, authenticated updates, rollback, licensing and previous driver detections before distribution. |
| Medium residual risk | The listener checks in `connect/native/Desktop.cs` and public ID comparison establish continuity. They cannot authenticate a compromised OS. The worker runtime allows networking and relies on fixed application routes. Treat same-origin script execution and malicious local software as separate threats. Keep remote origins excluded. |
| Medium corrected | `js/logger.js` discarded termination codes emitted by the status client. The bounded allowlist now recognizes stream loss, unverified termination and node changes. Simulated abrupt loss and signed node change cleared private data and produced redacted reports. |
| Low corrected | The compact refresh button was nested in a navigation link. The new sibling control keeps the workspace stable and reports cooldown. Rendered Edge checks verified three indicator colors, a narrow historical bar, and guest header fit across 320–1440 px. |

No live security probe, threat-free certification, independent node verification or fresh dependency advisory scan is implied. The old startup failure category covered all non-port exceptions. New classifications improve evidence without establishing the earlier cause.

## v0.9.31 public discovery and resource protection

The operator reports GitHub Pages at `pinhive.xyz`, two offline-verified recursive copies of the v0.9.30 site, and successful resolution of the separate website IPNS name on the second node. The operator verified all 42 site files against the 931,746-byte approved release and recovered content after connecting the LAN nodes directly. Independent public discovery and independent administration remain unverified. These website copies are separate from the signed 51-byte raw-block audit and are excluded from the audit counts.

The v0.9.31 signed-audit candidate embeds the operator-approved sequence 2 checkpoint. The live external audit source remains unset. A fresh, wallet-free browser displayed two verified nodes under one operator, two copies, 51 unique bytes and 102 replicated bytes with gateway discovery unavailable. A second browser check after expiry showed historical observations and cleared the current figures. The approved current release CID is still required before enabling the Preserve PinHive copy and pin buttons. [Audit fallback and directory evidence](COMMUNITY_FEED_PROTOCOL.md#same-origin-audit-checkpoint) · [Network budgets](DESIGN_GUIDELINES.md#network-operation-budgets)

Final qualification passed 127 automated and 67 isolated Edge tests with zero failures or skips. The v0.9.31 artifact contains 43 public files totaling 941,690 bytes, an increase of 9,944 bytes (1.07%) over approved v0.9.30. Manifest SHA-256 `756c4501493576528285dbaf835a2b18b99648845c50215d0de6558f50ce3d04`. Source reproducibility, the exact public allowlist and the production policy passed. The Pages selection adds only the empty `.nojekyll` and the exact custom-domain CNAME outside the IPFS artifact. No live deployment or independent public discovery was performed.

The separately verified signed-audit artifact contains 43 files and 942,845 bytes. Manifest SHA-256 `70e66768eaf8ed17c2785dc1347a2f47f2c4c924a1b2a287edd659bb7441d869`. The checkpoint first loses freshness at 2026-12-11 04:30:01 UTC. The original v0.9.31 candidate remains intact.

## v0.9.30 Community Storage and first-time use

### Community Storage evidence

| Metric | Current source and meaning |
| --- | --- |
| Active and expired preservation requests | The configured Founding Hive publisher’s last verified signed publication, with the signed deadlines evaluated against the browser clock. The bar shows the share of active requests in that one snapshot. Zero means the snapshot contains no active requests. Private drafts, arbitrary followed feeds, and unverified records are outside this count. |
| Recent activity and last verified update | The revision and local verification time of the configured signed publication. A first visit can verify the bundled checkpoint directly by its expected CID and publisher signature. A later verified update from Explore can replace the displayed snapshot. The verification time describes this browser's check. The snapshot may be behind the latest live publication. |
| Signed requests by creation date | Seven UTC days ending on the latest signed request date in the displayed snapshot. Counts include valid active and expired entries dated in that window. A zero means that the snapshot contains no signed requests for that day. The dates are part of the signed payloads. |
| Contributing nodes, unique content, verified storage and redundancy | Available from a fresh audit discovered through an approved source or explicitly imported. Explore shares that source for total verified copies and contributing nodes. The browser checks the trusted verifier's signature and deduplicates by enrolled node alias and canonical CID. Size sums the logical bytes of each fresh copy. Redundancy is the minimum copies across the verified CID sample. These are bounded pilot measurements. |
| Community contributions | Unavailable. A preservation observation does not establish which pin write created the copy. Public counts require witnessed contribution events with distinct identities. |
| Preservation and contributing-node history | Unavailable. A time series requires comparable, timestamped and independently verified observations. Recent pin activity beyond the displayed publication is also unavailable. |
| Verify Pin | The paired node's explicit offline CID checks and fresh inventory entries. Canonical CID identity deduplicates aliases and a later observation takes precedence. Recursive pin counts cover the checked sample. Offline DAG measurements cover the stated subset and sum logical bytes per root. Shared blocks can appear in more than one root. Checks and measurements expire after one minute and are cleared on node change or disconnect. Browser-local contributions are historical and counted for the selected node only. |

Community Storage has no new external service or automatic publication. It can read and verify the bundled checkpoint without contacting a gateway or creating a subscription. Explore retains control of network discovery. Personal retains the local controls and stops browser measurement polling when it is hidden. The public release keeps its existing loopback and publisher API restrictions.

The local CID check issues up to two authenticated offline reads on user request. It does not add a contribution, call a gateway, or write evidence to persistent storage. The opt-in audit uses a separately trusted verifier who witnesses recursive pinning and exact raw block readback. Exported audits omit device and operator identifiers and use enrolled aliases. V1 evidence expires in 15 minutes. Signed v2 evidence has a 24-hour window and preserves each copy's observation time. Distinct aliases represent the verifier's enrollment decision. Their independence cannot be derived from the signature. The automatic reader is implemented with its public source unset until operator approval and live route qualification. [Two-node readback procedure](LOCAL_COMPANION.md#community-evidence-pilot-on-msi-and-raspberry-pi) · [Audit discovery and trust](COMMUNITY_FEED_PROTOCOL.md#automatic-discovery-and-trust)

Preserve PinHive shows the exact allowlisted site size from the builder, formatted with the existing decimal storage units. An authenticated CID for the current build and independent preservation evidence are pending. Both CID actions stay disabled. The panel does not use the browser hostname, a URL parameter or a copied CID as release evidence.

### MSI to Raspberry Pi preservation

The operator reported six passing checks for `bafkreidycgro5yeylomleqkt3b7ybsnoyfbrncw443i3s2f3muodcay4mq`. The MSI running Kubo 0.36.0 created and pinned the content. The Raspberry Pi running Kubo 0.43.1 retrieved it, verified its exact CID, recursively pinned it independently, read it offline with the daemon stopped, and retained it after the daemon restarted. The MSI’s local PinHive companion connected and displayed nine existing pins, including this CID, while retaining previous contribution history. App-initiated pinning for this workflow and independent public publication discovery remain outstanding. These operator results verify this fixture on the two nodes. They do not establish public or community-wide availability.

### Local release verification

The original v0.9.30 artifact contains 42 public files totaling 887,684 bytes, up 13,091 bytes (1.50%) from v0.9.29. Manifest SHA-256 `4cbd23fa35df0b995de29175a661c44da5305978b8009319c9b94d45cd059de7`. The response-header policy and public path allowlist match v0.9.29. Retained v0.9.26 through v0.9.29 artifacts still verify. Dependency versions are unchanged.

The original candidate passed 116 automated tests and 61 isolated Edge tests with zero final failures or skips. They include release normalization, security regressions, wallet-free and paired workflows, retained publications on network failure, and layout checks from 320 to 1440 pixels. An isolated Brave replay of that artifact under `/pin_hive/` showed the v0.9.30 footer and verified revision-one checkpoint at mobile and desktop widths, with no console errors, horizontal overflow or external requests. All 10 release Bash examples passed syntax checks. The Windows commit capture passed with a synthetic commit ID and a `winpty` alias in place.

The separate v0.9.30 refinement candidate contains 42 public files totaling 897,821 bytes, up 10,137 bytes (1.14%) from the original v0.9.30 candidate. Manifest SHA-256 `aca44e093dc10d103bd043d084074b82421afb200b0a7e94cc9491c4a3ff1b2a`. The source comparison and release verification passed. The public allowlist and HTTP header policy match the original candidate, and its digest remains intact. An isolated Edge replay of the refined files under `/pin_hive/` confirmed the size label, pending preservation action and matching 70-pixel rings at 390 and 1440 pixels, with no unexpected console errors or external requests.

The refinement passed 116 automated and 62 isolated Edge tests with zero final failures or skips. Browser coverage includes the optional tour, keyboard focus and Skip to content, pending release controls, Personal Storage layout and percentages, and existing wallet, companion and publication regressions.

The Community evidence candidate contains 42 public files totaling 906,419 bytes, up 8,598 bytes (0.96%) from the first refinement. Manifest SHA-256 `49be1b89b87fe1423452627992cd455d20f5251e7463a899a2bd53ce8146b7cf`. Both earlier v0.9.30 candidates retain their verified digests. The allowlist, HTTP header policy, and dependencies are unchanged. The local source size matched the release bytes. An isolated replay under `/pin_hive/` displayed 0.91 MB with no console errors or external requests. The planner matches the Incoming share card's 88-pixel height at desktop width and keeps its 88-pixel side-by-side layout on mobile, where Incoming share stacks its text.

All 116 automated and 63 isolated Edge tests passed with zero final failures or skips. The two synthetic node versions exercised canonical CID deduplication, expiry, partial size measurements and node changes. The operator readback commands passed Bash syntax and a synthetic verification run. The later live readback is recorded below.

The preservation audit candidate contains 42 public files totaling 918,379 bytes, up 11,960 bytes (1.32%) from the Community evidence candidate. Manifest SHA-256 `a1d50c35af44feeb5ffde75cf9753078e7d2eabfe88c790b0efa7c7acea1818a`. It matched source at that checkpoint and retains the public allowlist and HTTP response policy. All earlier candidates were verified again. The signing tool remains outside the public artifact. Dependencies and version are unchanged.

All 117 automated and 64 isolated Edge tests passed with zero failures or skips. The audit tests cover signature tampering, a wrong verifier, inconsistent sizes, duplicate observations, sequence rollback across reloads, individual expiry and explicit withdrawal. Exact artifact replay at 320 and 1440 pixels under `/pin_hive/` verified the wallet-free counts with no external requests or console errors. The signing CLI and operator commands passed synthetic verification without live node access.

The automatic discovery candidate contains 42 public files totaling 927,691 bytes, up 9,312 bytes (1.01%) from the manual audit candidate. Manifest SHA-256 `8cfeacd1289032d9b50e9ec0cd512c639ff170697b2ee1dd5a58cb8095a7e32a`. It matched source at that checkpoint, including the unset audit trust configuration, and retains the allowlist and HTTP response policy. Eight retained release artifacts verified. Exact artifact replay under `/pin_hive/` at 320 and 1440 pixels showed the unpublished audit state with no console errors or external requests. The operator checkpoint command reproduced the CID and verifier identity on a synthetic audit without Kubo.

All 118 automated and 65 isolated Edge tests passed with zero final failures or skips. The configured audit fixture displayed the two-node sample without credentials or file import, shared it between the dashboards, continued through a failed primary route, and reverified the cached audit during an offline reload. Expiry cleared both views. The automated checks also exercised wrong verifier, checkpoint identity, rollback, and response bounds. Earlier browser runs surfaced timing issues and a host network suspension. The clean rerun used a fresh isolated browser.

### Signed audit renewal

The operator-only renewal tool checks the enrolled pilot on a 12-hour interval and prepares a private draft. V2 observations stay fresh for 24 hours. An explicitly requested retry for an incomplete or interrupted sweep is eligible after five minutes and preserves the regular interval. The journal records each signed sequence and exact envelope before export. The browser checks at most hourly per active visible tab and restores authenticated history after reload.

At the renewal checkpoint, 121 automated tests and 65 isolated Edge tests passed with zero failures or skips, and nine retained releases passed byte and manifest verification. Later targeted work verified retry in the community suite, exercised the restricted helper with synthetic Kubo responses and checked Windows SSH configuration. These are recorded results from prior work. The current documentation update leaves the retained candidates intact. [Renewal and operator procedures](COMMUNITY_FEED_PROTOCOL.md#v2-renewal-and-live-activation)

### Operator verification and outstanding checks

| Status | Evidence |
| --- | --- |
| Locally verified | The actual signed v2 audit automatically populated Community Storage and Explore's Living Hive through the opt-in local development gateway, without a wallet, pairing, or manual import. Two operator-controlled Kubo nodes verified the same 51-byte CID. The dashboard reported two verified copies and 102 logical replicated bytes. Community contribution counts remained unavailable. |
| Operator-verified | The Pi Kubo daemon started automatically under systemd after a controlled reboot and retained its node identity and recursive pins. The dedicated SSH key successfully ran the authorized verification. Arbitrary commands, shell access and the tested forwarding attempt were rejected. |
| Configured, first run pending | The Windows read-only verification task is set for 08:30 and 20:30 local time. It may start and continue on battery, leaves wake disabled, recovers missed starts, has a five-minute execution limit, and ignores overlaps. The first scheduled run awaits verification. Signing and publication remain separate manual approvals. |
| Completed with isolated recovery evidence | The Founding Hive publisher, preservation audit publisher, audit signing key and separate website publisher all have verified encrypted backups and passed isolated recovery checks. Recovery state and Founding Hive ledger snapshots were encrypted and verified. The website IPNS identity has been created and remains unpublished. |
| Pending or unverified | A separate physical backup and end-to-end disaster recovery remain open. Independent public discovery, independent community participation, and live automatic dashboard advancement remain unverified. The production audit source remains disabled, and the intended HTTPS origin, response policy and same-origin rollback still require qualification. GitHub Pages remains a test host. |

The sample measures preserved content across two repositories under one operator. Founding Hive's voluntary 1 GB allocation is a separate reservation limit. Kubo's repository storage threshold governs repository management and has its own scope. [Release gates](archive/RELEASE_HISTORY.md#v0930-readiness) · [Reservation policy](FOUNDING_HIVE.md#request-and-reservation-policies)

## v0.9.29 live Pages follow-up

The managed Pages deployment succeeded from `gh-pages` commit `0a3f5620dcf0346bc16820870284622f13d1e4c9`. The live site returned the exact approved hashes and MIME types for all 42 application files. The branch added only an empty `.nojekyll`. All 47 checked out-of-allowlist paths returned 404. The approved HTML policy excludes loopback and denies native form submissions. Isolated Brave replay of the live files retained verified revision one and preserved Diagnostics across reload and retries under simulated opaque IPNS failures. It attempted no loopback calls and produced no unexpected console errors.

HTTPS and the HTTP-to-HTTPS redirect worked. The host still omitted the required HTTP CSP, frame, content-type, referrer and permissions headers. It served HSTS with `max-age=31556952`, which differed from the approved value. The project path shares the account hostname. Dedicated origin, required response headers and independent discovery remain open for Stage A. [Pages deployment run](https://github.com/GeoffStengel/pin_hive/actions/runs/48156225841) · [Release gates](archive/RELEASE_HISTORY.md#independent-reader-and-beta-stages)

## v0.9.29 Diagnostics and Pages release preparation

- **Diagnostics.** The isolated Brave investigation reproduced loss of in-memory discovery reports after reload while the last verified publication remained available. This release keeps the tab's latest 100 sanitized reports in session storage when available. The Edge regression restores the exact report, including timestamps and occurrence count, after an opaque gateway failure and verified-publication retention. An opaque failure remains a network error without an HTTP status or inferred cause.
- **Repository and host audit.** Public Pages build `48105068493` served the `master` source tree at `5b135487`, including 36 tracked files outside the 42-file release allowlist. The source HTML and HTTP headers diverged from the approved policy. The release check now flags suspicious tracked paths and checks the artifact tree without exposing file contents or filenames. The prior eight-commit local review found no confirmed credential exposure. [Pages branch publishing and owner setup](archive/RELEASE_HISTORY.md#github-pages-test-host)
- **Local verification.** Node 22.15.0 and npm 10.9.2 completed 110 automated tests and 60 isolated Edge tests with zero final failures or skips. The tested release ran under `/pin_hive/` with the expected local fixture headers and denied private paths. The manifest reproduced across CRLF and LF input fixtures. The retained v0.9.26 through v0.9.28 releases still verified. The pinned vendor bundle and notices reproduced in memory with the existing package versions.
- **Branch publishing verification.** The subsequent automated suite passed 116 tests with zero failures or skips. It includes six tests for release selection, wrong repositories and branches, modified worktrees, obsolete files, Git blob comparison, and simulated HTTP checks. Nineteen private path probes were ignored, eight public paths remained eligible, and eight available commits had no matches for the private path rules. The existing v0.9.26 through v0.9.29 artifacts verified again. The tests used simulated publishing refs and made no live Pages requests.
- **Artifact.** 42 public files, 874,593 bytes, an increase of 2,822 bytes (0.32%) over v0.9.28. Manifest SHA-256 `bc34a4ee965078f551199fb8d7d0f2286fbaed074a138214be9fdc923b1c0db1`. The approved response policy is byte-identical to v0.9.28. The branch-based publishing procedure uses these same verified files. Tests exercise release selection, worktree preparation, Git blob checks, and live verification with fixtures. Cutover remains an owner operation. [Publishing procedure](archive/RELEASE_HISTORY.md#github-pages-test-host)
- **Contributor onboarding review.** **Settings → Help & How-to Guides → Getting started** explains the pairing command. The existing official IPFS Desktop tutorial can be reached from Manual pinning or Pausing and shutting down, then links onward to platform-specific downloads. A visitor starting with the public site still has to find Node setup, the local PinHive checkout, and their shell's launch command. A future copy-only improvement can place the official installer link and a short local setup sequence together under Getting started. Distinguish the public browser session from the local site, link to the existing Windows and other-terminal commands, and explain the private phrase and connected indicator. Validate with a first-time contributor before changing the flow. [Official IPFS Desktop installation](https://docs.ipfs.tech/install/ipfs-desktop/) · [Current companion startup](LOCAL_COMPANION.md#startup-and-pairing)

## v0.9.29 research milestones

The isolated MSI experiment compared the retained v0.9.27 and v0.9.28 releases. PinHive approved the tested recipe as its [canonical release importer](archive/RELEASE_HISTORY.md#canonical-ipfs-release-importer). Both retained releases stayed byte-identical during the experiment.

### Kubo executable integrity

Both official Windows AMD64 ZIP archives matched their upstream SHA-512 sidecars before the executables were extracted. The tested binaries were checked with Kubo's version command and fingerprinted separately. [Upstream v0.36.0 release](https://github.com/ipfs/kubo/releases/tag/v0.36.0) · [Upstream v0.43.1 release](https://github.com/ipfs/kubo/releases/tag/v0.43.1)

| Reported Kubo version | Repository format | Verified archive SHA-512 | Extracted executable SHA-256 |
| --- | ---: | --- | --- |
| `0.36.0` | 16 | `8d986cd5604aa2e956eb21b4601603ce1dfe5a7c22a5838cea002faac1158d9db30a84a5f466bde79bb696005a5cb85ef1fc88f40e492609ad8496b392a04c15` | `e04aa593cf9a616d2b2dd2e232bf2ba23e9ea2eec8d59846a8ed189f78f346ad` |
| `0.43.1-acc53c093` | 18 | `e611cecef25cddb10b7f907145383608d9b31219ad7120041aeacfe2313882da1944f2897fda29bc2d959dd357e4950089ec8f2cbd52b29f2fc472bcae4356d0` | `fd0d46df76f455d938713c98c7fca5fa117b74c934c9fc0d37730fdb33313651` |

The installed IPFS Desktop binary identified itself as v0.36.0 in its embedded build metadata and had SHA-256 `a44fbc8b310220db3b4435d09a2896a98e19fe0a84d83882fc79c079b41d1b6c`. The experiment used the verified upstream v0.36.0 executable. Both test executables accepted every option in the canonical command.

### Eight successful offline hash calculations

| Kubo | Artifact | Run | Directory CID |
| --- | --- | ---: | --- |
| v0.36.0 | v0.9.27 | 1 | `bafybeigrhedwezntzzdq23iitp5mu253ljlw6js3nxlx2hv5wm3z426wou` |
| v0.36.0 | v0.9.27 | 2 | `bafybeigrhedwezntzzdq23iitp5mu253ljlw6js3nxlx2hv5wm3z426wou` |
| v0.36.0 | v0.9.28 | 1 | `bafybeiayat3atn7fox4a57auhgglerpq2pfdtxbrcxee2zht3ptjbohpiq` |
| v0.36.0 | v0.9.28 | 2 | `bafybeiayat3atn7fox4a57auhgglerpq2pfdtxbrcxee2zht3ptjbohpiq` |
| v0.43.1 | v0.9.27 | 1 | `bafybeigrhedwezntzzdq23iitp5mu253ljlw6js3nxlx2hv5wm3z426wou` |
| v0.43.1 | v0.9.27 | 2 | `bafybeigrhedwezntzzdq23iitp5mu253ljlw6js3nxlx2hv5wm3z426wou` |
| v0.43.1 | v0.9.28 | 1 | `bafybeiayat3atn7fox4a57auhgglerpq2pfdtxbrcxee2zht3ptjbohpiq` |
| v0.43.1 | v0.9.28 | 2 | `bafybeiayat3atn7fox4a57auhgglerpq2pfdtxbrcxee2zht3ptjbohpiq` |

Both version-specific repositories were initialized with `--empty-repo=true` in sandbox scratch directories outside the project. Kubo used offline mode, no daemon, no API descriptor, no swarm, API, or gateway listeners, disabled routing and mDNS, and empty bootstrap and peering lists. v0.43.1 also used the `autoconf-off` initialization profile and verified `AutoConf.Enabled=false`. Before and after hashing, each repository held only the built-in empty-directory block and its initialization pin. There were zero release blocks and zero release pins. Both disposable repositories were removed. The live MSI repository, Raspberry Pi and publisher identities remained outside the experiment.

All 42 files per artifact passed release verification before and after hashing. The manifest digests matched the [release identity record](archive/RELEASE_HISTORY.md#canonical-ipfs-release-importer). Each CID matched its repeat and the other Kubo version's result. This establishes reproducibility on the tested Windows builds. Independent pinning, preservation and public retrieval are still unverified.

### Eco Node research evidence

The operator stopped the planned six-hour experiment early to conserve electricity. The [completed 61-sample analysis](ECO_NODE_RESEARCH.md#full-log-analysis) covers 3,610 seconds. The six spike windows account for 98.0575% of the measured bytes, supporting a temporal association while leaving protocol attribution open. The [45-minute protocol trace](ECO_NODE_RESEARCH.md#planned-45-minute-protocol-level-measurement) remains pending. This evidence does not close any public beta gate.

## v0.9.28 efficiency and transparency update

- **Artifact size.** The verified production candidate keeps 42 public files. The 1,254 × 1,254 source PNG is 821,967 bytes. The 128 × 128 transparent derivative is 16,330 bytes. The public artifact decreased from 1,677,088 to 871,771 bytes, a reduction of 805,317 bytes or 48.02%. The current allowlist rejects the original artwork and excludes private fixtures. The source artwork and its provenance bytes remain identical.
- **Reproducibility and rollback.** The second local build matched all 42 site files, the response headers and the manifest byte for byte. The existing vendor bundle also reproduced in memory. The v0.9.28 manifest SHA-256 is `902d31d6ab8ca7c5b1c27d276185cdc0fed0c7e9a457dcc73cb31a927eb07572`. The v0.9.27 artifact verified with its original manifest SHA-256, `2ae7850a711be348ca02f34c818b87198ced1145505ce87f1f23af271afb24ee`. An isolated Edge switch from v0.9.27 to v0.9.28 and back preserved a saved contribution preference, the original Founding Hive checkpoint and each release's expected logo. Production security headers match the previous artifact. [Local build and rollback commands](archive/RELEASE_HISTORY.md#build-and-verify-locally)
- **Visual evidence.** Inspected the actual artifact in Edge at 375 px with 3× device pixels and at 1,440 px with 2×. Checked logo rendering on dark and light surfaces, favicon response and decoding, and wrapping of the revised planning label. The rendering compares the existing artwork and its derivative. PinHive retains its established dark theme.
- **Final tests.** All 106 automated and 60 isolated Edge tests passed with zero failures or skips, including the original public JSON fixture. The first full Edge run had one assertion still looking for the prior advisory wording. The updated assertion and complete rerun passed. JavaScript syntax checks and Git diff integrity passed.
- **Dependency review.** The official npm advisory audit on 2026-12-04 returned zero known advisories for the 38 locked entries. The installed dependency versions and vendor files were unchanged.
- **Scope and release gates.** The change clarifies the distinction between contribution planning, Kubo repository targets, advisory bandwidth rates and peer thresholds. At the v0.9.28 checkpoint, the operator's planned six-hour experiment was underway. Its partial result now has a separate record. Independent discovery remains 9 of 12. Public Stage A still requires the independent discovery and preservation evidence and verification on the intended HTTPS origin, including rollback. Publisher backup and website IPNS remain separately authorized operator work. [Eco Node observations](ECO_NODE_RESEARCH.md) · [Public beta gates](ROADMAP.md#public-beta-security-gates)

### Files changed in v0.9.28

- Added `images/pin_hive_logo_128.png` and generated the local, Git-ignored `release/pinhive-v0.9.28/` candidate.
- App and version metadata · `README.md`, `css/style.css`, `index.html`, `js/bandwidth-dashboard.js`, `js/config.js`, `package.json`, and `package-lock.json`.
- Release tooling and tests · `tools/release.mjs`, `tests/browser.test.mjs`, and `tests/release.test.mjs`.
- Documentation · `docs/CHANGELOG.md`, `docs/LOCAL_COMPANION.md`, `docs/QUALITY_AUDIT.md`, `docs/RELEASE.md`, and `docs/ROADMAP.md`. The existing Git-ignored `docs/DIRECTORY_TREE.md` lists the new derivative.

## v0.9.27 production security and release preparation

- **High dependency advisory resolved.** The maintainer lists ws 8.0.0 through versions below 8.23.0 as affected in the 8.x line. The npm path was `pinhive → ethers@6.17.0 → ws@8.21.0`. The latest ethers release still selected that version. The scoped override resolves only ethers' ws dependency to 8.23.0, preserves every other pin and regenerates the license notice. The affected WebSocket transport was present in the installed Node dependency tree. The shipped browser bundle excludes ws. The companion, operator service and development server do not use the Node transport. Build tooling uses ethers' browser entry and tests use local signing helpers without establishing WebSocket sessions. [Maintainer advisory](https://github.com/websockets/ws/security/advisories/GHSA-37g9-w4hg-h9qr)
- **Advisory check.** The npm registry audit on 2026-12-04 covered the 38 lockfile entries and returned zero known advisories. The regression checks both Node resolution through ethers and the locked version. Advisory coverage changes over time. The narrow override should be reviewed when ethers publishes a compatible direct fix. [npm audit](https://docs.npmjs.com/cli/v11/commands/npm-audit/)
- **Production artifact.** The build copies 42 expressly listed files and generates deterministic metadata outside the public directory. It rejects linked files, unexpected output paths, existing release directories and changed bytes. Synthetic environment files, Git metadata, local Kubo state, private docs, test fixtures, operator code and unused assets were excluded. The production policy removes the loopback permission and blocks native form submission and framing while preserving the app's explicit browser-local actions. [Release build and verification](archive/RELEASE_HISTORY.md#build-and-verify-locally)
- **Reproduction and local HTTPS.** A disposable npm install reproduced the vendor script, license notice and release manifest byte for byte. The browser build graph still excludes ws. A Node client scoped to the disposable certificate verified the hostname, trust and TLS 1.3 on loopback, retrieved the expected production headers and HSTS, and verified the exact document bytes across a same-origin v0.9.26 → v0.9.27 → v0.9.26 → v0.9.27 switch. It rejected the certificate without that trust. Edge used the same artifact and policies on HTTP loopback. A separate Edge rollback preserved a saved storage preference and the original checkpoint. Actual public HTTPS in a browser and host rollback remain unverified.
- **Final regression results.** 106 automated and 59 isolated Edge tests passed with zero failures and zero skips. The full browser suite used the existing public JSON fixture for exact-byte import and export. The public artifact test used the exact candidate assets and production headers, mocked gateway and wallet evidence, and responsive widths from 320 to 1440 px. Local workflow tests retained explicit pin approvals, revoked-session behavior and inert offline previews. All 57 JavaScript syntax checks and Git diff integrity passed. The generated manifest SHA-256 was `2ae7850a711be348ca02f34c818b87198ced1145505ce87f1f23af271afb24ee`.
- **Fixture corrections.** The first targeted browser test expected a successful lookup message during a simulated 429. It now checks verified checkpoint retention and passed. An initial supplemental rollback check omitted saving the disposable preference before reload. The rerun used **Save Preferences** and passed.
- **Boundaries.** Hosted Stage A has no intake or local-privilege backend. The source app's supported pairing origin remains IPv4 loopback. A staging deployment with final HTTPS origin, header and wallet extension checks, a second-node pilot, live publisher backup and public intake remain separate operator tasks. Independent discovery remains 9 of 12. Preserve the original checkpoint during the independent reader pilot. [Remaining release gates](archive/RELEASE_HISTORY.md#independent-reader-and-beta-stages)

### Files changed in v0.9.27

- Release and dependency tooling · `.gitignore`, `package.json`, `package-lock.json`, `js/vendor/LICENSES.txt`, and `tools/release.mjs`.
- Application version · `README.md`, `css/style.css`, `index.html`, and `js/config.js`.
- Regression tests · `tests/browser.test.mjs` and `tests/release.test.mjs`.
- Documentation · `docs/CHANGELOG.md`, `docs/LOCAL_COMPANION.md`, `docs/QUALITY_AUDIT.md`, `docs/RELEASE.md`, `docs/ROADMAP.md`, and `docs/THREAT_MODEL.md`. The existing Git-ignored `docs/DIRECTORY_TREE.md` and `docs/SECURITY.md` were also updated.

## v0.9.26 security hardening and threat model

This internal review covered static hosting and browser state, the wallet and EIP-712 flow, signed metadata and IPNS discovery, the offline Content Viewer, the local companion and Kubo RPC, Founding Hive admission and ledger operations, Diagnostics, and build and deployment boundaries. The [threat model](THREAT_MODEL.md) records the scope, severity, confidence, controls and residual risk. The [public beta security gates](ROADMAP.md#public-beta-security-gates) define the evidence for each release stage.

| Finding | Rating and confidence | Fix and verification |
| --- | --- | --- |
| JSON member names could repeat and be silently resolved to the last value. This allowed disagreement over the contents of a signed or privileged document. | Medium, confirmed parser behavior. | Reject duplicate decoded names, including equivalent escapes, and bound nesting. Require valid UTF-8 for request file imports. Exact valid publication bytes and existing signatures still verify. |
| Selected companion observations authorized the request before waiting for Kubo. An old session could receive protected observations after a replacement pairing. | Medium, confirmed timing gap. | Recheck pairing before returning node, storage and pin observations. A delayed mock Kubo response is refused after rotation and the replacement session still works. |
| An Ethereum response containing both result and error could pass the result check. A request could also expire while the service waited for eligibility and still start DAG measurement. | Medium, confirmed validation gaps. | Treat contradictory responses as unavailable and check expiration immediately before measuring. Regressions cover each case without live RPC or the operator ledger. |
| The static artifact lacked a portable resource-loading policy. The risk of same-origin compromise depends on deployment. | Medium, confirmed defense-in-depth gap. | Add restrictive HTML CSP and no-referrer. Add local header-only restrictions for framing, MIME and permissions. Verify inline script blocking in Edge and retain wallet, discovery, companion, exports and preview coverage. |
| Installed transitive `ws` 8.21.0 is covered by CVE-2026-140009. | High upstream severity, confirmed locked version. No application runtime exposure identified in this review. | Reproduced the browser vendor bundle with zero `ws` inputs and reviewed Node application imports. The approved dependency set stays fixed. Review the upgrade to 8.23.0 or later separately before introducing a runtime that uses the affected API. [Maintainer advisory](https://github.com/websockets/ws/security/advisories/GHSA-37g9-w4hg-h9qr) |

- **Dependency review, 2026-12-04.** All 38 distinct direct, transitive, optional and development lock entries used SHA-512 integrity from the npm registry. The sole flagged install hook was the existing esbuild setup script. The npm bulk advisory endpoint returned the single advisory above for this exact set. The browser bundle and license output reproduced byte for byte. The source uses checked-in frontend dependencies and the local development server allowlists static files. The checked bundle and lock establish reproducibility for this scope. Advisory coverage and the recorded inputs are time-bound. The intended public artifact still needs an independent allowlist and origin review. [npm advisory endpoint](https://docs.npmjs.com/cli/v11/commands/npm-audit/#bulk-advisory-endpoint)
- **Defensive coverage.** Harmless fixtures check duplicate and escaped-equivalent JSON keys, malformed UTF-8, inert markup in a local JSON preview, oversized input, session rotation during a read, contradictory eligibility responses and expired requests. Existing coverage includes unsafe links, false eligibility, tampering, replay, quotas, concurrent submissions, stale reads, credential redaction and exact publication import and export. The browser policy regression uses a harmless inline DOM marker and observes its rejection.
- **Results.** 104 automated tests and 58 isolated Microsoft Edge tests passed with zero failures or skips. The browser run included the existing exact-byte public publication fixture. JavaScript syntax, Git diff integrity and the original checkpoint CID passed. The revised Help topic was rendered and inspected at 320, 768 and 1440 px. Tests used mocked or disposable services and did not touch the live node, ledger, or publisher identity.
- **Outstanding gates.** No production host, live browser wallet, installed companion on a second device, live publisher key restore, malware engine or remote retrieval worker was tested. Public discovery remains 9 of 12 independent live checks. Production artifact and rollback verification can advance a limited beta. Public submissions also require abuse controls, independent admission, isolated bounded retrieval, and operator shutdown and recovery. Active viewing requires a dedicated review and isolation evidence.

### Files changed in v0.9.26

- App and version metadata · `README.md`, `css/style.css`, `index.html`, `js/config.js`, `package-lock.json`, and `package.json`.
- Frontend parsing and import · `js/dashboard.js`, `js/feeds.js`, `js/json-input.js`, and `js/requests.js`.
- Companion, admission and development server · `companion/server.mjs`, `founding/policy.mjs`, `founding/service.mjs`, and `tools/dev.mjs`.
- Tests · `tests/browser.test.mjs`, `tests/community.test.mjs`, `tests/companion.test.mjs`, `tests/founding.test.mjs`, and `tests/requests.test.mjs`.
- Documentation · `docs/CHANGELOG.md`, `docs/COMMUNITY_FEED_PROTOCOL.md`, `docs/LOCAL_COMPANION.md`, `docs/PIN_REQUEST_PROTOCOL.md`, `docs/QUALITY_AUDIT.md`, `docs/ROADMAP.md`, and `docs/THREAT_MODEL.md`.
- Existing Git-ignored local instructions · `AGENTS.md`, `docs/DIRECTORY_TREE.md`, and `docs/SECURITY.md`.

## v0.9.25 feature freeze and public beta readiness

- Pin now resets its temporary CID, status, preview and validation messages on normal workspace navigation. Intentional handoffs set the CID explicitly. Unsaved request details and a pending local pin approval remain resumable. Approved writes continue under the original confirmation and node checks. Obsolete preview and status requests cannot replace the current view. The input's clear control cancels reads and clears validation. Verified foreground success appears on the Pin action for two seconds and is announced. Background completion can still report separately.
- Kubo 0.36.0 identified the supplied MOOP V15 CID as a UnixFS directory during a bounded one-byte offline read. A separate synthetic CID produced the daemon's explicit missing-local-block response. The old error handling collapsed these and other failures into unavailability. The companion now recognizes these bounded cases and distinguishes unsupported data, oversize, disconnection and other failures. Preview remains paired, offline, and limited to 16 KiB. No directory listing or rendering was added.
- Resource Protection uses tracking periods, a monthly data allowance and data usage alerts. About and Help describe fee-free PinHive use, unchanged token balances, independent 1 MOOP eligibility, voluntary preservation, wallet-free activities and external costs. The API fields, stored preferences and accounting rules are unchanged.
- Publication verification and confirmed republication keep their v0.9.24 behavior. No live key was accessed. The Git Bash runbook was syntax-checked, and the installed Kubo 0.36.0 matched a synthetic publisher's public name after export and import in separate disposable repositories. This does not establish a backup of the live publisher key. [Approved recovery procedure](FOUNDING_HIVE.md#publisher-key-recovery)
- A bounded HEAD for the public IPNS name returned HTTP 429 with a 900-second Retry-After. Independent name resolution, automatic wallet-free advancement to revision two and retention during a live gateway failure remain pending. [Reader procedure](FOUNDING_HIVE.md#read-only-verification-after-the-update) · [Resolver limits](COMMUNITY_FEED_PROTOCOL.md#resolver-compatibility)
- Before a limited beta, complete the security and deployment rollback review and validate onboarding, independent-node behavior and metered or disk-full recovery for the scope offered. Public request intake separately needs abuse controls, bounded resource use, moderation and rollback review. Live key backup and independent discovery remain outstanding. [Prioritized checklist](ROADMAP.md#public-beta-readiness-and-feature-freeze)
- All 99 automated tests and 57 isolated Edge tests passed with zero skips. Targeted reruns covered the final Back to Pin and Resource Protection refinements. The browser suite used the original public file for exact import and re-export. It exercised mock pin writes, read-only publication verification, approval cancellation and trusted discovery retention. Overflow checks covered 320 to 1440 px. Pin, Resource Protection and About were rendered at 320, 768 and 1440 px.
- JavaScript syntax, Git diff integrity, vendor and license reproducibility, dependency lock integrity and Git Bash runbook syntax passed. The original bundled checkpoint still hashes to its configured CID. Changes are local and unstaged. Live observations were limited to bounded read-only checks.

### Files changed in v0.9.25

- App and metadata · `README.md`, `index.html`, `css/style.css`, `js/config.js`, `package.json`, and `package-lock.json`.
- Frontend · `js/bandwidth-dashboard.js`, `js/community-store.js`, `js/content-viewer.js`, `js/followed-feed.js`, `js/gateway.js`, `js/health.js`, `js/hive.js`, `js/local-pinning.js`, `js/logger.js`, `js/script.js`, `js/volunteer.js`, and `js/workspaces.js`.
- Companion · `companion/kubo.mjs` and `companion/server.mjs`.
- Tests · `tests/browser.test.mjs`, `tests/community.test.mjs`, and `tests/companion.test.mjs`.
- Documentation · `docs/CHANGELOG.md`, `docs/COMMUNITY_FEED_PROTOCOL.md`, `docs/DESIGN_GUIDELINES.md`, `docs/FOUNDING_HIVE.md`, `docs/LOCAL_COMPANION.md`, `docs/QUALITY_AUDIT.md`, and `docs/ROADMAP.md`. The existing Git-ignored `AGENTS.md` also received the terminology and transparency guidelines.

### Manual spot-check

1. Open the latest local companion and pair from its printed address. Preview an already-pinned small file and choose Pin to My Device. Confirm that the preview survives the brief button feedback. Use Clear CID, then leave and return. Check the empty viewer, top scroll and preserved pairing.
2. Preview the MOOP V15 root and look for **Directory detected**. Use Pin for a previously unpinned fixture only up to the approval step, switch tabs, then resume and cancel. A live pin write requires separate approval.
3. In Publications, verify an existing snapshot offline. Open Republish and cancel at confirmation. Check that the local receipt and public availability remain distinct. Open About and Resource Protection to check the eligibility and allowance wording.
4. From a separate network, run the read-only steps 9–10 in the Founding Hive runbook. Allow the fresh reader to check the original name without importing a snapshot. Compare the exact revision-two CID, then test a blocked gateway only after successful advancement.

## v0.9.24 unified content workspace and compact publications

- The CID, explicit Preview content action and offline viewer share one workflow. The viewer retains the 16 KiB payload limit and the original authenticated route. Personal pinning works without previewing, and already-pinned feedback can be dismissed without clearing the CID or the preview. CID changes and node changes invalidate stale results. Preview bytes and measured content size have separate labels.
- Saved publication titles and revision numbers stay visible in collapsed cards. Full-width expanded details carry the exact CID, history, signature and recovery controls. Verify publication checks the saved snapshot's exact bytes and applicable signatures, with one optional authenticated offline block read. Public reachability stays unverified. Republish sends the original bytes through the existing one-use, node-bound, explicit confirmation.
- Founding Hive admission still independently checks MOOP for the recovered signer. No data formats, authentication, API permissions, routing budgets, storage budgets or network retries changed. The original checkpoint and signed predecessor chain remain in use.
- A single bounded delegated GET failed during TLS negotiation from the development workstation. A candidate still requires independent browser transport verification and authenticated IPNS record, name binding, validity, sequence and path checks. The three independent live pilot checks remain pending. [Resolver findings](COMMUNITY_FEED_PROTOCOL.md#resolver-compatibility) · [Reader procedure](FOUNDING_HIVE.md#read-only-verification-after-the-update)
- All 99 automated and 55 isolated Edge tests passed with zero skips, including the original public checkpoint's byte-for-byte import and re-export. Regressions cover explicit preview, dismissible pin results, node changes, offline publication verification, and cancellation and approval of exact-byte republication. The Storage figure position assertion failed once and passed in a focused rerun and the final full run. Overflow checks covered 320 to 1440 px. Pin and Publications were rendered at 320, 768, and 1440 px.
- All 53 project JavaScript files passed syntax checks. Git diff checks passed, the index remained unchanged, and the vendor bundle and licenses reproduced byte for byte. The lockfile changed only in its release version. Isolated verification left the live pins, publication records, ledger, configuration and credentials untouched.

### Files changed in v0.9.24

- App and metadata · `README.md`, `index.html`, `css/style.css`, `js/config.js`, `package.json`, and `package-lock.json`.
- Workspaces · `js/community.js`, `js/content-cards.js`, `js/content-viewer.js`, `js/feed-publication.js`, `js/local-pinning.js`, and `js/script.js`.
- Tests · `tests/browser.test.mjs` and `tests/community.test.mjs`.
- Documentation · `docs/CHANGELOG.md`, `docs/COMMUNITY_FEED_PROTOCOL.md`, `docs/DESIGN_GUIDELINES.md`, `docs/FOUNDING_HIVE.md`, `docs/LOCAL_COMPANION.md`, `docs/QUALITY_AUDIT.md`, and `docs/ROADMAP.md`.

### Manual spot-check

1. Paste an already-pinned small file CID into Pin. Open Preview content explicitly, then choose Pin to My Device. Verify the compact result and preserved preview. Dismiss the result, then change the CID and check that the obsolete preview and pin facts disappear. A new pin reaches confirmation even without a preview. Cancel before approving.
2. In My Hive → Publications, expand a card and choose Verify publication. Compare its offline status with the saved receipt and the unverified public status. Open Republish and cancel at the exact-CID confirmation. Use JSON to export the existing recovery copy.
3. For the independent reader pilot, use the bounded steps in the Founding Hive runbook and record the public name result, automatic revision advancement and retention during a deliberately blocked lookup.

## v0.9.23 interface and discovery

- Pin keeps the CID, viewer and preview in the workspace during local checks. The viewer starts open and still requires an explicit preview action. An existing recursive pin appears inline and updates the inventory for the connected node. A different CID or node invalidates stale status. Creating a pin still requires a separate confirmation.
- My Requests uses a compact keyboard-accessible toolbar. Saving a signature highlights the explicit submission action. Exact browser balance observations are under Technical details. Only an admission result bound to the signed request can report an independent check at admission. The browser never treats past admission as evidence of present eligibility.
- My Hive offers New Publication and a five-stage flow. Review shows request titles, measured sizes where known, exact snapshot size, publisher signature, and known continuity. Publishing still requires explicit approval. The result distinguishes recent offline verification of exact bytes and a recursive pin, a saved local receipt, and unverified public reachability. Exact JSON and recovery stay available.
- Explore defaults to active requests. The Expired filter keeps historical requests available for voluntary pinning. The displayed publication revision and its browser verification time remain separate from live Founding Hive statistics and unknown independent-copy counts.
- The operator reports nine of twelve pilot checks complete. A bounded workstation probe returned HTTP 429 from `ipfs.io` with a 900-second cooldown. The delegated endpoint failed during its TLS handshake. The cause of the earlier InPrivate transport failure and the public propagation of revision two remain unverified. The original checkpoint and reader trust settings stay in place. [Resolver findings](COMMUNITY_FEED_PROTOCOL.md#resolver-compatibility) · [Independent reader procedure](FOUNDING_HIVE.md#operator-checklist-for-the-two-revision-milestone)
- All 98 automated tests and 54 isolated Edge tests passed with zero skips. The browser suite included an exact import and re-export of the original public checkpoint, explicit publication confirmation, controlled automatic revision advancement and retention, and local pin and eligibility checks. Overflow checks covered 320 to 1440 px. Pin, My Requests, Explore, publication review, and publication result were rendered for mobile, tablet, and desktop inspection.
- All 53 project JavaScript files passed syntax checks. Git whitespace and staging checks passed. The dependency lock only changed in the release version, and the vendor bundle and licenses reproduced byte for byte. The bundled checkpoint hashes to its configured CID. The operator-reported revision-two SHA-256 maps to its reported raw CID. Automated verification used isolated services and did not change the live publications, IPNS name, pins, ledger or credentials.

### Files changed in v0.9.23

- App and metadata · `README.md`, `index.html`, `css/style.css`, `js/config.js`, `package.json`, and `package-lock.json`.
- Workspaces · `js/community.js`, `js/content-cards.js`, `js/content-viewer.js`, `js/dashboard.js`, `js/hive.js`, `js/local-pinning.js`, `js/script.js`, and `js/volunteer.js`.
- Tests · `tests/browser.test.mjs`.
- Documentation · `docs/CHANGELOG.md`, `docs/COMMUNITY_FEED_PROTOCOL.md`, `docs/DESIGN_GUIDELINES.md`, `docs/FOUNDING_HIVE.md`, `docs/LOCAL_COMPANION.md`, `docs/QUALITY_AUDIT.md`, and `docs/ROADMAP.md`.

### Manual spot-check

1. Enter an already-pinned CID with IPFS Desktop connected. Open the preview explicitly, then choose Pin to My Device. Verify that the result stays inline with the same CID and preview. My Hive should show the local observation for that node.
2. Open a saved signed request in My Hive. Check that the browser balance appears in Technical details and any reported admission remains tied to that request. Leave submission untouched for a read-only check.
3. In Publications, select New Publication and use a saved preview or an unsigned collection to review the exact snapshot. Open JSON or copy its CID. Enter the public confirmation stage and cancel before approval to verify preview recovery. No pin write is needed.
4. Open Explore in a separate wallet-free, unpaired profile. Compare Active requests and Expired, and check the displayed revision and verification time. Use steps 9–10 of the operator checklist for the separately approved independent-network test.

## v0.9.22 community discovery and publication reliability

- The reader depended on one mutable public gateway and initially had to retrieve even its known checkpoint through the node or a gateway. Saving the checkpoint also updated the same timestamp used by the 15-minute name-check cooldown. A failed name check could therefore suppress the next automatic attempt after reload.
- Explore now uses a lazily loaded, verified copy of the original 1,409 public bytes. CID, publisher and request signatures are checked. A completed name check records its own timestamp. A readable single raw root can skip an unchanged response body, and a different raw root requires exact byte equality. Some gateways omit this header or CORS exposure, so the bounded body path remains available.
- Automatic lookups cancel on leaving or hiding Explore. One lookup runs per tab, with 55 seconds per publisher operation, 256 KiB per publication and up to four revisions of advancement. Gateway cooldowns survive reloads of the tab when session storage is available. Verified local predecessors can be reused by CID. Transactional refresh rejects superseded writes and preserves local publication evidence even when the new exact bytes are already recorded as a local publication.
- Browser expectations for visible HTTP errors now assert a visitor-facing availability message. The concrete HTTP status remains covered through Diagnostics. Explicit search filters and the primary layout retain their existing behavior.
- The public gateway path authenticates feed continuity in PinHive. Live public name resolution of a second revision, raw IPNS record authentication, key recovery rehearsal and production transport independence remain open. No live pilot, pin write, key operation or ledger change was performed. [Resolver trade-offs](COMMUNITY_FEED_PROTOCOL.md#resolver-compatibility) · [Operator pilot](FOUNDING_HIVE.md#operator-checklist-for-the-two-revision-milestone)
- All 98 automated tests and 54 isolated Edge tests passed. Browser fixtures exercised fresh wallet-free recovery, verified advancement, HTTP and opaque transport failures, reload-safe cooldowns, and cancellation on navigation. Automated verification covered invalid publisher signatures, wrong publishers, exact bytes, missing predecessors, and replays. Explore passed viewport overflow checks at 320 to 1440 px and was rendered for inspection on mobile, tablet and desktop. Syntax, Git diff checks, dependency lock integrity and vendor reproducibility passed.

### Files changed in v0.9.22

- Release metadata · `README.md`, `index.html`, `css/style.css`, `js/config.js`, `package.json`, and `package-lock.json`.
- Discovery · `js/community.js`, `js/community-store.js`, `js/followed-feed.js`, `js/founding-checkpoint.js`, `js/gateway.js`, and `js/hive.js`.
- Tests · `tests/community.test.mjs` and `tests/browser.test.mjs`.
- Documentation · `docs/CHANGELOG.md`, `docs/COMMUNITY_FEED_PROTOCOL.md`, `docs/DESIGN_GUIDELINES.md`, `docs/FOUNDING_HIVE.md`, `docs/LOCAL_COMPANION.md`, `docs/QUALITY_AUDIT.md`, and `docs/ROADMAP.md`, plus the existing Git-ignored `docs/DIRECTORY_TREE.md` and `docs/SECURITY.md`.

## v0.9.21 metered connections and user guides

- Eight Help topics are served locally with the app. Storage and the IPFS Desktop settings can open the matching topic. The dialog restores focus to its opener and retains the direct manual pinning shortcut. The four workspaces and wallet-free local workflows retain their existing entry points.
- The budget remains advisory. Show projected daily and billing usage and measured budget pace only with seven elapsed days, 95% elapsed coverage, and a fresh reading for the connected node. An unreachable daemon makes earlier readings stale, and the background sampler backs off while unavailable. Restarts and gaps keep unobserved usage unknown.
- Upstream Kubo 0.36.0 documents connection trimming, libp2p resource bounds, routing and provider controls, plus the soft repository target. There is no documented whole-node rate or recurring byte cap. Windows policy-based shaping is outbound and awaits a separately approved pilot. [Control matrix, operator observations, and rollback](ROADMAP.md#metered-connections-and-resource-protection)
- Verification uses isolated browser, loopback, gateway and temporary ledger fixtures. Live Kubo verification is deferred until the operator chooses to run IPFS Desktop. The original Founding Hive request expired, and the two-revision IPNS test and key backup remain separate. [Manual metered recovery check](LOCAL_COMPANION.md#manual-metered-recovery-check)
- All 96 automated and 52 isolated Edge tests passed. Regression coverage includes paired offline startup, daemon loss and recovery, counter resets, retained accounting and verified publications, gateway recovery, estimate gates, small rates, and keyboard navigation. Overflow checks covered 320 to 1440 px. Rendered Help and budget cards were inspected at mobile, tablet, and desktop widths, including the close control on a scrolled 320 px guide. All 52 project JavaScript files passed syntax checks, Git diff checks passed, and the vendor bundle and legal notices reproduced byte for byte.

### Files changed in v0.9.21

- App and metadata · `README.md`, `index.html`, `css/style.css`, `js/config.js`, `package.json`, and `package-lock.json`.
- Help and resource awareness · `js/workspaces.js`, `js/bandwidth-budget.js`, `js/bandwidth-dashboard.js`, `js/bandwidth-format.js`, `js/node-activity.js`, and `companion/bandwidth-accounting.mjs`.
- Regression tests · `tests/bandwidth-accounting.test.mjs` and `tests/browser.test.mjs`.
- Documentation · `docs/CHANGELOG.md`, `docs/DESIGN_GUIDELINES.md`, `docs/LOCAL_COMPANION.md`, `docs/QUALITY_AUDIT.md`, `docs/ROADMAP.md`, and the existing Git-ignored `docs/DIRECTORY_TREE.md` and `docs/SECURITY.md`.

## v0.9.20.1 Resource Protection and budget accuracy

- Reproduced the old field behavior in isolated Edge. Pressing the up arrow once on `0.000000004` GB in the number control produced `5e-9` with its one-byte step. That value represents five bytes. The existing parser rejected exponent notation and correctly converted a plain `5` to `5000000000` bytes. The original operator budget was not inspected.
- The decimal field removes the native spinner, supports keyboard editing and shows all persisted amounts without exponent notation. The companion and dashboard share exact byte validation and threshold calculations. Changing a budget updates the measured remaining allowance and the applicable advisory while preserving the period's threshold history. The API route, authentication and persisted byte format remain the same. [Budget correction and UTC reset rules](LOCAL_COMPANION.md#bandwidth-accounting-and-advisory-budgets)
- The authenticated restart fixture saved five bytes, restarted, verified the same amount, explicitly corrected the budget to five GB, restarted again and verified the exact saved amount and decimal representation. No live data or settings were needed.
- Both disclosures open on Storage entry and stay as you set them during refreshes. Historical chart reads continue when the chart is visible and Resource Protection is collapsed. Browser polling pauses when Node Activity is collapsed or the page is hidden. Opt-in companion sampling is independent.
- The application displays v0.9.20.1. The private npm manifest uses the valid SemVer `0.9.20+patch.1`. Dependency versions are unchanged.
- All 93 automated tests and 50 isolated Edge tests passed. The regression checks cover the six requested budget conversions, persistence, field validation and reload, threshold and allowance math, and the disclosure polling lifecycle. Browser overflow checks ran from 320 to 1440 px. Rendered Resource Protection cards and settings were inspected at 320, 390, 768, and 1440 px. All 51 project JavaScript files passed syntax checks. Git diff checks passed, and the vendor bundle and license reproduced byte for byte.

### Files changed in v0.9.20.1

- App and metadata · `README.md`, `index.html`, `css/style.css`, `js/config.js`, `package.json`, and `package-lock.json`.
- Budget, accounting, and formatting · `js/bandwidth-budget.js`, `js/bandwidth-dashboard.js`, `js/node-activity.js`, `js/storage-size.js`, and `companion/bandwidth-history.mjs`.
- Tests · `tests/bandwidth-accounting.test.mjs`, `tests/browser.test.mjs`, and `tests/companion.test.mjs`.
- Documentation · `docs/CHANGELOG.md`, `docs/DESIGN_GUIDELINES.md`, `docs/LOCAL_COMPANION.md`, `docs/QUALITY_AUDIT.md`, and the existing Git-ignored `docs/DIRECTORY_TREE.md`.

## v0.9.20 bandwidth accounting and contextual feedback

- Opt-in companion sampling uses exact incoming and outgoing byte deltas. It brackets counters with Kubo’s process-start metric, binds the ledger to one verified node, and records gaps after service or daemon restarts, counter resets, invalid readings, clock changes, and UTC day boundaries. The history and advisory preferences use a bounded, Git-ignored file with atomic replacement, a validated backup, and an exclusive writer guard. [Accounting setup and limits](LOCAL_COMPANION.md#bandwidth-accounting-and-advisory-budgets)
- Live read-only checks against Kubo 0.36.0 returned process-start and bandwidth samples with matching node and daemon identity and nondecreasing counters. The sampler also committed a measured interval with its RPC observation window to an isolated temporary ledger. The operator's earlier 300-second test measured 6.037 MB received and 2.025 MB sent, with 69.650 GB projected over 30 days at that average. That projection remains separate from both measured coverage and Starlink billing.
- Node Activity now offers five historical scopes and keeps live counters separate. The advisory monthly ring uses measured bytes for its UTC billing period. Threshold state survives browser refreshes and disabling monitoring leaves the ledger intact. Clipboard successes stay on their buttons and in a screen-reader live region. Routine pairing expiry keeps an amber dot, explicit status and a Diagnostics warning. Text styling stays the same.
- Kubo configuration, live pins, and the Founding Hive checkpoint remain unchanged. Active resource enforcement, the two-revision public IPNS pilot, and secure IPNS key backup and migration rehearsal remain outstanding. [Resource roadmap](ROADMAP.md#metered-connections-and-resource-protection)
- All 90 automated tests and 50 isolated Edge tests passed. Inspection covered the dashboard at mobile and desktop widths, keyboard and screen-reader feedback, authenticated routes, persistence and recovery, UTC boundary gaps, and quiet expiry. All 50 project JavaScript files passed syntax checks. Git diff checks passed, and the vendor bundle and license reproduced byte for byte.

### Files changed in v0.9.20

- App and version metadata · `README.md`, `index.html`, `css/style.css`, `package.json`, `package-lock.json`, and `js/config.js`.
- Accounting and transport · `companion/bandwidth-accounting.mjs`, `companion/bandwidth-history.mjs`, `companion/kubo.mjs`, `companion/server.mjs`, `companion/start.mjs`, `js/bandwidth-dashboard.js`, `js/companion-config.js`, `js/local-pinning.js`, and `js/logger.js`.
- Contextual feedback · `js/ui.js`, `js/community.js`, `js/diagnostics.js`, `js/script.js`, `js/volunteer.js`, and `js/workspaces.js`.
- Tests · `tests/bandwidth-accounting.test.mjs`, `tests/browser.test.mjs`, and `tests/companion.test.mjs`.
- Documentation · `docs/CHANGELOG.md`, `docs/DESIGN_GUIDELINES.md`, `docs/LOCAL_COMPANION.md`, `docs/QUALITY_AUDIT.md`, and `docs/ROADMAP.md`. The existing Git-ignored `docs/DIRECTORY_TREE.md` and `docs/SECURITY.md` were updated locally.

## v0.9.19 Node Activity and resource awareness

- An authenticated temporary loopback companion read live Kubo 0.36.0 peers, bandwidth counters and rates, and the repository size and target. The size-only RPC returned a placeholder object count of zero and the full read returned 4,117. The companion omitted the placeholder from its API. Separate samples returned 749 distinct peers across 752 connections and later 177 peers. These were time-specific IPFS observations. No measurements were seeded into the app.
- The Node Activity route kept the existing API v5 pairing checks and verified the node before and after measurement. It rejects client-selected RPCs, excessive requests, concurrent reads, and over-limit responses. It discards late results after cancellation or node changes. The peer list and repository path never reach the browser. [Measurement scope and limits](LOCAL_COMPANION.md#node-activity)
- Isolated Edge exercised keyboard expand/collapse, connected and disconnected states, zero and unknown values, stale results, counter resets, the explicit stored-object count, and paused polling on collapse or page visibility. The figures stayed in place during updates at 320 px. Responsive checks included 320, 375, 390, 430, 768 and 1440 px. Uptime and physical free space remain unverified. Persistent bandwidth accounting, budgets and enforcement are planned. The live two-revision IPNS pilot remains outstanding. [Resource roadmap](ROADMAP.md#metered-connections-and-resource-protection)
- All 81 automated tests and 49 isolated Edge tests passed. JavaScript syntax and Git diff checks passed. The vendor bundle and license reproduced byte for byte. Mobile and desktop dashboard renders were inspected in isolated Edge.

### Files changed in v0.9.19

- App and version metadata · `README.md`, `index.html`, `css/style.css`, `package.json`, `package-lock.json`, `js/config.js`.
- Measurement and presentation · `companion/kubo.mjs`, `companion/server.mjs`, `js/companion-config.js`, `js/health.js`, `js/local-pinning.js`, `js/logger.js`, `js/node-activity.js`, `js/script.js`.
- Tests · `tests/browser.test.mjs`, `tests/companion.test.mjs`, `tests/node-activity.test.mjs`.
- Documentation · `docs/CHANGELOG.md`, `docs/DESIGN_GUIDELINES.md`, `docs/LOCAL_COMPANION.md`, `docs/QUALITY_AUDIT.md`, and `docs/ROADMAP.md`. The existing Git-ignored `docs/DIRECTORY_TREE.md` and `docs/SECURITY.md` were also updated locally.

## v0.9.18 IPNS resolution reliability

- The operator's wallet-free InPrivate check recovered the version-1 checkpoint through immutable fallback. Earlier public name lookups returned HTTP 429 from `ipfs.io` and `dweb.link`, HTTP 403 from the Pinata public gateway, and a TLS failure from `delegated-ipfs.dev`. The earlier native raw routing response was 391 bytes. These observations establish distinct failure modes. They do not establish DHT propagation to the public services or a cause for the failed TLS negotiation.
- Fresh read-only checks received API v5 from the companion with the expected Origin and resolved the same version-1 path through Kubo 0.36.0. The isolated Edge probes obtained no usable public name response, and a separate Windows HTTPS check reproduced the delegated endpoint's TLS handshake failure before HTTP. A bounded native raw routing RPC reached its deadline. PinHive's public resolver list and companion permissions remain the same. [Resolver compatibility](COMMUNITY_FEED_PROTOCOL.md#resolver-compatibility)
- Fixtures exercised gateway rate limits, immutable fallback, network failure, invalid candidate bytes, cancellation, signed succession, rollback, retention and recovery. A subscription update now keeps any separately retained prior publication and rejects a stale concurrent write. Raw IPNS signature and expiry validation remain a future feature, pending a verified endpoint and validator review. [Operator checklist](FOUNDING_HIVE.md#operator-checklist-for-the-two-revision-milestone)
- All 75 automated and 48 isolated Edge tests passed. JavaScript syntax and Git diff checks passed. The vendor bundle and license were byte-identical after rebuilding. Git Bash parsed the eight pilot command blocks and the read-only verifier matched the public export to the configured publisher and version-1 checkpoint.

### Files changed in v0.9.18

- Discovery and storage · `js/gateway.js`, `js/logger.js`, `js/community.js`, `js/community-store.js`.
- Release metadata · `README.md`, `css/style.css`, `index.html`, `js/config.js`, `package.json`, `package-lock.json`.
- Tests · `tests/community.test.mjs`, `tests/browser.test.mjs`.
- Documentation · `docs/CHANGELOG.md`, `docs/COMMUNITY_FEED_PROTOCOL.md`, `docs/FOUNDING_HIVE.md`, `docs/QUALITY_AUDIT.md`, `docs/ROADMAP.md`, `docs/SECURITY.md`.

## v0.9.17 automatic discovery and pilot preparation

- The configured source already bootstraps on first opening Explore. It verifies an immutable raw checkpoint, the configured Ethereum publisher and each request signature. Manual refresh follows the saved history within the existing bounds. Signed previous feed IDs now agree with the verified predecessors whenever present. Failed lookups or rejected revisions keep the last verified snapshot. Manage Sources remains available for other publishers and recovery.
- Read-only checks on November 28, 2026 verified the historical 1,409-byte sequence-1 file against its documented CID and SHA-256, confirmed its publisher and request signatures, and matched the exact offline bytes of its recursive pin on Kubo 0.36.0. The local companion reported API v5 with offline reads, and Founding Hive reported available. The public Kubo key list contained one key and no dedicated Founding Hive alias. The public gateway retrieval belongs to the earlier v0.9.15 test below. The two-revision live test still requires operator review and approval. [Operator checklist](FOUNDING_HIVE.md#operator-checklist-for-the-two-revision-milestone)
- IPNS resolution still uses `ipfs.io` as a routing hint. Immutable fallback stays available. Adding another browser resolver needs a distinct approved endpoint with demonstrated CORS and a bounded authenticated IPNS record path. Existing rollback checks protect a saved revision, and a gateway can still withhold fresh records. [Network discovery and trust](COMMUNITY_FEED_PROTOCOL.md#network-discovery-and-trust)
- The Pin workspace keeps its shared CID input. Content Viewer remains visible before entry, opens on request beneath the pin controls and has the same authenticated offline 16 KiB limit. Existing MOOP eligibility, local authorization, admission limits, and storage policies apply. [MOOP reference](ROADMAP.md#moop-reference)
- All 73 automated tests and 48 isolated Edge tests passed. Coverage included verified identity and checkpoint rejection, wallet-free two-revision discovery, stale and expired records, cancellation and failed-lookup retention, and the viewer's placement and keyboard controls. Responsive checks covered 320, 375, 390, 430, 768 and 1440 px. All 44 project JavaScript files passed syntax checks. Rebuilding the vendor bundle and license produced identical hashes. Git Bash parsed all eight pilot command blocks and the read-only snapshot verifier passed against the historical export.

### Files changed in v0.9.17

- App and version metadata · `README.md`, `index.html`, `css/style.css`, `package.json`, `package-lock.json`, `js/config.js`.
- Viewer and verification · `js/script.js`, `js/content-viewer.js`, `js/followed-feed.js`.
- Tests · `tests/browser.test.mjs`, `tests/community.test.mjs`.
- Documentation · `docs/CHANGELOG.md`, `docs/COMMUNITY_FEED_PROTOCOL.md`, `docs/DESIGN_GUIDELINES.md`, `docs/FOUNDING_HIVE.md`, `docs/QUALITY_AUDIT.md`, `docs/ROADMAP.md`, `docs/SECURITY.md`.

## v0.9.16 integrated viewer and MOOP review

- In the developer's v0.9.15 live check, restarting the companion through the established encrypted-environment startup made the offline-preview capability available. The viewer showed `hello world` for `bafybeicg2rebjoofv4kbyovkw7af3rpiitvnl6i7ckcywaq6xjcxnc2mby`. The 12-byte payload differs from the measured 20-byte DAG. Recorded contribution and storage-plan figures stayed at one confirmed contribution, 20 bytes measured and 250 MB planned.
- A new isolated authenticated companion read the same 12 bytes from the existing Kubo node and received a separate recursive-pin status. The verification used only the bounded offline preview and pin-status routes.
- The idle spacing came from the fixed 56 px notification row in the app grid, in addition to the normal workspace padding. A floating overlay now uses free space inside the scroller's bounds, leaving its layout unchanged. The skip link has a clipped resting state and a visible keyboard focus state.
- In-app signing checks the selected wallet, network and balance again. Valid signatures can be created externally by an ineligible wallet and can be included in a third-party publication. Import, publication preparation and trusted publisher verification do not run the admission workflow. The UI now explicitly labels current balance and admission as unverified by a publication. The service recovers the signer and independently checks the configured mainnet RPC before admitting or rechecking a pending request. A historical accepted request remains accepted through expiry or cancellation under the existing policy. Exact replay returns the existing receipt.
- Receipt lookup previously matched wallet and ID alone, and the browser cache was keyed by ID. That could misattribute an acceptance to a different valid signed payload. The app now supplies the exact EIP-712 message fingerprint with the wallet and ID. The browser cache is scoped to that fingerprint. A matching receipt is a historical admission result. Local stored balance metadata is also presented as a browser record.
- Isolated HTTP fixtures rejected a publisher-signed snapshot submitted as a request, client-supplied balance data, a changed signer, a valid request below the threshold, and reserving unaccepted content even with the operator credential. A changed payload with the same wallet and ID received no matching receipt. No Founding Hive write bypass was found in the reviewed paths. A portable admission attestation would require separate protocol review.

### Files changed in v0.9.16

- Application and version data · `README.md`, `index.html`, `css/style.css`, `package.json`, `package-lock.json`.
- Inline viewer and interface · `js/config.js`, `js/content-cards.js`, `js/content-viewer.js`, `js/local-pinning.js`, `js/logger.js`, `js/notifications.js`, `js/script.js`, `js/ui.js`, `js/workspaces.js`.
- Eligibility and receipts · `founding/policy.mjs`, `founding/service.mjs`, `js/community.js`, `js/dashboard.js`, `js/hive.js`.
- Regression checks · `tests/browser.test.mjs`, `tests/founding.test.mjs`.
- Documentation · `docs/CHANGELOG.md`, `docs/COMMUNITY_FEED_PROTOCOL.md`, `docs/DESIGN_GUIDELINES.md`, `docs/FOUNDING_HIVE.md`, `docs/LOCAL_COMPANION.md`, `docs/QUALITY_AUDIT.md`, `docs/ROADMAP.md`, `docs/SECURITY.md`.

## v0.9.15 live publication and discovery

- The reported first live publication was signed by `test-pin-request_01`, format 2, sequence 1, with one signed request. Kubo 0.36.0 verified the recursive publication pin and offline bytes. The browser count moved from zero to one. The publication is `bafkreidkdeygq4velv6gdd6h2tktuhdwflrwitbwgkp3obtxt5kb633wia`. The requested content is `bafybeicg2rebjoofv4kbyovkw7af3rpiitvnl6i7ckcywaq6xjcxnc2mby`, a 20-byte measured DAG. The request expires December 2, 2026 at 6:14:22 PM Pacific Time.
- Reported terminal checks returned HTTP 429 from `ipfs.io` (188 bytes in 0.45 s) and `dweb.link` (188 bytes in 0.30 s), and HTTP 200 from `gateway.pinata.cloud` (1,409 bytes in 16.11 s). The former 12-second immutable lookup and 6-second publisher lookup could miss that successful response. The public IPFS gateways share infrastructure. [IPFS public utilities](https://docs.ipfs.tech/concepts/public-utilities/)
- The downloaded file and a new CORS fetch in an isolated Edge profile both matched its 1,409 bytes and SHA-256 `6a19306872a45d7c618fc7d4d53a1c762ae3644c36329fb706779f541f6f7640`. The file passed publisher and request signature verification. The gateway returned HTTP 200 with CORS for the tested raw CID. This verifies retrieval of the publication at the time of the check.
- The downloaded file also passed exact-CID import and byte-for-byte export in an isolated Edge profile with no connected wallet or paired node.
- An isolated, authenticated companion pointed at the existing local Kubo node returned the same publication bytes and a 12-byte text preview containing the expected words and trailing newline. Both reads used the new offline routes.
- The first successful live case is distinct from the earlier failed attempt. Fixture coverage continues to exercise the explicit approval, exact bytes, same-node checks, recursive pin verification and offline readback. The update made no live writes.

### Files changed in v0.9.15

- Application and version metadata · `README.md`, `index.html`, `css/style.css`, `package.json`, `package-lock.json`.
- Discovery, storage and services · `js/community.js`, `js/community-store.js`, `js/config.js`, `js/followed-feed.js`, `js/gateway.js`, `js/hive.js`.
- Local preview and verification · `companion/kubo.mjs`, `companion/server.mjs`, `js/companion-config.js`, `js/content-viewer.js`, `js/local-pinning.js`, `js/pin-library.js`, `js/preview-text.js`.
- Shared interface, workflow and feedback · `js/content-cards.js`, `js/diagnostics.js`, `js/feed-publication.js`, `js/logger.js`, `js/notifications.js`, `js/script.js`, `js/ui.js`.
- Regression suites · `tests/browser.test.mjs`, `tests/community.test.mjs`, `tests/companion.test.mjs`, `tests/diagnostics.test.mjs`.
- Documentation · `docs/CHANGELOG.md`, `docs/COMMUNITY_FEED_PROTOCOL.md`, `docs/DESIGN_GUIDELINES.md`, `docs/DIRECTORY_TREE.md`, `docs/FOUNDING_HIVE.md`, `docs/LOCAL_COMPANION.md`, `docs/QUALITY_AUDIT.md`, `docs/ROADMAP.md`, `docs/SECURITY.md`.

## v0.9.14 shared cards and inventory review

- My Pins and My Requests use the same expandable card layout. Regression coverage checks row placement, keyboard focus, narrow widths, local naming and unmodified signed JSON. Gateway links continue to open the configured external gateway with opener and referrer protection.
- The running API v5 companion did not advertise `pinInventory`, so the browser correctly used recursive-only compatibility. An isolated current-checkout companion performed both read-only inventory queries against Kubo 0.36.0. The live node returned six explicit roots, all recursive. Fixtures cover a distinct direct root and a capability change on the same node. [Inventory capability checks](LOCAL_COMPANION.md#check-inventory-capability)
- Publication confirmation still shows the exact Publication CID. The original live failure remains unresolved. Isolated tests continue to exercise confirmation, exact bytes, node identity, recursive pin verification and offline readback. [Publication troubleshooting](LOCAL_COMPANION.md#publication-troubleshooting)

## v0.9.13 My Hive and clipboard review

- Dashboard counts distinguish the connected node's explicit pin roots, saved requests and drafts, and locally verified publications. Contribution counts and measured bytes retain their node-specific scope.
- Authenticated inventory uses existing offline limits and 20-entry pages. Tests cover alias deduplication, stale-page retention, automatic loading, and old responses after a node change. Search states which pages it covers.
- Local names validate canonical CID keys and reject oversized or unsafe values. They leave legacy history intact and are rendered as text. Clipboard failures have allowlisted diagnostic reasons and omit the copied value.
- Publication review exposes the exact prepared Publication CID. The original live verification failure remains unconfirmed. The scope and confirmation checks remain the same. [Publication troubleshooting](LOCAL_COMPANION.md#publication-troubleshooting)

## v0.9.12 diagnostics and publication review

- Confirmed the exact-byte preparation and verification order in fixtures. Kubo's expected HTTP 500 raw-CID absence proceeds; a genuine pin lookup rejection, malformed response, timeout, or failed identity check blocks the pre-write workflow. The original live failure cause remains unconfirmed.
- Diagnostic reports capture sanitized stages, codes, evidence and available version or status fields. Starting in v0.9.29, up to 100 deduplicated entries survive a same-tab reload when session storage is available. Reports are revalidated on restoration. Copying and clearing are explicit. Existing authenticated endpoints include bounded failure details without adding a log endpoint.
- Automated and browser coverage checks report privacy, retention, disclosure state, raw CID handling, node rechecks, unverified write outcomes, and disabled versus failed Founding Hive responses. [Publication troubleshooting](LOCAL_COMPANION.md#publication-troubleshooting)

## v0.9.11 interface state and storage safety review

- Optional disclosures and overlays reset on navigation. Native accordion defaults, keyboard focus, drafts, filters, authenticated sessions, and pending confirmations have isolated browser coverage. The approved pin and publication tests switch workspaces while operations run.
- The site and connection service retain their exact loopback host and origin checks, pairing sessions, and one-use approvals. The development server sends an explicit disabled status for the Founding Hive overview only after the existing host check. Gateway absence describes the individual gateway response at check time.
- DAG size validation requires a matching root, a valid size, and a positive block count. When wrapped, the response must contain exactly one summary. Malformed, missing, or timed-out results stay unknown. Isolated tests exercise equivalent CIDs and the existing offline and response limits.
- Repository statistics provide no reliable free space for the backing blockstore. Remote traversal also lacks enforced byte or block limits on the active node. The interface reports disk availability as unverified and remote Founding Hive measurement remains disabled. [Local storage evidence](LOCAL_COMPANION.md#read-only-diagnostics) · [Bounded retrieval design](FOUNDING_HIVE.md#remote-measurement-boundary)

## v0.9.10 migration and startup review

- Legacy plans convert the previous effective allowance to exact bytes. Explicit saves use a separate key and leave the legacy record and contribution history intact.
- Settings gives the existing JSON and diagnostic controls one home. Parsing, size checks, exact feed bytes, publication continuity, and approval rules still use the existing code paths.
- Isolated startup covers both an unconfigured static site and a configured publisher, including the companion's exact-Origin behavior. Combined startup now advertises the site after the companion starts. The reported live environment was outside the fixture tests.

## v0.9.9 interface and evidence review

- The request workflow consumes the same wallet state as the dropdown. The signing path still rechecks network, account, and MOOP eligibility. Founding Hive admission continues to make its own eligibility check.
- JSON imports, exact-byte exports, and manual feed recovery use the existing validation and size limits. The UI puts these actions under Advanced Tools.
- Signed local records, publisher receipts, feed evidence, and checked local pins are displayed separately. Request status refresh retains its earlier result during failures in the current tab.
- Storage presents the plan and its remaining capacity before the preferences. Changes update the display immediately. Saving remains explicit, and planning has no effect on the IPFS repository.

## v0.9.8 visual and evidence audit

- The Living Hive keeps Founding Hive measurements and unverified community metrics visually distinct. Missing figures show dashes. Verified zeroes remain numeric. The reservation bar presents commitments and remaining capacity. Failure keeps the previous readings and their timestamp visible as stale.
- My Pins labels stored contributions and current local checks separately. The connected Node ID and historical scope are disclosed on demand. Existing pins are rendered one page at a time and reject a changed inventory revision during paging. Historical records without a known node remain unassigned.
- Responsive and motion checks use isolated Edge fixtures. Live publication and independent discovery remain pending. [Design guidelines](DESIGN_GUIDELINES.md)

## v0.9.7 Living Hive and workspace audit

- Explore and My Publications have distinct tasks. Source management and publication stages replace the previous screen. Shared browser records retain their existing format and verification rules.
- The Founding Hive figures describe one publisher. Browser discovery, historical contributions, current local checks, and independent preservation remain separately scoped. A failed overview refresh retains earlier figures and their check time. A fresh load without measurements says unavailable.
- The planner uses decimal bytes and updates immediately. Known zeros, overages, and unknown content sizes have their own presentation. No planning control writes to IPFS.
- Rendered Edge checks use isolated fixtures. Live publication of the existing accepted request and discovery in a second wallet-free browser remain the next verification milestone. [Design guidelines](DESIGN_GUIDELINES.md)

## v0.9.6 publication and navigation audit

- Reproduced the reported Founding Hive selection error by opening the accepted list, attempting a preview with nothing selected, then checking the accepted request. The error referenced local requests and remained visible after checking the box. The checked request was available to submit. The composer now maintains selection by source and signed fingerprint, updates the count, clears stale validation, and ignores late source responses.
- Draft request inputs, signed request records, wallet and IPFS Desktop state, feed subscriptions, and storage preferences keep their existing lifetimes. Explore search, sort and filters survive ordinary navigation. Unsaved publication previews survive workspace switches and warn before reload. Save or export an important preview for recovery. The publisher name is a browser preference. Temporary request input errors clear when leaving an unreviewed form. **Create another request** clears the completed CID and title. A newer selection survives an older operation’s completion.
- Changes to source, selection, publishing fields, or publisher wallet make a prepared preview stale. Stale previews can still be saved or exported. Starting another preview requires saving or discarding an unfinished one. Unapproved publication confirmation closes when leaving Explore. Once approved, publication and verification continue and their result is visible on return.
- Receipt refresh shows the check time, status changes, and failures alongside the last verified response in the current tab. Reloading keeps the signed request and allows a fresh status check. No local or independently verified pin follows from submission, acceptance, or a published feed.
- Manual next milestone uses the existing accepted `test request pin`, a separately approved feed publication, and a wallet-free reader in a separate browser. Compare the exact CID and verified publisher address. If gateway retrieval fails, import the exact JSON with its expected CID. Simulated tests exercise the workflow without touching live Kubo, IPNS or the private ledger. [Publication and sharing](COMMUNITY_FEED_PROTOCOL.md#publication-and-sharing)

## Confirmed findings

| Severity | Finding and disposition |
| --- | --- |
| Medium | The request action bypassed the CID form’s required check and moved focus to the title even with an empty CID. Enter in the title form then reported the CID error beside the request form. The supplied title is valid. CID and title are now validated separately and errors are attached to the corresponding field. |
| Medium | The connection watcher retried every 30 seconds and on foreground events even in requester-only mode. Opening connection settings could also probe the stopped service. Unpaired pages now make one automatic discovery check. Paired pages make at most two passive recovery checks after a failure, then use explicit reconnect. A failed browser request can still produce a browser-generated network error. |
| Medium | The browser accepted an unbounded response body from the loopback companion. It now caps the decoded JSON input at 256 KiB and keeps the existing request deadline. This audit did not establish public exposure or bypass of pairing, origin validation, or write confirmation. |
| Low | The wallet header opened general settings and moved wallet controls into it. The dedicated dropdown now reuses the same wallet controls and exposes account, network, and provider actions. General settings reuses the existing storage preferences. |
| Low | The storage diagnostics labeled Kubo’s `StorageMax` as a storage limit. The display now identifies the setting and explains its role in automatic garbage collection. |

## Security and preservation checks

- The development site and companion bind to loopback. The companion checks exact Host and Origin before routing. The Founding Hive checks exact Host, accepts writes only from the exact site origin, and requires a separate operator bearer token for management. Administrative Kubo routes remain private.
- Pairing remains interactive with hidden input. The browser session token stays in session storage. Pin and feed publication bind their one-use confirmations to the active session and expected IPFS node. A connection loss is treated as an unknown result until the node can verify it again.
- Signed preservation requests retain independent signature, expiry, eligibility, and allowance checks. Accepted feeds exclude requests with unknown size. Publisher refresh validates immutable bytes and signed continuity, retains the prior checkpoint on failure, and still relies on the gateway for the mutable IPNS lookup.
- Reviewed browser persistence and Founding Hive ledger lifecycle. User-initiated removal controls operate on browser records. Legacy data stays available to the migration readers. The ledger bounds its input and uses a writer lock and atomic replacement to preserve prior records on failed writes. It ages out expired request metadata during successful submissions. Reservation records and physical pins are separate.
- Repository use, logical content size, browser planning allowance, founding reservations, and verified local pins describe distinct measurements. Platform and network observations do not establish independent replica counts. [Local connection and verification](LOCAL_COMPANION.md) · [Founding Hive policy](FOUNDING_HIVE.md) · [Feed trust model](COMMUNITY_FEED_PROTOCOL.md)
- npm’s bulk advisory API returned no matching advisories for the 38 public locked package names checked on November 25, 2026. This check used the versions in the dependency lockfile.

## Manual verification

1. Start the requester-only site. In Brave, exercise the native wallet and MetaMask, if both are present. Check dropdown copy and Etherscan, Tab and Escape, outside dismissal, network and account changes, same-tab reload, and reconnect after disconnect. Open the gear and change storage preferences, then verify them in **Storage**.
2. Enter or paste `bafybeicg2rebjoofv4kbyovkw7af3rpiitvnl6i7ckcywaq6xjcxnc2mby` as the CID and type `Founding Hive Test 01` as the title. Switch workspaces and return. Review and sign a disposable request. Check the receipt before submission to confirm there is no publisher entry. Exercise submission only against a test publisher.
3. In an interactive Git Bash terminal using an isolated configuration, verify the complete `--dev` mode, hidden phrase input, and that both the publisher and IPFS Desktop controls work. Recheck after restarting IPFS Desktop and after restarting the connection service. Use an existing fixture pin for read-only verification. Cancel any new confirmation unless the disposable test write is approved.
4. In a wallet-free profile, inspect a sample feed, a local pin review, My Pins, and Storage. At 320, 375, 390 and 430 CSS pixels, check that the dropdown, settings, CID form, and confirmation remain usable without horizontal scrolling.

The automated suites use simulated wallets and temporary loopback fixtures. Actual Windows terminal behavior under Git Bash, wallet-extension UI, and Raspberry Pi hardware remain manual checks. Public deployment requires its own review.
