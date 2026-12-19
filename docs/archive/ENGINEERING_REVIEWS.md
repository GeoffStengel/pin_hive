# Engineering reviews

> Historical evidence only. Commands, approvals, versions and results are scoped to the recorded time. Use [current procedures](../RELEASE.md#local-maintenance) and [security policy](../SECURITY.md) for new work.

- [INTEGRATED_REVIEW_2026-12-15](#pinhive-integrated-engineering-review--15-december-2026)
- [BETA_REVIEW](#pinhive-0937-and-connect-093741-operational-integration)
- [CONNECT_OPENING_REVIEW](#pinhive--connect-opening-and-qualification-review)

---

# PinHive integrated engineering review · 15 December 2026

Website 0.9.37 development source • Connect 0.9.37.49 baseline • Private engineering record

## 1. Owner decision

**Continue offline development. Hold Windows execution, private beta and public release.** The strongest new evidence is a real Edge page requesting a pin through the signed worker, refusing a duplicate, checking the resulting content, and handling a lost receipt across a new session without a second write. The owner decisions, storage, RPC, wallet accounts and CAR transfers were controlled fixtures. The public site cannot initiate this session. Current source fails the historical Windows package approval checks as intended for changed inputs.

This is an internal engineering audit. It carries no independent security certification. It combines actual browser interaction, first-party source and policy inspection, executable JavaScript tests and previous dated evidence. Coverage was risk-based across the repository. It does not attest every line, dependency binary, historical commit, external provider or deployed host. No live security probing took place.

## 2–3. Phase results and evidence

| Phase | Completed here | Qualification still needed |
|---|---|---|
| 5 · Monitoring | Signed dashboard, node state, refresh, storage planning, inbound and outbound totals, activity and billing tests | Physical volume changes, Desktop samples, sustained resource use and Windows persistence |
| 6 · Preservation | Signed review, retrieval, staging, import interface, pin checks, cancellation, journal and readback with controlled data | Real daemon semantics including cache isolation, interruption, import and independent readback |
| 7 · Native | Source review and simulated owner pipe, worker lifecycle, security and release tests | All Windows process, UI, credential, installation and cleanup acceptance |
| 8 · Integration | Overlapping browser and controller journeys from first visit through revocation and recovery | One complete hosted-to-native journey, real wallet and independently observed node outcomes |

### Actual browser and fixture boundary

Installed Edge 158.0.4370.61 ran with the browser sandbox, intercepted resources, synthetic accounts and temporary profiles. The signed cases use the current local website entries, WebCrypto, real bridge request bodies, controller and worker logic in memory. Owner commands and stream termination are simulated. Browser routes do not establish a real listener, Windows peer identity, HTTPS trust, extension behavior or native consent. The separate Windows pipe cases exercise JavaScript framing with a simulated C# peer.

1. Enter as a guest. Follow Storage → Personal through five steps, return to the summary and plan storage. Both website profiles handled keyboard, pointer, reload and navigation. A plan changes preferences only. Guest viewing, contribution, stop and other safety controls remain wallet-free. The restricted profile is for recovery. The primary site also supports guests.
2. The public guide explains Desktop, the local node and Connect availability. From the synthetic app-opened tab, compare the signed request and exercise missing, rejected, approved, expired and competing launches. Changing identity, losing the stream, disconnecting, reloading and revoking remove access. A fresh grant is required.
3. Check guest, insufficient balance and MOOP Verified. Test the one-MOOP threshold on Ethereum mainnet, user-initiated ownership proof, switching provider/account/chain, decline, stale results, expiry and renewed eligibility. Local approval and MOOP proof are independent. A valid page alone does not activate operations.
4. Refresh a signed inventory with three recursive records for two unique roots. Repository share moved from 25% to 51% of the configured target. A 60,000 / 30,000 byte sample produced 66.7% incoming. A genuine zero stayed zero, a zero denominator showed no percentage, a missing refresh marked the prior reading historical, and revocation removed it. Enter activated refresh. A second request within 30 seconds was throttled. Historical display and grant lifetime are separate.
5. Exercise a single approved traffic reading and a separate monitor start/stop. A sample did not create monitoring history. Starting monitoring saved revision one. Tests cover malformed, negative, overflow and ambiguous amounts, exact decimal budgets, period changes, counter resets, downtime, stale samples, restart gaps, overlapping claims, duplicate aliases, backup recovery and concurrent writers. No interpolation across unobserved intervals.
6. Inspect a verified cache fixture, retrieve an independently confirmed CAR, browse nested content, then request personal preservation. The signed fixture recorded distinct review and recursive decisions. A refusal at the second decision after one retrieval left zero writes and zero records. Insufficient capacity also produced no write or receipt. A successful pin produced one write, a duplicate produced no second write, and independent verification succeeded.
7. Drop the final receipt after dispatch. The UI reported uncertainty and the journal retained one unresolved entry. Revoke, open a fresh tab, reauthorize and check the pin. One original retrieval and one original write remained. Observation granted no credit. Separate controller tests cover historical reconciliation with fresh identity, consent and complete bytes. Simulated worker teardown ends the session. No automatic replay.
8. Source tests also exercised voluntary preservation without an Ethereum call, signed publication lineage and readback, missing and extra blocks, absent descendants, CIDv0 aliases and CIDv1, malformed DAG lengths, corrupt or substituted staging, shared leaves, stream errors, delayed decisions, revocation, timeouts and cancellation. Incomplete input failed before commit. Uncertain acknowledgments retained a hold. Local readback is evidence about that node only.

Representative test locations are [signed Edge journeys](../../tests/browser.test.mjs), [in-memory peer](../../connect/tests/signed-session.mjs), [operations and CAR](../../connect/tests/archive.mjs), [readings](../../connect/tests/readings.mjs), [billing](../../tests/bandwidth-accounting.test.mjs), [wallet and requests](../../tests/requests.test.mjs), [profile previews](../../tests/public-candidate.test.mjs) and [release evidence](../../connect/tests/release-record.mjs).

## 4–7. Findings, corrections and residual risk

Severity reflects impact under the stated conditions. A high qualification risk is distinguished from a reproduced vulnerability. No critical defect was demonstrated. The two high risks below remain contained by disabled capabilities or an execution hold.

| ID and severity | Location, evidence and precondition | Impact, action and status | Regression and residual risk |
|---|---|---|---|
| PH-01 High · activation risk | `connect/kubo-compatibility.json`, `OperationalAccess.cs` and `OperationalHost.cs` transfer paths. Desktop 0.50.1 / Kubo 0.43.1 has read and inventory evidence only. Cache-only and recursive offline guarantees remain false. | Enabling content scopes prematurely could fetch unexpected data or spend unaccounted resources. Keep owner-local export, import and operational qualification closed. Require witnessed disposable tests before enabling each route. | Packaged Desktop denial, missing descendants, complete CAR staging, revocation and allowance tests passed. Actual daemon effects and unrelated clients remain outside this proof. |
| PH-02 High · execution risk | `connect/native/WebsiteConnection.cs` lifecycle, `ConnectedOwner.ForDesktop`, `StorageBinding.Capacity`, `PrivateStorage.cs` and worker policy. A live launch would depend on Windows ownership, protected files, volume identity and actual confinement. | Wrong process, redirected volume or rollback could invalidate authorization or accounting. Keep launch on hold. Verify these controls on an explicitly approved isolated target. | Pipe, identity, grant, allowance, recovery vectors and worker exclusions passed offline. Same-user compromise, coherent rollback or loss of every witness cannot be ruled out. |
| PH-03 Medium · scope | `connect/website/connect-actions.js` group handler and `development.mjs` injection. A nested IPFS link previously initiated whole-root decisions and a fixture write. | A user could authorize a larger operation than the entered path suggested. Fixed by reusing `js/script.js` resolveCidInput and the existing Use root CID step for pin and verify. | Edge observed zero prompts and writes on the nested address. Explicit root selection still required a new click. Historical binaries do not contain the correction. |
| PH-04 Medium · misleading evidence | Same handler, reset and viewer listeners. Editing a CID left a verified result for its predecessor. | A different root could appear preserved. Fixed by clearing scoped results on changes or lost access, aborting affected requests and ignoring late completions. | Signed Edge edit, disconnect, denial, duplicate, revoke and interrupted receipt cases passed. Cancelling after dispatch cannot reverse a completed write. Check the record. |
| PH-05 Medium · accidental disclosure | `.gitignore` and `tools/release.mjs` assertNoPrivateReleasePaths. Synthetic repository/config paths were neither ignored nor rejected. Existing public inventories were allowlisted. | An accidentally copied repository or Desktop backup could enter version control. Added .ipfs, IPFS Desktop and PinHive-Backups directory protection. | Previously failing regression passed, including nested, case-normalized and prefixed paths. Git check-ignore matched all three. Arbitrary names, forced additions, existing history and unknown secret formats remain outside the filter. |
| PH-06 Medium · release integrity | `tools/release-evidence.mjs` windowsPlan and `connect/observer/operations.mjs` verifiedAssets. Current inputs differ from the frozen 60-path source commitment and 49-asset digest. | Packaging stopped. Preserve pins until separate review of the final changes, manifest, assets and exact source bytes. No replacement digest was approved. | One automated failure and a separate asset refusal reproduced the hold. Checks following the first failure in windowsPlan were not reached. Old builds cannot qualify new source. |
| PH-07 Low · version attribution | `tools/source-review.mjs`, release-evidence output, distribution packet test and release docs mixed .41, .44 and .49. | A new review could be mistaken for obsolete evidence. Unified prospective names under wallet-enabled-v0.9.37-connect49-development and checked the source policy version. Updated stale planned assembly and native count expectations. | In-memory source ZIP inventory and label passed. Full historical packet test excluded. Preserve retained site byte expectations until a fresh site is approved. |
| PH-08 Low · measurements and touch | `status.js.txt` paintIndicators / paintPinCount, `connect-actions.js` usage, `status.css`, `js/viewer.js`. Single records displayed as plural, adjacent actions touched and traffic attribution needed clarification. | Fixed pin record wording, accessible name, small byte units, unrelated traffic and reset explanation, spacing, 44 px operation buttons and CID guidance. | Edge totals, labels, keyboard refresh and seven widths passed. Sampled visual checks cannot establish full assistive technology compatibility. |
| PH-09 Informational · pairing gap | `js/public-pinning.js` initializeGuestGuide, `connect/website/bridge.mjs` openStatusBridge and `WebsiteConnection.cs`. A public visit has no app-issued launch. | Direct public pairing remains unavailable. Keep app-first instructions pending an owner decision on the optional handoff below. | Public and unpaired access, approved tab, races, replay and expiry passed. No production HTTPS or OS registration test. |
| PH-10 Informational · local safeguards | Git hook configuration and `tools/release.mjs` checkTrackedPaths. No active pre-commit or pre-push hooks were found in the inspected checkout. | Manual Git operations can occur before release checks. Owner should inspect the exact staged inventory and review redacted scan results before publication. No hooks installed. | Source catalog, profile and mock worktree checks passed. No historical Git secret sweep or remote repository audit. |

### Security review by boundary

- **Browser and untrusted content.** Reviewed CID and path parsing, DOM insertion, escaping, clipboard and export handling, external links, URL policies, storage, error reporting and CSP in `js/cid.js`, `ui.js`, `gateway.js`, `viewer*.js`, the site server and release transformation. Static reconstruction uses isolated rendering, restricted presentation and no retrieved script execution. Tests cover hostile markup, external resources, unsafe paths, aliasing, decompression and graph bounds. The viewer caps archives at 8 MiB, file preview at 2 MiB and depth at 12. Plain text and raster limits further restrict rendering. Do not relax CSP for legacy websites. Public gateway traffic can disclose the requested CID to an operator. Local browser drafts and receipts are user-editable, unsuitable as authorization evidence.
- **Identity and protocol.** The signed site uses the exact numeric loopback origin on port 49770 and bridge on 49768. Host and Origin, launch state, ephemeral page key, sequence, signature and session all matter. Page reload or stream loss ends authority. Tested invalid proof, changed origin/host, altered messages, replay, expiry, two competing tabs, refresh and revocation. No reusable daemon credential is needed by this page. The legacy development companion uses a different same-tab token model in `js/local-pinning.js` and `companion/server.mjs`. Keep it outside public delivery and the signed operational path. Use the public adapter and keep production local network access denied. Real browser network-permission and DNS behavior remain untested.
- **Native authority.** Reviewed launcher and single-instance logic, `Desktop.cs`, `Bundles.cs`, website process start and cleanup, private worker graph, request framing, socket and process ownership, restricted argument sources, asset checks, storage paths, reparse rejection, cancellation and shutdown. The owner should retain reusable authority and expose specific decisions only. Worker permission flags and in-process connection checks provide defense in depth. They do not demonstrate an OS isolation boundary. Real PID replacement, reparse races, local ACLs, temporary files, crash cleanup and orphan prevention need native observation.
- **Wallet and providers.** `js/wallet.js` requires an explicit account proof, mainnet, at least one MOOP, a bounded five-minute session and fresh checks. Signed local operations add independent consent and account challenge checks. The owner builds fixed JSON-RPC calls and requires agreement from configured HTTPS providers. `ProvidersQualified` remains false. Different head heights can deny valid use, and two services agreeing does not guarantee an honest or fresh chain. Keep disagreement, malformed results and outages fail-closed. No live balance, transaction, wallet extension or provider test.
- **IPFS and community.** Reviewed `connect/pinning/car.mjs` stageVerifiedCar and dispatchStagedCar, `coordinator.mjs` dispatchReserved, observer review and history, owner transport, publication, discovery and Founding Hive admission. Tests bind complete staged content to the request and guard delayed dispatch, limits, shared subgraphs, receipt persistence, signed lineage, rollback, expiry, overlapping demand, concurrent admission and lock replacement. Readback checks content and recursive state. No local observation establishes network-wide replication or future retention. No publishing identity was used. Public discovery freshness and independent operators remain open.
- **Resource and recovery policy.** Admission controls cap PinHive work. The owner's 32 MiB transfer and 1 MiB preservation settings are private defaults. Volume checks include 1 GiB plus three times the request as conservative headroom. A repository target, unique payload accounting, CAR bytes and actual disk allocation are different measures. PinHive cannot cap unrelated Desktop traffic, daemon overhead, concurrent disk usage or wire bytes already received. Ambiguous writes retain reservations. Review encrypted recovery, first-use evidence, archive readback and retained history before reconciliation. No silent reset, replay or unverified credit.
- **Supply chain.** Checked the 187-entry source catalog and local source export in memory, 130-path Connect allowlist, registry path and SHA-512 integrity field format for 38 lock records, ten installed production package identities and notices, license tests, ethers/ws guard and existing runtime provenance evidence. Reused the [Windows trust record](../../connect/packaging/WINDOWS.md). No registry query, new CVE feed, package download, clean rebuild or renewed certificate verification. An installed version match does not authenticate every installed byte. Repeat time-sensitive checks before a separately approved build. Both current public profiles passed private-path and credential-pattern checks in memory. The known synthetic diagnostics example is narrowly excepted in source review. No new public artifact was produced.
- **Hosting and distribution.** Reviewed exact profile/target checks, pinned site bytes, mock Pages worktree and rollback, response headers on success/error, signed update policy, downgrade, withdrawal, replay and cancellation tests. Dedicated hosting still needs independent HTTPS byte, redirect, MIME, refusal, frame-ancestors, transport, referrer and permissions checks. Keep Pages test-only. Installation signatures, update trust, rollback and uninstall have no current Windows acceptance.
- **Historical antivirus evidence.** NativeChecks.exe (Barys), native-resources.ps1 (Pantera) and STATIC-REVIEW-49.txt (Boxter) remain retired. Preserve the block, quarantine and remediation records. No false-positive classification or inference of current application safety. Bitdefender VSSERV and BDProtSrv were running at the post-preview check. Service status cannot attest notification history. No quarantine action, exclusions or new inspection mechanism.

## 8–9. First visit, visual design and accessibility

The landing page says what can be explored and preserved. A newcomer can browse and plan without signing. The Personal walkthrough explains why Desktop runs the node and why Connect needs approval. The actual public journey stops at guidance. A user must currently start in Connect, confirm their public Peer ID, open the app-issued tab and compare the approval code. The guide correctly warns that a public installer is unavailable. Do not promise a ready node from the public guide, a wallet connection, a saved plan, a cache hit or a gateway response.

The dark teal identity, hierarchy and navigation remain intact. Checked keyboard and pointer paths, tour and Help focus return, form errors, notices, empty/unavailable readings, pending grants, revocation, viewer escape, long IDs, reduced motion, and mobile and tablet wrapping. The signed dashboard had no measured horizontal overflow at 320, 375, 390, 430, 768, 1024 and 1440 pixels. Six representative screenshots were kept outside the repository. Body foreground and muted text against the sampled body color computed to about 16.8:1 and 8.4:1. This is a sample only. A compact inline link measured 18 px high. Check spacing, zoom, high contrast, screen-reader announcements and touch on physical devices before beta. No systematic layout-shift or complete WCAG measurement.

The disabled local pin action beside the private operational action could confuse newcomers. Once a real capability is qualified, show one clearly named primary action per context. Retain separate cache, retrieval, preservation and verification decisions. Explain that an uncertain receipt calls for checking the record before any further attempt. Keep revocation available without a wallet.

## 10. Architecture and performance

| Measurement | Observation and limits |
|---|---|
| In-memory wallet-enabled website | 47 entries, 965,862 bytes. Local embedded website, 49 entries, 1,107,574 bytes. Neither number includes the Windows runtime or represents transferred wire bytes. |
| Instrumented Edge visit | Guest DOMContentLoaded end at 71 ms with 872,446 reported resource bytes. Signed local page at 168 ms with 1,010,589. Four initial signed route exchanges. Single intercepted observations, no production latency estimate. |
| Generated 4,096-block CAR case | 864,524 bytes received and admitted, 708,817 encoded, largest frame 3,048 bytes. Final sample 43 ms wall time, reported process CPU 109 ms and RSS 203,423,744 to 205,942,784 bytes. Shared Node test process, no isolated allocation or native peak claim. |
| Founding Hive synthetic feed | 96,345 bytes, one build 410 ms and cached reuse below timer resolution. Limited evidence for retaining verification caches. |
| Native and real networks | Package size was not remeasured. No reliable native startup, idle CPU, RAM, actual disk amplification, real IPFS traffic or Ethereum request latency measurements. |

Keep the local owner, stateless short-lived browser proofs and independent content verifier. A second daemon, public broker or background service would add operational costs without resolving acceptance. The biggest maintenance burden is keeping development, historical and packaged paths distinct. Preserve a single signed operational route. Share test fixtures instead of duplicating journal logic. Keep passive checks coalesced, bounded streaming and refresh throttles. Profile actual Desktop and browser resource costs before modifying limits. Windows-specific ownership and protected storage remain platform dependencies.

## 11. Final regression ledger

| Distinct selected cases | Passed | Failed | Skipped |
|---|---:|---:|---:|
| Browser suite, uninterrupted 115 cases | 113 | 0 | 2 |
| Additional signed refusal / capacity case | 1 | 0 | 0 |
| Public website in-memory profile previews | 8 | 0 | 0 |
| Accounting, community, diagnostics, node, requests, viewer, CAR, readings, HTTPS policies and release records | 206 | 1 | 1 |
| Founding Hive, distribution, Pages and release safeguards | 39 | 0 | 0 |
| Selected activation, coverage and origin guards | 4 | 0 | 0 |
| **375 distinct cases** | **371** | **1** | **3** |

Zero cancelled. The six dashboard cases passed together after the last addition. The final release-record rerun reproduced the same failure in 18 cases. Overlapping reruns, exploratory failures and screenshot instrumentation are excluded from totals. The failure at `connect/tests/release-record.mjs:125` was **Unreviewed Connect source inputs** in windowsPlan. A separate in-memory verifiedAssets call rejected **Unapproved local assets**. Both old approvals stay intact.

Reported skips were downloaded live publication import, inline Edge pairing with mock Kubo writes and the opt-in HTTPS trial browser case. Five more cases were excluded by name from the release/Founding group before selection. These require server startup, a development API listener, reviewed Pages artifacts, release generation or historical packet inspection. Only four named guards were selected from pinning and companion suites. This was a broad authorized subset. No live listeners, Windows builds, installer, external wallets or production IPFS. Seven PowerShell scripts parsed, changed JS was loaded by tests, the Connect source check passed and read-only diff whitespace checks reported no errors. Git warned about automatic line endings. Preserve exact bytes when reviewing future commitments. README.md, docs/ROADMAP.md and LICENSE hashes matched the starting values.

## 12. Files changed in this review

- UI and integration · `js/viewer.js`, `connect/website/development.mjs`, `connect/website/connect-actions.js`, `connect/website/status.css`, `connect/website/status.js.txt`.
- Fixtures and regression · `connect/tests/archive.mjs`, `connect/tests/signed-session.mjs`, `tests/browser.test.mjs`, `tests/distribution.test.mjs`, `tests/release.test.mjs`.
- Release safeguards · `.gitignore`, `tools/release.mjs`, `tools/release-evidence.mjs`, `tools/source-review.mjs`.
- Records · `docs/LAUNCH.md`, `docs/RELEASE.md`, `docs/DEVELOPMENT_HANDOFF.md` and this review. Existing unrelated working changes are outside this list.

## 13–15. Decisions and shortest safe path

1. **Before any native work, high security benefit, small review effort.** Review the root-selection and stale-evidence changes, then freeze a new source snapshot. Compare the primary website manifest, independent 60-input and 49-asset commitments, worker policy and packet expectations. Reconcile exact byte counts and rerun all stopped checks. Never auto-approve the digest computed by the build under review. Keep both 114522d8e74855a7 builds and their nine-file evidence unchanged. They predate these website changes.
2. **Resolve the entry point, high user benefit.** Retain app-first pairing as the simplest defensible default. If a public Connect button must open the app, consider an owner-approved fixed, parameter-free OS handoff that can only bring up the native welcome screen. Treat any invoking site as untrusted. No caller-chosen callback, CID, token, command or grant. Require an explicit native gesture to begin a fresh signed local tab and normal comparison. Account for handler hijacking, unwanted prompts, missing-app fallback and uninstall. An exact-origin HTTPS trial is a larger alternative requiring origin, browser local-network permission and host acceptance. Neither design was activated. Do not expose Kubo RPC or pass reusable credentials to the website.
3. **Before beta, high effort and mandatory.** Select a safe independent Windows target and obtain separate build and execution approvals. Do not use the primary account. Observe non-elevated startup, welcome UI, expected workers and loopback sockets, process ownership, invalid and simultaneous launches, safe termination, worker failure and restart. Test stock Desktop and Web UI coexistence, node change and refusal, provider disagreement, native approve/decline, revocation and reconnect. Validate protected first use, wrong volume, low disk, concurrent changes, pre/post-dispatch interruption, encrypted restore, reconciliation and cleanup across actual restarts. No production content access. Qualify each disabled route separately with a disposable repository and independent observations before any activation.
4. **Before distribution.** Require independent review, current runtime and advisory evidence, explicit antivirus disposition or applicable owner decision, trusted signing, fresh reproducible package comparison, install/update/downgrade/uninstall evidence, representative provider/wallet and hosted HTTPS verification, rollback and owner release approval. No approval is implied here.
5. **Later.** Revisit redundant development-only controls, wider platform support and deeper performance tuning after measured demand. No architecture expansion is necessary for continued offline work.

## 16. Disposition

| Decision | Result | Reason |
|---|---|---|
| Continued source development | GO | Existing offline harness demonstrates real UI progress within feature freeze. |
| Native execution now | NO-GO | Suspended primary-machine trial, no approved isolated target or current integrated package. |
| Private beta | NO-GO | Native, live wallet, Desktop, recovery and full hosted journey remain unqualified. |
| Public release | HOLD / NO-GO | Gate B deferred and unpassed. Independent review, signing, installation, hosting and final approval remain open. |

---

# PinHive 0.9.37 and Connect 0.9.37.41 operational integration

**Current review · [Connect 0.9.37.49 private source](../../connect/DEVELOPMENT.md#private-windows-candidate-093749).** Historical and publication readback paths integrated behind closed gates. [Node issuer evidence](../../connect/packaging/WINDOWS.md#fresh-node-issuer-results) retained. [Targeted tooling review](../../connect/packaging/WINDOWS.md#build-only-security-decision) supports requesting two private builds and static comparison only. Both antivirus dispositions, independent security review, build and actual Windows acceptance remain outstanding. Release on hold.

**Prior review · [Connect 0.9.37.48 private source](../../connect/DEVELOPMENT.md#private-windows-candidate-093748).** First-use, volume checks, paired providers and private viewer integrated at source level. [New setup evidence](../../connect/tests/NATIVE-ACCEPTANCE.md#automatic-setup-and-private-exercise) includes a misleading path. Validate on Windows before trusting discovery. Restricted profile only. Keep all execution and distribution holds.

**Prior review · [Connect 0.9.37.47 private source](../../connect/DEVELOPMENT.md#private-windows-candidate-093747).** Stock local approval and separate PinHive accounting implemented in source. [New Kubo evidence](../../connect/tests/NATIVE-ACCEPTANCE.md#stock-rpc-and-shared-blocks) covers shared blocks and unchanged baseline pins. Native execution, trusted storage/provider setup and content activation remain open. Hold release.

**Prior review · [Connect 0.9.37.46 private source](../../connect/DEVELOPMENT.md#private-windows-candidate-093746).** Digest-bound owner import added with activation closed. [Interrupted import and block inspection](../../connect/tests/NATIVE-ACCEPTANCE.md#interrupted-import-and-local-block-inspection) showed residual cached data and a mode-selectable grant. Ordinary enrollment, hard resource limits and native execution remain open.

**Prior review · [Connect 0.9.37.45 private source](../../connect/DEVELOPMENT.md#private-windows-candidate-093745).** Native read credentials removed from worker IPC. Verified CAR staging connected to coordinator. [Import under GC](../../connect/tests/NATIVE-ACCEPTANCE.md#verified-car-import-during-garbage-collection) qualified for one complete fixture only. Normal Desktop enrollment, hard resource limits and native content operation remain unqualified. The entries below preserve prior reviews.

**December 14 follow-up · .44 remains on hold.** [Enforcement review](../../connect/DEVELOPMENT.md#enrollment-and-enforcement-decision) and [additional Kubo controls](../../connect/tests/NATIVE-ACCEPTANCE.md#alternative-gateway-and-import-experiment). The no-fetch gateway warrants further compatibility and access review. A dag/import path grant also permits retrieval during pinning. Preserve the existing owner and worker denials.

**Current source · Connect 0.9.37.44.** [Source changes and verification](../../connect/DEVELOPMENT.md#private-windows-candidate-093744) · [Authenticated Node distribution and enrollment limits](../../connect/packaging/WINDOWS.md) · [Integrated matrix](../../connect/tests/NATIVE-ACCEPTANCE.md#integrated-beta-matrix). [Real Kubo results](../../connect/tests/NATIVE-ACCEPTANCE.md#measured-kubo-results) show that a cache credential can fetch and recursive pin can retrieve missing content. The .42 checksum comparison is resolved. Build, native acceptance and release remain on hold. The following review describes .41 and its immediate remediation.

December 14, 2026 · **Private source review. Hold integrated beta, native execution and public distribution.** The [launch record](LAUNCH_RECORDS.md#pinhive-0937-launch-review) identifies the wallet-enabled website. The restricted 0.9.35 snapshot is retained for recovery only. The prior 0.9.36 review below is historical.

## External review remediation

December 14, 2026 · PinHive 0.9.37 and Connect 0.9.37.41 · Reviewed source `ccbbb29ffb41a3e3202b622ae34092ef7742b91f`. **Hold public distribution.** The investigations below are recommendations for separate review. Normal activation remains disabled. Gate B remains deferred and unpassed.

### Confirmed and corrected

- The two website tests referenced untracked release directories. The primary test now builds a temporary wallet-enabled site, verifies its manifest against source, and checks separation from Connect. A disposable schema-1 fixture exercises the 43-path historical verifier, HTML policy and tamper rejection. This does not authenticate a historical release. The hosted and development document mocks now verify the access-change listener, including its absence outside the hosted entry.
- A terminated publisher could strand an ownerless exclusive file. See [interrupted ledger writes](../FOUNDING_HIVE.md#interrupted-ledger-writes) for the new ownership protocol, crash windows and manual holds.
- The terminal companion compared pin and publication confirmations with string equality. Both now require canonical 64-character lowercase hex and compare 32 bytes with [timingSafeEqual](https://nodejs.org/docs/latest-v22.x/api/crypto.html#cryptotimingsafeequala-b). The comparison protects equal-format secret values. Request parsing, malformed input rejection and the rest of the endpoint still have observable timing differences. This was a hardening opportunity. No successful timing exploit was demonstrated.

**Reproduction.** System Node 22.15.0 on Windows, existing dependencies, disposable copies of the 185 tracked source-catalog files without release directories, local mock RPCs and synthetic state. Used the package scripts' test file lists. Before changes, 38 Connect cases passed, four failed and two opt-in Edge tests skipped. After changes, 42 passed with the same two skips. Both runs excluded the Windows private resource policy test via `--test-skip-pattern="^private resource policy persists partial observations"` because its storage helper launches a native process. This filter was confined to this review. No skip was added in source. The full main list passed 152 tests, including six added here. Process-existence results and the lost-owner race were simulated against real temporary filesystem operations. No live ledger, forced process termination, power-loss, real wallet or actual daemon test. This is source reproducibility with installed dependencies. A clean dependency installation on another OS remains independent work.

### Kubo authority and enrollment decision

1. **Keep the existing boundaries pending evidence.** [Kubo 0.43.1 authorization](https://github.com/ipfs/kubo/blob/v0.43.1/docs/config.md#apiauthorizations-allowedpaths) restricts RPC path prefixes. Version is an exception. Read, export and pin can be different path grants. Cache and retrieve both use `/api/v0/dag/export`. Separate strings cannot enforce different query options on that path. Four logical permissions remain useful. Three daemon credentials could match the three path groups only if an independently reviewed owner enforces the two export modes. Keep the four current grants until that decision. Never substitute an unrestricted token.
2. **Test the daemon before changing architecture.** [Export](https://github.com/ipfs/kubo/blob/v0.43.1/core/commands/dag/export.go) uses the request API. Local-only can yield partial content. Retain complete CAR verification. [CoreAPI](https://github.com/ipfs/kubo/blob/v0.43.1/core/coreapi/coreapi.go) selects an offline exchange but also retains the node pinner. [Pin.Add](https://github.com/ipfs/kubo/blob/v0.43.1/core/coreapi/pin.go) calls that pinner. [Recursive traversal](https://github.com/ipfs/boxo/blob/v0.43.0/pinning/pinner/dspinner/pin.go#L301) uses the pinner's DAG service. [Pin command](https://github.com/ipfs/kubo/blob/v0.43.1/core/commands/pin/pin.go) also handles provider announcements. Prove descendant behavior and announcement effects separately. No assurance of zero network activity follows from `offline=true`.
3. **Prefer one broker.** The existing Windows owner checks the held image, exact socket, consent and limits, then releases a bearer value to the trusted worker. It cannot enforce every HTTP byte after release. If stronger isolation is required, evaluate keeping secrets and the fixed request construction together in that owner, streaming bounded results over the existing authenticated channel. Keep the coordinator and verifier. A second proxy adds a listener and lifecycle, and provides no protection if clients can still contact an unrestricted daemon. If the required guarantee includes hostile same-account programs, a user-mode broker alone cannot provide it.
4. **Enrollment.** First confirm support for a Desktop-mediated grant or a reviewed, opt-in local integration on the exact Desktop and Kubo pair. I found no verified one-click scoped enrollment contract. A future native approval should show the verified Peer ID, permitted actions, actual repository volume, RPC privacy implications and how to revoke. A trusted Desktop-side mechanism must deliver narrowly scoped grants privately to Windows and allow revocation without putting secrets in the web page, URLs or logs. Check Desktop and Web UI continue working before and after withdrawal. Preserve guest browsing when unsupported. Do not silently edit daemon settings, read general keys, or add a service. If upstream cooperation is unavailable, request an explicit design decision before offering operational onboarding.

**Minimum future isolated evidence.** Use disposable repositories and one controlled peer, no public network or personal data. Record each version, binary digest, RPC result, pin listings, local block changes, peer requests and bytes, and provider activity against an idle baseline. A fully disconnected miss alone cannot prove that no network attempt was made.

| Check | Required outcome |
| --- | --- |
| Missing, wrong, withdrawn and crossed grants | Protected paths denied with no effects. Record the version exception. Confirm Desktop retains its own intended access. |
| Cache-only export with root absent, then root present and a descendant absent | Peer has the missing content. No fetch attempt, new blocks, pin or accepted partial CAR. Authorized retrieval of the same fixture must succeed as a positive control. |
| Recursive pin with missing descendant, then complete local graph | Missing content fails without retrieval or pin. Complete local graph needs separate approval, one recursive pin and independent CAR readback. Account for provider announcements separately. |
| Wrong process, expired session, cancellation and interruption | Deny changed owner and stale grants. Stop transfers and measure residual daemon work. A lost reply never triggers automatic redispatch. |
| Capacity and budget | Reject low space, oversized and overlapping work. Compare observed daemon traffic, cache growth, disk use and post-cancel activity with host limits. Host byte caps and free-space checks cannot impose a hard daemon quota. |

### Recovery and compatibility

**Continuity.** Keep missing, inconsistent or pending evidence write-blocking. A complete local wipe can resemble first use. A coherent older copy can pass internal consistency checks. Before first write on an existing node, require enrollment continuity or explicit reconciliation against independent evidence. A user-controlled encrypted export could bind node fingerprint, generation, journal digest, accounting high-water marks and pending intents. Preserve a copy outside the account's write reach. Authenticate it with an independently retained secret or key, verify freshness against an independent record and reconcile pins without granting credit or replaying writes. No local-only design proves freshness after an attacker can replace every copy and key. No central service or blockchain transaction is necessary for this limited recovery model.

**Compatibility.** ConnectedOwner currently pins one install location and one Kubo SHA-256. Extend the existing compatibility inventory only after approval. Generate an embedded, reviewed list of Desktop version, allowed canonical relative install root, architecture, Kubo hash, expected version and qualified capabilities. Require verified upstream provenance for each update and independent review of the downloaded bytes. Keep file locking, link refusal, held process lifetime, exact established socket, node identity and revocation on change. An unknown update stays guest-only. Avoid path wildcards, trusting a version string or learning a digest on first run. Monitor [Desktop maintenance status](https://github.com/ipfs/ipfs-desktop) before making onboarding dependent on new upstream work.

### Other release recommendations

- **MOOP.** Eligibility is a balance observation. Transferring the same MOOP between wallets can multiply per-wallet allowances. Keep current limits and global backstops. Measure aggregate demand, unique roots and pending load without linking identities. Any holding period, additional quota, cancellation or eligibility change requires separate policy approval.
- **Antivirus and signing.** Preserve the two detection holds and quarantine. Keep the retired harness out of builds. After owner approval, request [Bitdefender review](https://www.bitdefender.com/business/support/en/77211-343057-submitting-sample-files-and-websites-for-analysis.html) of the exact affected artifacts with provenance. Evaluate [Microsoft Artifact Signing or a trusted publisher certificate](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation), timestamping and [MSIX publisher matching](https://learn.microsoft.com/en-us/windows/msix/package/signing-package-overview). Signing cannot resolve a detection by itself.
- **Browser.** Keep the prior external publication import and loopback pairing integrations unqualified. Separately authorize exact reviewed public bytes in a disposable offline profile and a distinct simulated socket fixture with no real node. These are separate from the two opt-in Connect Edge skips above.
- **Verification.** Consider a [minimal read-only Actions job](https://docs.github.com/en/actions/reference/security/secure-use) on a hosted Linux runner with no secrets, full-SHA pinned actions, reviewed Node and lockfile, lifecycle scripts disabled, time limits, no persisted checkout credentials and the two default test scripts. Report opt-in skips. Keep privileged Windows acceptance and publication separate. Test the proposed workflow in isolation before adoption.
- **Disclosure.** Enable and test [private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability) after owner approval. Publish a monitored contact, supported versions, acknowledgement expectations and instructions to omit secrets. Keep unresolved details out of public issues.
- **IPFS-first delivery.** Retain the exact site CID. Require an approved isolated HTTPS origin serving those bytes, with the reviewed response headers on success and error paths. [Subdomain isolation](https://docs.ipfs.tech/how-to/gateway-best-practices/#use-subdomain-gateway-resolution-for-origin-isolation) and [HTTP framing protection](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors) serve different purposes. HTML meta cannot apply frame-ancestors. Verify the actual gateway, MIME, cache, framing and origin behavior before enabling wallet use. Preserve Pages as a test host.
- **Simplification.** Keep one primary wallet-enabled site, the recovery profile, one owner, one coordinator and shared CAR verification. Prefer shared test fixtures and one generated compatibility inventory over another proxy, duplicated per-version logic or a second privileged application. Keep native and browser content verification independent.

## Authenticated operational path

The public application has no privileged transport. The embedded copy at 127.0.0.1 port 49770 adds the local controls. They stay hidden until a signed, current status advertises each capability. The normal worker uses the shared website controller without a privileged host, with HTTP 404 for the operation route. No environment variable, URL, command or wallet grant can enable it.

The private [Windows worker](../../connect/observer/windows-worker.mjs) checks the ordered embedded route digests and runs the shared website controller. [Windows host binding](../../connect/observer/windows-host.mjs) supplies the existing [operational coordinator](../../connect/observer/operations.mjs) with a host-selected node, process epoch and capability subset. Only WinForms can bind the authenticated inherited pipe. The verified local page uses P-256 discovery, challenge, comparison, approval, an open revocation stream and increasing signed counters on port 49768. POST /operation binds the exact command digest, page, instance, origin and grant. Response signatures include the request, status and body. A stale node observation terminates an operational grant even if a later refresh arrives.

| Workflow | Entry and host behavior | Limits and recovery |
| --- | --- | --- |
| CID viewing | Pin → Content Viewer → Inspect cached content or Retrieve and view. The browser requests a fresh host ownership challenge. The host checks the signature, mainnet MOOP balance independently and exact native permission. Retrieval checks a bounded CAR and a second cache-only export on the same peer and process. The viewer independently verifies the root and path. | Supported SHA-256 raw and DAG-PB forms, including eligible UnixFS directories. At most 8 MiB, 256 blocks and 2 MiB per displayed file, subject to lower host limits. No pin, retrieved script, dependency fetch or gateway fallback. Manual entry, paste and local inspection remain available. |
| Pin and contribute | Pin with Connect requires fresh personal eligibility. Explore → Contribute with Connect validates the signed, unexpired request and CID without requiring a contributor wallet. Both need explicit native retrieval review followed by a different single-use recursive decision bound to the reviewed size and intent. | Recheck identity, process, both pin lists, admission and authorization. Reserve the witnessed intent before the one cached recursive pin. Demand exact acknowledgment, recursive listing and independent third CAR before confirming the receipt. Reviewed records currently cap each graph at 256 blocks and the journal at 16 intents and 1,048,576 total encoded bytes. |
| Recovery | Verify local pin uses protected cache-only readback. Check contribution is wallet-free for the matching signed request fingerprint and existing volunteer record. | Cancellation after persistence, a lost reply or missing receipt leaves uncertainty. Check the original journal and both locally retained witnesses. An observed pin cannot replace the missing receipt. Hold subsequent writes for independent reconciliation. No automatic retry, unpin, new credit, reconstructed witness or grant restoration. |
| Monitoring | Personal → Check traffic or Monitor this session uses the existing scoped five-read counter sequence and accounting profile. A separate native decision authorizes recurring one-minute observations. | Revalidate balance for each sample. Show rolling totals and applicable billing data. The private profile uses default settings and no custom billing allowance. Stop is wallet-free. A stale snapshot, disconnect or proof loss stops sampling. No unattended background daemon or traffic throttle. |
| Publication | Saved signed publication → Verify with Connect checks the host-selected signer, sequence and predecessor, exact block, and recursive presence before and after cache-only readback. | This host accepts the embedded founding checkpoint or its direct signed successor. No publication, upload, public availability claim or automatic history advancement. |

The Desktop adapter uses scoped version, identity, inventory, repository and traffic reads. The private [Kubo adapter](../../connect/observer/desktop-operations.mjs) uses fixed loopback POST requests for DAG export and cached recursive pinning. Before sending, the host must verify the exact connected socket and supply a separate credential for each scope. A repository measurement and a positive host disk and allowance decision are both required. The offline query option alone cannot establish non-retrieval or constrain daemon bandwidth. No production credential or implicit fallback exists.


## Current Windows inputs and remaining work

[Build, pre-enrollment and integrated acceptance](../../connect/packaging/WINDOWS.md). Connect 0.9.37.41 is a private source plan. Standard builds include an inert operations.cjs. Only a separately selected reproducibility build selects the worker at compile time. The previous 0.9.37.40 plan had no operational bootstrap. Its 80 control and build inputs now total 86. Added OperationalAccess.cs, OperationalHost.cs, PrivateStorage.cs, operational.json, normalize.mjs and private-msix.ps1 to that list. Changes within the old set cover build.ps1, Bundles.cs, ReadAccess.cs, WebsiteConnection.cs, observer/read.mjs, website/bridge.mjs, website/controller.mjs and website/package-local.mjs. The operational build checks the ordered asset digest before compression and the worker checks it again on startup. All 49 local assets are byte-identical. The separate 34-input operational closure overlaps this inventory. The packet records each hash and six allowed Node built-ins. Shared verification and accounting modules were extracted from the former mixed production and qualification graph. Fixture, command-line, native PowerShell and disposable adapters stay outside it.

The Windows owner holds explicit grants under the signed-in user. Consent is bound to the same CID, node, approved account or signed request, action and size. A fresh decision is required for a write. Monitor consent covers retained counter history and expires with the proof. The host checks the enrolled fixed volume and application disk for at least 1 GiB plus three times the request, alongside repository and cumulative journal limits. This is admission control. Kubo may still cache data or use bandwidth beyond the received CAR. Prove the daemon boundary independently.

The journal and traffic profile use per-user protected local storage, linked-file refusal, current-user DPAPI, digest compare-and-swap, flushed writes and two sealed witnesses in separate local trees. Recovery can complete a pending rename only if both witnesses already match and a journal append preserves its prefix. Other partial states lock the stream. A dispatched intent without receipt blocks new writes. Same-account compromise, complete deletion or coherent restore of **all** local copies cannot be ruled out by these local witnesses. Qualify retention across installer actions and provide independent recovery continuity before production.

The private broker requires pre-enrolled least-privilege credentials. A usable standard Desktop provisioning path, verifiable cache-only enforcement and trustworthy volume mapping remain essential. A configured provider is independently queried by the host with HTTPS, fixed requests, no proxy or redirects and a 4 KiB response ceiling. The operator must establish its trust. No real provider was consulted. No public activation, standalone Kubo configuration change, external publisher trust advancement or production permission follows.

## Offline evidence for 0.9.37.41

126 cross-component checks passed. They include nine prior integrated cases and six Windows owner pipe cases. The latter drive signed operations through the private controller, framed requests, production fixed-path reader and writer, authorization and verification, with synthetic sockets, host replies, storage, provider and wallet. They cover denial, cancellation and late replies, independent balance loss, capacity refusal, missing grants, wallet-free contribution, monitoring across reopen, interrupted receipt and duplicate prevention, malformed history and pinned publication. The 20 distribution, Pages and release checks cover both inventories. Diagnostics-only Roslyn analysis of the 14-unit integrated and ten-unit observer source sets used stand-in build constants. No binary emission. No actual ACL, DPAPI, TCP owner, Credential Manager, .NET HTTPS, installer or native shutdown qualification.

The previously pending embedded operations Edge case passed in an approved single-case invocation with installed system Node and Edge. The browser used a temporary offline context, synthetic MOOP, intercepted local assets and a signed in-process session. It verified directory retrieval, independent CAR checking, sandboxed HTML and clearing the viewer on input change. It did not use the packaged Windows owner. The prior bundled-runtime invocation remains rejected. Preserve both historical exclusions, external publication import and socket pairing. The earlier 103 browser passes remain scoped to their original bytes.

Earlier 39A operator sessions, the 100 MB disposable test and 0.9.32.40 Gate A remain useful separate evidence. No earlier result exercises this candidate. Keep both antivirus holds, Gate B deferred and unpassed, independent security review, real wallet and IPFS acceptance, trusted signing and installation, hosting verification and release approval open.

The new Edge case in tests/browser.test.mjs was syntax checked only. Automatic approval review rejected the proposed Edge invocation using the bundled runtime. The previous 103 passing Edge cases and two integration exclusions remain historical. Require the embedded UI case and the affected browser regressions on the exact current inputs under separate clearance. Gate B remains deferred and unpassed. Preserve the existing protected copy and prior evidence. No release authority is granted.

---

# PinHive 0.9.36 internal engineering review

December 14, 2026 · **Hold integrated beta and public distribution.** The [launch record](LAUNCH_RECORDS.md#pinhive-0937-launch-review) identifies the exact website, consent model, sign-off list and rollback requirements. This review covers the local working files. It does not certify a committed revision, an installed package or the live origin.

## User journeys and actual interfaces

| Journey | Implementation and review boundary |
| --- | --- |
| Guest, Pin and Help | The primary application starts without wallet interaction. Pin parses CIDs and IPFS paths, reports invalid addresses and can prepare a local draft. Settings, help, notices, keyboard navigation, focus return, empty lists, filters, scrolling and the optional tour were exercised in intercepted Edge. A connected account alone cannot authorize protected actions. |
| Wallet holder | Provider choice → mainnet account and token balance → explicit, expiring typed ownership proof → MOOP Verified. Hold at least 1 MOOP to unlock this feature. The five-minute proof is local to the active session. Account, chain, provider, timing and balance changes can invalidate access. Sensitive actions recheck eligibility. No token approvals, spending, fees to PinHive or staking. No live provider acceptance. |
| Requester | Request review → signed envelope → local store or explicit submission. The opt-in publisher in founding/service.mjs requires the publisher's own local origin. It independently checks signature, eligibility and measured size. Active accepted requests share a maximum of 100,000,000 bytes per eligible wallet. Cancellation and expiry release applicable reservations. The static public website and embedded Connect status page have no publisher intake route. A draft, signature or acceptance is no proof of retention. |
| Explore and My Hive | Configured checkpoint, signed feeds, bounded gateway discovery, history checks, local imports, ownership and receipt views are implemented. A verified publisher and predecessor chain matter even for valid content hashes. Offline checks used intercepted or generated responses. Public resolution, gateway reliability, a live publication cycle and its monitoring remain open. Local figures must stay labelled and stale or missing data must remain distinguishable from zero. |
| Contributor | Public discovery, voluntary selection, capacity planning, basic limits, pause, cancellation and disconnect remain free. Contributor capacity is independent of request allowance. Protected management and personal pinning require fresh eligibility plus explicit local authorization. A plan or a historical sighting gives no new credit. Actual storage still depends on an independently operated IPFS node. |
| Storage → Personal | Five onboarding steps and summary, Windows availability and recovery guidance, guest controls and MOOP-protected dashboard. No installer link. The public adapter has no node authority. The terminal development adapter and embedded native status mode are separate. Shared basic counts require native consent. Personal measurements additionally require a current wallet grant and lease. |
| Viewer | Pin → offline inspection → CID-bound raw bytes or CARv1 → verified graph → directory, file, index, source, inert text, raster or restricted HTML. Supports CIDv0 and CIDv1 in supported forms, nested paths, Up, root, cancellation and replacement. Strict subset of UnixFS. Maximum input 8 MiB, 256 blocks and 2 MiB per file, with further format and traversal bounds. Unsupported active sites get a source fallback. No fetched JS, active links, forms, wallet bridge, external resources or pin. |
| Returning user | Browser stores and publisher records have different lifetimes. Session grants are discarded. Independent journal witnesses, uncertain dispatch, prior contributions, retained traffic observations, anti-replay and reconciliation require separate treatment. Do not restore a grant from disk, infer a receipt from a later sighting or dispatch automatically after interruption. |

**Operator preview.** From Git Bash run `cd ~/Desktop/pin_hive_website/pin_hive/pin_hive && bash tools/preview.sh viewer`. Keep Bitdefender active, hardware wallets disconnected and Connect and IPFS stopped. Stop on any alert. Use only public test identifiers. Select all to replace an address and press Enter to validate it. The previously populated field was a fixture. Blocking all paste in the preview was a defect. The default viewer now starts empty. Clipboard policy was tested with a synthetic paste event and a separate browser edit. The real system clipboard was never inspected. Replace the final word with `directory`, `PinHive` or `MOOP` for generated examples, or `guest`, `personal`, `insufficient` or `verified` for Storage. Personal file picking, live content, transactions and publication are disabled in this preview. Close before switching modes. [Full procedure](RELEASE_HISTORY.md#synthetic-moop-preview).

## Findings and regression coverage

Severity describes the potential impact at the affected interface. These are first-party findings. No observed theft, real-world exploitation or professional assessment is implied.

| Priority | Finding and correction | Evidence and limits |
| --- | --- | --- |
| High before service exposure | Publisher settings could exceed the approved ceiling. Recovered active reservations could conflict. Bound configuration, reject duplicate owner and canonical CID records and over-budget recovery, require matching measured sizes for one root across wallets and reservations, isolate snapshots and flush writes before replacement. Reject conflicting JSON members and malformed UTF-8. | Admission, alias, expiry, replay, overlapping requests, stale writer and malformed ledger tests. Crash recovery and concurrent real services still need acceptance. |
| High privacy impact | Old dashboard history and measurements could survive a change of grant or node. Reset observation state on invalidation, scope accounting to its session and pairing, clear obsolete metrics and avoid a duplicate activation read. | Wallet and node state tests, chart stability and delayed mock responses. Recheck real tab, process and wallet changes together. |
| Medium | Stalled wallet prompts could keep the UI waiting after a switch. Cancel the local wait, bound explicit prompts and legacy discovery and discard late proof results. The wallet controls its own prompt. | Synthetic interruption, changed signer, dropped balance, stale proof and expiry checks. No access to a real wallet. |
| Medium | Ambiguous local JSON and loose publisher response handling could misstate state or retain work. Reject duplicate keys, bound accepted values and status responses, cancel unexpected bodies. | Store, admission and browser tests. Keep corrupt records for protected recovery. |
| Medium | Ambiguous observer framing, mutable snapshots and older counts after incomplete refresh could mislead a user. Check canonical encoding and UTF-8, freeze validated observations, deduct request elapsed time, mark older data historical on missing readings or failed node refresh. A cooldown alone does not represent a failed reading. | In-process observer and embedded site checks. Timer behavior, mobile header and real refresh require Windows acceptance. |
| Medium | Preview paste and preset behavior prevented normal address entry. Only plain text within the editable CID length limit is eligible. Generated content is labelled and cleared on replacement. | Manual entry, synthetic clipboard policy, replacement, invalid input, cancellation, directory, image and static website tests. |
| High before distribution | An artifact could be labelled with a version different from its application code. Compare configuration, package, lock, ZIP identity and embedded application version. Bind profile to deployment target and separate Windows plans from history. | Mismatched release selection, inventory, host policy, package integrity, withdrawal and recovery fixtures. External approval remains mandatory. |

The viewer host interface now distinguishes cache-only inspection from explicit retrieval. The second path requires a fresh host challenge, independent local permission for the exact operation, same node and daemon epoch, a verified first CAR and a separate cache-only export before handing verified bytes to the viewer. Cancellation, changed epoch, balance loss, corrupt output, reuse and excess blocks abort the review. Input limits apply during parsing. No live request adapter, HTTP route, write permission or credit is attached. A later adapter must demonstrate genuinely non-retrieving cache reads and bounded daemon work before connection. A valid CID does not establish safety or availability.

## Native delta and resource review

- Earlier owner testing covered onboarding, detection, approval, connection, statistics, refresh and disconnect. Stage 39A records include real Kubo 0.43.1 readings, amber and green status, historical Personal readings and eight-hour expiry. The final recorded Stage 39A launcher is `71592568f179107b`, six files totaling 101,212,318 bytes. Screenshots do not pin every action to that digest. Preserve the evidence and the unresolved intermittent startup rejection. The development Git base lacks a complete native revision history, so a line-by-line owner-build comparison would require a matching original snapshot.
- Subsequent work includes navigation and guest walkthrough recovery, resource warnings, session diagnostics and retention controls. The reproducible 0.9.31.40 resource build `3aa12dc12e1b3118` had six files totaling 101,235,159 bytes. Its unsigned inspection and 1,552-block evidence remain historical. The later unsigned 0.9.32.40 lab MSIX used `43c3fd6662f9ccc2` and older attribution.
- Gate A `67307f9192097c41` is a separate 0.9.32.40 read-only build with updated notices, 75 reviewed inputs, two matching runs and eight files totaling 101,271,731 bytes. Its hashes and the 40,573,829-byte historical unsigned MSIX were rechecked separately. Gate B remains deferred and unpassed. Keep preparation intact. No current binary was built or exercised.
- Current 0.9.36.40 source includes the newer wallet and dashboard rules, viewer, status hardening and local asset checks. The native build contains WinForms and observer and website workers. Browser access to 127.0.0.1 port 49770 uses a signed status exchange on port 49768 with discovery, challenge, review, status, refresh and disconnect. Launch and approval windows are two minutes, grant maximum eight hours, freshness 90 seconds, refresh spacing 30 seconds. Recheck process ownership, origin, scope and revocation on real Windows. Kubo 0.43.1 has read-only pilot status. 0.36.0 and terminal operations are disabled.
- The native build graph excludes the host-only review library and preservation coordinator. The older companion is a separate development interface. A browser mock cannot turn the native status worker into a pin, retrieval, accounting or publishing service. Preserve the 14-command coordinator and prior fixed 100 MB evidence. They do not establish arbitrary shared-repository operation. The missing trusted adapter and user consent path are engineering work before integrated acceptance, independent of Gate B.
- Efficiency changes target duplicate activation reads, bounded prompts, early stream termination and disposal of stale data. The 47-file site grew by 1,811 bytes over the previous primary. The local status map has 48 routes and a combined 2,000,000-byte limit including the client. No current CPU, RSS, clean startup, shutdown, disk churn, provider quotas, Ethereum costs or network throughput measurement is claimed. Earlier Stage 39A measurements are historical. Exercise slow providers, suspended tabs, shutdown with pending reads, restart, GC and sustained accounting in final integration.

## Windows input plan

The private packet's windows-plan.json records 78 first-party build and control inputs, including 11 C# units, both worker dependency lists and hashes for the 48 embedded routes. The source list overlaps the graph lists. Review the package lock, build script and runtime and tool pins separately. This is a source inventory, with no compiled digest or signing authority.

After separate executable clearance only, use a clean Windows x64 environment matching the recorded PowerShell 7.7.0 host (script minimum 7.2), pinned Roslyn and six Framework references, Windows x64 esbuild 0.28.2, authenticated Node 26.15.0 runtime and license, approved logo, MIT and vendor notices. Compare every input with the independent packet. The planned read-only build command from the project root is `./connect/build.ps1 -RuntimeDirectory ./connect/.build/67307f9192097c41 -VerifyReproducibility` with an independently verified runtime source. Do not use the protected test copy. Compare two clean output sets, exact byte counts, launcher, both workers, Node and four notices. Record tool identities and hashes. Reject unexpected dependencies and all drift.

The private MSIX script pins historical lab inputs. It cannot create a current trusted installer. After approvals, bind the newly qualified payload, SDK 10.0.26100.0 x64 tools and tiles, final identity, family and publisher to a separately reviewed release recipe. Require two reproducible unsigned builds and inspect all twelve staging entries, manifest, capabilities and blocks. Follow [Windows signing and acceptance](../../connect/packaging/WINDOWS.md) and [installation and recovery](LAUNCH_RECORDS.md#install-update-and-recovery-rehearsal). SignPath Foundation is preferred. No submission has been made. Retain the matching runtime copies, embedded leaf and ten locked production component notices including multiformats MIT and supplemental base-x credits. Authenticate the upstream signed list, support, dependency advisories, final rights, timestamp and revocation separately.

## Owner publication after approval

All channels are held. These instructions describe future operator actions only.

1. For master, inspect every outgoing path and blob, the index, ignored files, history, credentials and rights in the approved full checkout. Compare the exact source.sha256 to the approved independent digest and verify the catalog before using the [staging procedure](RELEASE_HISTORY.md#one-time-owner-setup). Existing tracked Git ignore rules, editor settings and two original images are outside the archive. Resolve each explicitly. An allowlisted add does not remove them or sanitize history. Verify line endings and actual staged blobs against the approved tree. From a clean reviewed master, verify origin and the outgoing commit range, then push only the separately approved commit with `git push --no-follow-tags origin "${APPROVED_SOURCE_COMMIT:?}:refs/heads/master"`. Stop on divergence. Correct published source by a new reviewed commit and rotate exposed secrets immediately if an incident is suspected.
2. For gh-pages, require a clean, unrelated publishing worktree, exact approved origin and evidence that the actual host enforces all headers including CSP frame-ancestors and X-Frame-Options on success and error paths. Use `TARGET=production`, `PROFILE=wallet-enabled`, the approved version and digest and the [reviewed Pages steps](RELEASE_HISTORY.md#publish-the-selected-release) through verify-live. No approval pins are active. An unlabelled historical recovery tree cannot be deployed. Prequalify a labelled, older schema 2 recovery version with its own authorization, target recovery and rollback action. If unavailable, withdraw and verify removal. No force pushes.
3. For GitHub Releases on GeoffStengel/pin_hive, create a draft for the approved source commit using tag `connect-v<VERSION>`. Attach only the verified signed `PinHive-Connect-<VERSION>-win-x64.msix`, approved authenticated metadata, hashes, notices and release notes. Check tag, signer, timestamps, family, version, expiry, withdrawal state, file bytes and independent reviewer approval before the owner publishes. Keep test archives, lab artifacts and review packets private.
4. The expected direct path is `https://pinhive.xyz/downloads/connect-v<VERSION>/PinHive-Connect-<VERSION>-win-x64.msix`. The current static Pages inventory excludes installers. Qualify that path and its serving arrangement separately before advertising it. Verify independent acquisitions from GitHub and the website, plus any signed mirror CID, against the same release record. On incident withdraw metadata, remove links and affected downloads, check caches and issue an independently approved higher-version recovery package. Do not downgrade, silently update or assume old grants remain safe.

## Final qualification record

The final selection passed 158 distinct in-process Node checks. The 109-case cross-component group covered host review, CAR limits, replay, admission, monitoring, community, release records and the embedded surface. Another 26 covered requests, wallet, diagnostics and activity, 20 covered release, distribution and Pages, and three isolated checks covered handler rejection, pre-setup budget refusal and durable ledger restart. The last used an ordinary sandboxed Node process because Node's additional permission model denies file sync. No durability guard was removed. A separate observation versus dispatch test stopped before setup at the temporary directory boundary. Its Windows journal helper remains outside the allowed scope. Retain its historical evidence and rerun at native acceptance. The remaining process, listener, packaged UI, native dialog and real-node suites were excluded.

The [launch checklist](LAUNCH_RECORDS.md#release-approval-checklist) remains open. The intercepted Edge run exercised 103 passing cases with two explicit exclusions and zero failures in 154.058 seconds. Exact primary and in-memory fallback coverage included 70 layout checks and 48 walkthrough layouts per profile. No intermittent chart failure recurred. Synthetic publication data and mock pairing do not cover a downloaded publication or actual loopback pairing. No active listener, remote dependency check, native helper, OS installation, live IPFS, real wallet, signing or deployment acceptance is claimed.

---

# PinHive · Connect opening and qualification review

15 December 2026 · Website 0.9.37 and Connect 0.9.37.49 development source

**GO for offline engineering and review of the proposed commitments only.** Native execution, protocol registration, production capabilities and private beta remain NO-GO. Gate B remains deferred and unpassed. Public release remains on HOLD. This internal engineering review provides no independent professional certification.

## Current input reconciliation

### Final interface and Windows proposal

**Reconciled · 15 December 2026 · master `cd642ad29c41638d92684d341bff7265ef107d1d`.** Tree `a94ebebc81caf94d411a28f558d5cfcf75d93da8`. The locally recorded origin/master matched. All 21 changed blobs since `5d85f61` match the retained LF checklist (SHA-256 `d29245970a4874f16c1829dc0e07af480d825379f0ca7c416d5c96e80d6aa320`). The index and commit gave identical results. Both historical folders `114522d8e74855a7` are retained. A new launcher digest must determine the next folder ID. No Windows package or installer was generated.

**Owner decision pending.** Approve only the eight digest substitutions below against the reviewed source and revalidation. An unrelated documentation change is outside these four inputs. Any different input byte, version or route inventory requires new review. No build, signing, installation, native execution, daemon test, publication, production activation or distribution is covered.

| Replacement | Exact destinations at cd642ad | Occurrences |
|---|---|---:|
| 1 | `connect/build.ps1:171` source comparison | 1 |
| 2 | `connect/packaging/operational.json:6` assetDigest | 1 |
| 3 | `connect/build.ps1:156` policy digest after replacement 2 | 1 |
| 4 | `connect/build.ps1:116`, `connect/packaging/private-msix.ps1:85`, `connect/packaging/release-record.mjs:62` (private49Inputs, lowercase both sides) | 3 |
| 5 | `connect/packaging/private-msix.ps1:307,353` normalizer checks before use and under lock | 2 |

All eight locations were compared in memory, with identical line lengths and unchanged surrounding text. The proposed four files passed the installed content guard. Preserve the signed inspection pin at private-msix.ps1:227 and the earlier release-record.mjs:56 entry. Never replace all notice occurrences. Keep the previous binary inventories, historical hashes and Gate A evidence separately identifiable.

| Owner decision | Currently enforced SHA-256 | Proposed SHA-256 |
|---|---|---|
| Folder 1 · 60 inputs in build.ps1 | `6E026A1890B837DF580A912F2C12DEA1A3422DF4BA12F65A4B28E6FDFD411614` | `B9BA1D152EE0CA0C8649085F75F1B4511EE71D405A28493D8ACD8F244A10D468` |
| Folder 2 · 49 routes in operational.json, 1,135,007 bytes | `885021b64af7c52ca524649c017df26b77be9c2ecdd7efeebf53e1631551fa3d` | `c5476ee2ff40970787b5885118cee1fbecf4abb1c55808ef23e971915b73399c` |
| Folder 3 · resulting operational.json in build.ps1 | `43E93CA17912FCEF26FF5294FDAC495F7E2CAE643FED5EB3951C729B66778949` | `4AA4B84FC391DB63012485EE1B9BB47607AAB0A49E4988B21182EDB790D67686` |
| 4 · vendor notice in build.ps1, private-msix.ps1 operational profile and release-record.mjs private49Inputs | `6D24EEB4FEEC1D676BC65BB8EC1ACB7368EE5B8DD9DB516F592B36DF90B72A1D` | `C9348E2B10F2119BBE89876CC08CB0CAB0488A229BBA36A2E761A14D6ED6399D` |
| 5 · normalize.mjs, both private-msix.ps1 checks | `A8D204FC53C0BF2ED6A49F738FF8D6AD9BC05F112593D83FD17A50D56F6A1566` | `7C31A6F5CF0855208B3639DCB43BEF7CC2A23EA20D7BF2DE5A1E3325A91DF177` |

Apply the notice change to the unsigned operational branch only in PowerShell and to the private49 staging inventory only in JavaScript. Preserve signed inspection, legacy and connect41 records and historical Gate A digests. No generic either-hash acceptance. The private .49 inventory cannot qualify a signed release. The installer will require a separately reviewed non-lab identity, higher signed version, matching notice policy, explicit operations payload layout, signer and manifest. Review the final metadata trust root, protected version floor, expiration, signer revocation and independent copies before distribution. Never sign or install the lab package.

| File after those substitutions only | Expected SHA-256 |
|---|---|
| connect/build.ps1 | `758660528F76643CAD2FA6A2190175EF0C08AA595C223B1E7D100509EB22F631` |
| connect/packaging/operational.json | `4AA4B84FC391DB63012485EE1B9BB47607AAB0A49E4988B21182EDB790D67686` |
| connect/packaging/private-msix.ps1 | `82B737A779E32305D0A94EE203C0CE4D02DB52A7BE24551F1315A7FE607D5B5D` |
| connect/packaging/release-record.mjs | `90666C7226545633A6D7ADCC19654641946F58AFE21757F83D18687DC819BED5` |

HEAD and the index reproduced the preceding 60-input, 49-route and wallet-enabled commitments. Two temporary LF reconstructions agreed with the pending five inputs below. Independent PowerShell calculations reproduced the primary website manifest, the source ledger, the 49-route ledger using retained entries plus thirteen updated rows, the policy, notice, normalizer and four proposed file hashes. Fourteen fixed project checks matched. The 60-input aggregate excludes the four changed embedded routes and the packer. Review each independently.

| Confirmed input committed since 5d85f61 | LF SHA-256 |
|---|---|
| `connect/packaging/private-msix.ps1` | `e16a43f05561d9c8957a07cd2aee3e230eef60d07efd8de2b7242a029348b7ce` |
| `css/style.css` | `ed7942be747c494a7a9e81af030e274cea08d66e25f7f467da3a9e1ac0a762b6` |
| `index.html` | `05076b30affa143983781790ebd71fa98fe73e8aeab676c997f5a64eaad73950` |
| `js/script.js` | `c0aa8af030b0f806aac880ed812c54a12ce91642284e25c31fd1f97021241b82` |
| `js/viewer.js` | `5f4cfc4d901d5755fa0a2f95f505be0c2e5a2b809e98c94cb59da56ea9cfe3ec` |

| Changed embedded route | Bytes | SHA-256 |
|---|---:|---|
| `/css/style.css` | 85858 | `0e732d792fa1540b0d45a666b84b63c9f893d0f41edb519eb0677b70ac766dfc` |
| `/` | 115439 | `db677dab92e6791a77fbaacbf0c84685e9cb3433f815534c9e55e198517a688d` |
| `/js/script.js` | 63471 | `514fef21e773794650e843a2464d289e66644473465e29e0215bcb416b038cd5` |
| `/js/viewer.js` | 28809 | `5f4cfc4d901d5755fa0a2f95f505be0c2e5a2b809e98c94cb59da56ea9cfe3ec` |

The 47 wallet-enabled assets grew from 988,319 to 996,057 bytes (+7,738). The 49 embedded assets grew by the same amount. Proposed primary manifest SHA-256 `dba360878dd61ec7b33091b30f7ead6b9f48467269b5a3fb8587b9741f250fe7`. The restricted fallback grew from 685,751 to 688,904 bytes, 44 files. Embedded website serialization is 487,039 compressed bytes and 649,388 Base64 characters before the worker wrapper. No experimental palettes enter either release inventory.

The 60-source digest remains unchanged from the previous proposal. The routes and policy changed. The pending website changes add no SDK, permissions or executable entry points. A read-only check matched seven retained SDK files and three tiles against the packer pins. Three PowerShell scripts parsed without execution. Keep using the reviewed LF tree for candidate preparation. The current working tree still contains mixed endings and would produce different inputs.

During a future private exercise, check the same root in an unpaired tab, a signed read-only session and only later in a separately authorized disposable retrieval trial. The second must show “Retrieval unavailable” with a detected node and no retrieval capability. Confirm the third uses the original signed control, handles rejection, cancellation and revocation, and requires independent verification before display. Neither validation nor successful viewing authorizes preservation.

Use the [private qualification sequence](../../connect/packaging/WINDOWS.md#first-installable-candidate-preparation). Keep the old approval refusal and the older website packet visible until separate reviews. Neither installing a lab MSIX nor a synthetic success can close PH-01 or PH-02.

### Prior interface proposal before adaptive guidance

Historical comparison only. The following request was superseded without changing any pins.

**15 December 2026 · After master `5d85f61d631bc6a13ab5262365b85f284f9bb704`.** Applies only to the next reviewed source checkpoint. Both historical folders `114522d8e74855a7` are retained. The old launcher prefix is rejected for new private staging. An independent new launcher digest must determine the next folder ID. No package or installer was generated.

**Single owner decision requested after checkpoint.** Authorize only the eight substitutions below across four files and revalidation against identical LF inputs. Preserve case conventions, including lowercase SHA-256 in the JavaScript report. A different byte, version or route inventory requires new review. No build, signing, installation, native execution, daemon test, production activation or distribution is covered.

| Owner decision | Currently enforced SHA-256 | Proposed SHA-256 |
|---|---|---|
| Folder 1 · 60 inputs in build.ps1 | `6E026A1890B837DF580A912F2C12DEA1A3422DF4BA12F65A4B28E6FDFD411614` | `B9BA1D152EE0CA0C8649085F75F1B4511EE71D405A28493D8ACD8F244A10D468` |
| Folder 2 · 49 routes in operational.json, 1,127,269 bytes | `885021b64af7c52ca524649c017df26b77be9c2ecdd7efeebf53e1631551fa3d` | `8eec2779950f5d413fe3ed9877f8156bc9220d4cc04f8a1aea559665e71af391` |
| Folder 3 · resulting operational.json in build.ps1 | `43E93CA17912FCEF26FF5294FDAC495F7E2CAE643FED5EB3951C729B66778949` | `8A55FBCAF4082477AB6F3B4011903097423FB514030E4355552D191A5BF97F49` |
| 4 · vendor notice in build.ps1, private-msix.ps1 operational profile and release-record.mjs private49Inputs | `6D24EEB4FEEC1D676BC65BB8EC1ACB7368EE5B8DD9DB516F592B36DF90B72A1D` | `C9348E2B10F2119BBE89876CC08CB0CAB0488A229BBA36A2E761A14D6ED6399D` |
| 5 · normalize.mjs, both private-msix.ps1 checks | `A8D204FC53C0BF2ED6A49F738FF8D6AD9BC05F112593D83FD17A50D56F6A1566` | `7C31A6F5CF0855208B3639DCB43BEF7CC2A23EA20D7BF2DE5A1E3325A91DF177` |

Apply the notice change to the unsigned operational branch only in PowerShell and to the private49 staging inventory only in JavaScript. Preserve signed inspection, legacy and connect41 records and historical Gate A digests. No generic either-hash acceptance. The private .49 inventory cannot qualify a signed release. The installer will require a separately reviewed non-lab identity, higher signed version, matching notice policy, explicit operations payload layout, signer and manifest. Review the final metadata trust root, protected version floor, expiration, signer revocation and independent copies before distribution. Never sign or install the lab package.

| File after those substitutions only | Expected SHA-256 |
|---|---|
| connect/build.ps1 | `7C56CA9881A0E7E806246EC07CFC8B980555CAAFAF228F87F4AD505D6C883CA3` |
| connect/packaging/operational.json | `8A55FBCAF4082477AB6F3B4011903097423FB514030E4355552D191A5BF97F49` |
| connect/packaging/private-msix.ps1 | `82B737A779E32305D0A94EE203C0CE4D02DB52A7BE24551F1315A7FE607D5B5D` |
| connect/packaging/release-record.mjs | `90666C7226545633A6D7ADCC19654641946F58AFE21757F83D18687DC819BED5` |

HEAD and the index reproduced the preceding 60-input, 49-route and wallet-enabled commitments. Two temporary LF reconstructions agreed with the pending five inputs below. A separate PowerShell calculation reproduced the source ledger, the 49-route ledger using retained entries plus thirteen updated rows, the policy, notice, normalizer and four proposed file hashes. Fourteen fixed project checks matched. The 60-input aggregate excludes the four changed embedded routes and the packer. Review each independently.

| Pending input relative to 5d85f61 | LF SHA-256 |
|---|---|
| `connect/packaging/private-msix.ps1` | `e16a43f05561d9c8957a07cd2aee3e230eef60d07efd8de2b7242a029348b7ce` |
| `css/style.css` | `c656251e114f6a1f650ec8742b0d056616707dd17623ddb5f177a7f3a41956a1` |
| `index.html` | `58dbf6d9bba6a72bcd33b00e3acc4aacb3db6f48ce2ab529c6143f5f83806fe8` |
| `js/script.js` | `c4059c4bfbe95ba962b7bf51cda1e501dd82d7d91bd21b08bf95988b62efaa60` |
| `js/viewer.js` | `ba779762ed7bc8d1fb94325859258e97a931776d20ad7c410d3581bd7094b540` |

| Changed embedded route | Bytes | SHA-256 |
|---|---:|---|
| `/css/style.css` | 84419 | `13d03b3c95004f2310d9b8466731edb219b4c3e91e0cfab59565573a2aab00b3` |
| `/` | 115174 | `ef203cbb90fd8181e978b9ef0ae4fa07d9337bad7e262c907e7eb7092e138fd8` |
| `/js/script.js` | 61760 | `de33b5143d1616cc7904223279d3a8ba367dc1260ac1183767e0289634209053` |
| `/js/viewer.js` | 24486 | `ba779762ed7bc8d1fb94325859258e97a931776d20ad7c410d3581bd7094b540` |

The 47 wallet-enabled assets grew from 986,174 to 988,319 bytes. Proposed primary manifest SHA-256 `918264f91229e7a3cba3bb1e277d3386788f59586d06bc738e691b13c768f6b7`. The restricted fallback grew from 685,295 to 685,751 bytes, 44 files. Embedded website serialization is 484,119 compressed bytes and 645,492 Base64 characters before the worker wrapper. No experimental palettes enter either release inventory.

Use the [private qualification sequence](../../connect/packaging/WINDOWS.md#first-installable-candidate-preparation). Keep the old approval refusal and the older website packet visible until separate reviews. Neither installing a lab MSIX nor a synthetic success can close PH-01 or PH-02.

### Historical proposal for 5d85f61

**15 December 2026 · First installable candidate preparation.** Supersedes the unified viewer proposal. Current master HEAD and index remain at `01d1b0ad74b7afe530adf589a2418b2821124553`. The following values are conditional on the owner's pending source checkpoint. No new binary or installer exists. Historical .49 candidates `114522d8e74855a7` predate the viewer, onboarding and worker changes. Keep both unchanged.

**Single owner decision requested after checkpoint.** Authorize only the eight substitutions below across four files and revalidation against identical LF inputs. Preserve case conventions, including lowercase SHA-256 in the JavaScript report. A different byte, version or route inventory requires new review. No build, signing, installation, native execution, daemon test, production activation or distribution is covered.

| Owner decision | Currently enforced SHA-256 | Proposed SHA-256 |
|---|---|---|
| Folder 1 · 60 inputs in build.ps1 | `6E026A1890B837DF580A912F2C12DEA1A3422DF4BA12F65A4B28E6FDFD411614` | `B9BA1D152EE0CA0C8649085F75F1B4511EE71D405A28493D8ACD8F244A10D468` |
| Folder 2 · 49 routes in operational.json, 1,125,124 bytes | `885021b64af7c52ca524649c017df26b77be9c2ecdd7efeebf53e1631551fa3d` | `25a16e6a3e57486ea4cba27855a8456cbeac6e57dd2b9f4991d95b6a51ba7ff2` |
| Folder 3 · resulting operational.json in build.ps1 | `43E93CA17912FCEF26FF5294FDAC495F7E2CAE643FED5EB3951C729B66778949` | `5EEBA1BB67F96D8DD13FC887C727E3D162140920DE2B62C484BF1E7304480845` |
| 4 · vendor notice in build.ps1, private-msix.ps1 operational profile and release-record.mjs private49Inputs | `6D24EEB4FEEC1D676BC65BB8EC1ACB7368EE5B8DD9DB516F592B36DF90B72A1D` | `C9348E2B10F2119BBE89876CC08CB0CAB0488A229BBA36A2E761A14D6ED6399D` |
| 5 · normalize.mjs, both private-msix.ps1 checks | `A8D204FC53C0BF2ED6A49F738FF8D6AD9BC05F112593D83FD17A50D56F6A1566` | `7C31A6F5CF0855208B3639DCB43BEF7CC2A23EA20D7BF2DE5A1E3325A91DF177` |

Apply the notice change to the unsigned operational branch only in PowerShell and to the private49 staging inventory only in JavaScript. Preserve signed inspection, legacy and connect41 records and historical Gate A digests. No generic either-hash acceptance. The private .49 inventory cannot qualify a signed release. The installer will require a separately reviewed non-lab identity, higher signed version, matching notice policy, explicit operations payload layout, signer and manifest. Review the final metadata trust root, protected version floor, expiration, signer revocation and independent copies before distribution. Never sign or install the lab package.

| File after those substitutions only | Expected SHA-256 |
|---|---|
| connect/build.ps1 | `3659334CDD4338B8423CB860376FE886974EBE9E3BA5C5FB345C78D3498F38B5` |
| connect/packaging/operational.json | `5EEBA1BB67F96D8DD13FC887C727E3D162140920DE2B62C484BF1E7304480845` |
| connect/packaging/private-msix.ps1 | `A43ACB327536D2810621B75E100FF77F48970FB5A0EED31E2191CD0BEBDC7181` |
| connect/packaging/release-record.mjs | `90666C7226545633A6D7ADCC19654641946F58AFE21757F83D18687DC819BED5` |

Two independent temporary LF reconstructions with 16 pending inputs agreed. PowerShell separately checked the ordinal 60-file source list, the 49-route ledger reconstructed from the prior approved inventory and thirteen changed routes, the vendor and normalizer bytes, the resulting policy and all proposed script digests. Fourteen individual project pins matched before the proposal. Nine of 60 source inputs differ from the retained builds. The unified viewer is present. Preview assets stay out. Wallet-enabled public manifest (47 files, 986,174 bytes) `bd9f597a2f2e1e3adc6fbaab239f146cba16ed93b08d9c46eb7e75e7a1a4769d`. Embedded serialization measured 483,163 compressed bytes and 644,220 Base64 characters before the worker wrapper.

| Embedded change since the unified viewer | Bytes | SHA-256 |
|---|---:|---|
| `/css/style.css` | 84202 | `22d37169600e83feb5361b7ea5ae9de67bace01de4a7cd7eec7b4633333a7e9f` |
| `/` | 115174 | `14fa2b35cc245ce6746d595ef401ff2e6b399fa2ce9741fce15c8c705c3a4efa` |
| `/js/script.js` | 61600 | `a814d083abc4b8d20e0216adcc5fb27e61e269008cd5a80dc79ed23143199b77` |
| `/js/workspaces.js` | 16495 | `8a517c041f0190a3c9e3b2242a39d6b2a9bec670801e55da5fd4b70530a5d798` |
| `/js/viewer.js` | 22718 | `ad9855baa1d5cd84d0e39e72e4ed96a0d30db78145498856f804f4a96e20129a` |

**Qualification order.** The [offline Edge retest](DEVELOPMENT_HISTORY.md) includes the 44 px Getting started link correction. Require the owner checkpoint, exact pin review and repeat source validation before private builds. Use the [updated preparation notes](../../connect/packaging/WINDOWS.md#first-installable-candidate-preparation) and [witnessed sequence](#witnessed-sequence). The existing packaged stock path refuses all content operations. First exercise startup, confinement, storage and read-only enrollment in isolation. Only a subsequent separately authorized content build and disposable Kubo exercise can demonstrate a real pin.

### Previous unified viewer proposal

**15 December 2026 · Unified Content Viewer.** This proposal supersedes the layout-only values below. Neither retained folder nor an enforced pin changed. Source approval, build permission, startup, disposable Kubo operations and installation remain separate decisions.

| Owner decision | Currently enforced SHA-256 | Proposed SHA-256 |
|---|---|---|
| Folder 1 · 60 inputs in build.ps1 | `6E026A1890B837DF580A912F2C12DEA1A3422DF4BA12F65A4B28E6FDFD411614` | `E2C0617B5026940C49BBC6A5EEEE25BC453E8E3BA8F3629AC00FFCD8D3F16BA5` |
| Folder 2 · 49 routes in operational.json, 1,122,545 bytes | `885021b64af7c52ca524649c017df26b77be9c2ecdd7efeebf53e1631551fa3d` | `145e7535348e80d25c52b9596c37a8a40528db4d4e4d73c2e917df1cc29a8366` |
| Folder 3 · resulting operational.json in build.ps1 | `43E93CA17912FCEF26FF5294FDAC495F7E2CAE643FED5EB3951C729B66778949` | `4E5DE4BB412117C243FD02AFA12B9730578C7C0B9E45ECCB06459B4BB4FB09D8` |
| Folder 4 · vendor notice in build.ps1 | `6D24EEB4FEEC1D676BC65BB8EC1ACB7368EE5B8DD9DB516F592B36DF90B72A1D` | `C9348E2B10F2119BBE89876CC08CB0CAB0488A229BBA36A2E761A14D6ED6399D` |
| Separate inspection prerequisite · normalize.mjs, both private-msix.ps1 checks at 299 and 343 | `A8D204FC53C0BF2ED6A49F738FF8D6AD9BC05F112593D83FD17A50D56F6A1566` | `7C31A6F5CF0855208B3639DCB43BEF7CC2A23EA20D7BF2DE5A1E3325A91DF177` |

Two source-only reconstructions from `01d1b0ad74b7afe530adf589a2418b2821124553` with twelve pending LF application files produced identical results. The unchanged Git index matched HEAD. The historical asset list and input ledger were checked separately. Fourteen fixed raw checks matched. The changes since the layout proposal affect four embedded routes outside the 60-input list. The table uses raw LF bytes before any public or embedded transformations.

A separate PowerShell calculation reproduced the 60-input digest using ordinal paths and SHA-256, then reproduced the 49-route digest from the retained manifest plus the 13 changed routes and checked the resulting policy. Its first comparison incorrectly treated the PNG logo as text. Preserving the original binary bytes and normalizing only text to LF resolved that discrepancy. No source or approval was changed to obtain the match.

| Application file | Raw SHA-256 | Embedded bytes | Embedded SHA-256 |
|---|---|---:|---|
| `css/style.css` | `870ef6ed4722955a0251e8378a669bb601519574b4e9537e4b46024550ff6bce` | 84160 | `3d3e770c96fbb05a89fe96e4fd33433b166a6b6a76e51a234006a57ccb49b4e8` |
| `js/script.js` | `5d70e7bfc89eb53f271216ae17e3a6b1e1bdd6bf0dae567f7652d62130a98cb4` | 61087 | `e87e429b6e992e589d46b42f607c3a1cdc9b2503dae45a93ace3ac0da859a80a` |
| `js/ui.js` | `da802d22448e179f85a066daee15e0d2512f97d1c50672b44188b511fb3be9c7` | 5544 | `da802d22448e179f85a066daee15e0d2512f97d1c50672b44188b511fb3be9c7` |
| `js/viewer.js` | `b4b7ae99c385017e6c25c2a1a315b2971e36b1b18a56e77e77702358e566d8f7` | 21653 | `b4b7ae99c385017e6c25c2a1a315b2971e36b1b18a56e77e77702358e566d8f7` |

| Cross-check | SHA-256 |
|---|---|
| Proposed LF connect/build.ps1 after three substitutions | `C795ED1D933A844CC52D22872EADB346F5F6138E4CF3E33CBD373F9CB2F2A02D` |
| Proposed LF connect/packaging/private-msix.ps1 after both normalizer substitutions only, carried forward | `76BA2F72BF47D34D130CF305CC68487F105B2860C63B4742F9A6477872E6C74B` |
| Wallet-enabled public manifest computed in memory, 47 files, 983,595 site bytes | `091a39cdc439387583f856e132b1b267c91fc04dc6580b0edecdafcbb79c05bb` |
| Public index.html, 97,202 bytes | `e59ff3e52777d5e733fc818f77ff1f53c3c107f4d77471e0c616a9f41c912484` |

The embedded payload grew by 13,892 bytes. In-memory serialization using the package format yielded 482,106 gzip bytes and 642,808 Base64 characters before wrapper and worker code. The 2,000,000-byte raw route cap holds. Check the actual complete bundles against their separate 1 MiB website and 2 MiB operational ceilings during the authorized build. The embedded website includes the verified file saver and explicit CID handoff. Preview palettes, synthetic notices and preview download interception stay out.

The original source and asset approvals each rejected the current bytes. Recompute on the owner's exact committed LF blobs before any substitutions. Keep previous acceptance evidence, downstream signed notice decisions and the catalog extension separate. The [witnessed sequence](#witnessed-sequence) still applies. For the first isolated content exercise after new approvals, record the selected folder root and a nested file CID separately. Match the native review to the intended root, require a new preservation prompt after retrieval and independently verify the recursive pin and full readback. A local file save, displayed CID or successful retrieval is insufficient evidence.

### Previous Content Viewer layout

**15 December 2026 · Content Viewer layout.** The following proposal supersedes the compact Pin proposal. No approval changed. No new Windows output. Keep both historical .49 folders and their evidence separate.

| Owner decision | Currently enforced SHA-256 | Proposed SHA-256 |
|---|---|---|
| Folder 1 · 60 inputs in build.ps1 | `6E026A1890B837DF580A912F2C12DEA1A3422DF4BA12F65A4B28E6FDFD411614` | `E2C0617B5026940C49BBC6A5EEEE25BC453E8E3BA8F3629AC00FFCD8D3F16BA5` |
| Folder 2 · 49 routes in operational.json, 1,108,653 bytes | `885021b64af7c52ca524649c017df26b77be9c2ecdd7efeebf53e1631551fa3d` | `b7d9a545eba56a8317dc7d8d4bf7f166887e15bb0c635e16e578dac87a68a9b0` |
| Folder 3 · resulting operational.json in build.ps1 | `43E93CA17912FCEF26FF5294FDAC495F7E2CAE643FED5EB3951C729B66778949` | `E92589322F5A51C5C5CA29014F65FF4F9215E60938CAFA9FD6C9F058BC65E832` |
| Folder 4 · vendor notice in build.ps1 | `6D24EEB4FEEC1D676BC65BB8EC1ACB7368EE5B8DD9DB516F592B36DF90B72A1D` | `C9348E2B10F2119BBE89876CC08CB0CAB0488A229BBA36A2E761A14D6ED6399D` |
| Separate inspection prerequisite · normalize.mjs, both private-msix.ps1 checks at 299 and 343 | `A8D204FC53C0BF2ED6A49F738FF8D6AD9BC05F112593D83FD17A50D56F6A1566` | `7C31A6F5CF0855208B3639DCB43BEF7CC2A23EA20D7BF2DE5A1E3325A91DF177` |

Two independent temporary source reconstructions from `01d1b0ad74b7afe530adf589a2418b2821124553` plus the same ten pending LF application inputs agreed on all proposed values. HEAD and the index matched before applying the overlays in temporary directories. Fourteen additional fixed checks passed. Use the exact committed LF blobs for the subsequent review. Mixed worktree bytes are unsuitable. Only the following three pending inputs and three embedded routes changed from the prior compact revision. The 60-input hash excludes these directly served website files. The 49-route hash covers the embedded forms. The new embedded total increased by 282 bytes.

| Raw application input | SHA-256 |
|---|---|
| `css/style.css` | `c87745b0eebd0d6be10a83cb6b886c69e2f64b979c656913ff8722b24c11e473` |
| `index.html` | `2a831d86952877fe3a4106461cc2bc5bdbe38452e596fa90da3fc8d2034a5135` |
| `js/script.js` | `c1232f6ef892d78a74a24fdd8f7068b897ca0e87d2449e62a60e79a0e2d24490` |

| Embedded route | Bytes | SHA-256 |
|---|---:|---|
| `/css/style.css` | 80197 | `a9248a2df2cdd30233f88fa529dfb45327402a421525908c736ccf7b61e79ed6` |
| `/` | 114627 | `ed7556794c3a9ea220f976f1d6f5ff96aedb6c8968926f369957249059a05314` |
| `/js/script.js` | 60676 | `cb524a0006ffffd286a1e44f58c80a0f3170573ae8b2fb64b83eda581d0e68c6` |

| Cross-check | SHA-256 |
|---|---|
| Proposed LF connect/build.ps1 after three substitutions | `61AFB5770ECC69C81458B0369376B85BF038A1FD5929E85AF7503608D38343AE` |
| Proposed LF connect/packaging/private-msix.ps1 after both normalizer substitutions only | `76BA2F72BF47D34D130CF305CC68487F105B2860C63B4742F9A6477872E6C74B` |
| Wallet-enabled public manifest calculated in memory, 47 files | `0c5e22f76079ea3a49d6e3440ada67e718a6c391900857f74b0ac7d5dc5953e1` |
| Public index.html, 97,202 bytes | `e98d3f23df23425005544e1defecfc8873d1cf384ffc1bbfaa8ad75617f52316` |

Embedded text routes excluded the preview status, selector and removed introduction. The embedded page retained the Connect controls, tagline, CID input and disclosure. The historical source and embedded checks each rejected the current inputs. The folder, normalizer, signed vendor notice and optional 189-path catalog decisions below remain separate. Apply no replacement to historical Gate A evidence. After the owner's checkpoint, compare the exact committed blobs, obtain review of the four values and both normalizer checks, and rerun the combined release-record test. Require separate approval for building, isolated execution and any actual Desktop or Kubo exercise in the [witnessed sequence](#witnessed-sequence). The restricted candidate cannot perform the first real pin.

### Previous compact Pin proposal

**15 December 2026 · Compact Pin revision.** Superseded by the Content Viewer layout above. Preserve every installed approval and both historical .49 application folders. No installer, application or distribution was generated. The older wallet proposal below is retained for comparison.

Two separate temporary source trees reconstructed from LF Git blobs at `01d1b0ad74b7afe530adf589a2418b2821124553` and the ten pending application inputs agreed byte-for-byte on the reported inventories. The original index and commit matched. All ten replacements were LF. Use the owner's committed blobs for the subsequent recheck. A checkout with mixed endings produced different source and embedded digests and is ineligible. None of the theme code, tests or documentation is a Windows build input.

| Owner decision | Currently enforced SHA-256 | Proposed SHA-256 |
|---|---|---|
| Folder 1 · 60 inputs in build.ps1 | `6E026A1890B837DF580A912F2C12DEA1A3422DF4BA12F65A4B28E6FDFD411614` | `E2C0617B5026940C49BBC6A5EEEE25BC453E8E3BA8F3629AC00FFCD8D3F16BA5` |
| Folder 2 · 49 routes in operational.json, 1,108,371 bytes | `885021b64af7c52ca524649c017df26b77be9c2ecdd7efeebf53e1631551fa3d` | `e93dfea4ee6edb4a1201ecffae2be3f39377d14a2350efeb9700776ff60df788` |
| Folder 3 · resulting operational.json in build.ps1 | `43E93CA17912FCEF26FF5294FDAC495F7E2CAE643FED5EB3951C729B66778949` | `606731CBD7A423A913C5E0266690DACCA2441D87D4E03BA29363E9BDE59372CB` |
| Folder 4 · vendor notice in build.ps1 | `6D24EEB4FEEC1D676BC65BB8EC1ACB7368EE5B8DD9DB516F592B36DF90B72A1D` | `C9348E2B10F2119BBE89876CC08CB0CAB0488A229BBA36A2E761A14D6ED6399D` |
| Separate inspection prerequisite · normalize.mjs, both private-msix.ps1 checks at 299 and 343 | `A8D204FC53C0BF2ED6A49F738FF8D6AD9BC05F112593D83FD17A50D56F6A1566` | `7C31A6F5CF0855208B3639DCB43BEF7CC2A23EA20D7BF2DE5A1E3325A91DF177` |

Cross-checks for these substitutions only, with no edits applied to the approved inputs

| Derived evidence | SHA-256 |
|---|---|
| LF connect/build.ps1, three substitutions | `F9337B4ABF48AA086970069E6157F321EF799175C6B5AC68A45FCCD4DA8CC2DE` |
| LF connect/packaging/private-msix.ps1, two normalizer substitutions only | `76BA2F72BF47D34D130CF305CC68487F105B2860C63B4742F9A6477872E6C74B` |
| Wallet-enabled manifest calculated in memory, 47 files | `4f6072197de734089cb8854ebaafa0d71905bda6b45b429527c326d6e3bd6541` |
| Public index.html, 97,207 bytes | `f5a65777e79cca2adeefab39f475044fba4fe55f5d01d8ed8ae7127fa6590188` |
| Replacement raw css/style.css | `bd1e7b3a7bbe3b5526e1ccddbe5833a22f39a97adfb791152f419105ec7e53ee` |
| Replacement embedded /css/style.css, 79,698 bytes | `7faebc73bc939dddd9eb10b31bcab1a2223ea8512143a56c0cd9b956d4bc124b` |

Only the CSS row changes in each detailed table below relative to the preceding wallet proposal. The other nine pending inputs and eleven other changed routes remain as recorded there. The embedded increase is 247 bytes. Fourteen fixed project checks matched. The historical source and embedded approvals each independently refused current bytes. The new offline test in `connect/tests/archive.mjs` checks both build identity flags, the Desktop restrictions, the digest condition and both CAR paths even when `windowsPlan` refuses the source. The actual .49 content routes must continue to reject requests.

**Packaging boundary.** Keep the `tools/release-evidence.mjs:115` digest unchanged. It authenticates the eight-file historical Gate A inventory. For a later new package the operational staging check at `private-msix.ps1:82`, signed inspection at line 219 and `release-record.mjs:56` still require the historical vendor notice. The latter is shared between layouts. Bind the LF notice to a separately reviewed, unambiguous new candidate and signed release identity before packaging. Preserve old validations and refuse cross-mixing. The normalizer-only proposal is sufficient in scope for the combined source check, insufficient for making or signing an installer. No generic dual-hash acceptance. The nine-file trial must precede installer authorization.

**Optional private review catalog decision.** The pinned 187 paths omit the two pending guard files. Their LF hashes are `3e204b0a430ba90c28492c35740a25d678753081453826c3fa27c9e3ec791f6b` (tools/publication-hooks.mjs) and `fe6ac03c640d69c28c1105bf84ebcc7ea0a2d58ab66eec242d734c196214bebe` (tests/publication-hooks.test.mjs). Both passed category checks. Adding only those paths in ordinal order with LF and a terminal newline gives 189 paths and `22875c9ce1eca7b1dc1f2ffd80a105e4bfefdda47503d0b0aab5375f0975d8f7` instead of `b27bca095fb2f70d3033e07dcefcce98101c5cfff231f4081ea1ad1ead7eb12b`. Changing only that pin and count would give LF tools/release-evidence.mjs `93d5a1da043e4a83fd2bfd25f7180f27ec0aa023be57c15d93db421ad0ee4b93`. No change applied. This decision affects private source review coverage only.

**Target readiness.** No isolated Windows target has been confirmed. Use the [witnessed sequence](#witnessed-sequence) below. Confirm offline IPv4 and IPv6 isolation independently, with no shared drives, clipboard, USB forwarding, personal browser state, credentials or host repositories. Compare approved loopback owners with baseline and stop on any unrecognized listener, outbound request or antivirus event. Match Desktop 0.50.1 and bundled Kubo 0.43.1 against the pinned image, process epoch and visible Peer ID before native approval. Reject a prompt aged 90 seconds or a changed owner. Prove revocation and cleanup before any separate content trial. Keep direct public pairing, registration, public downloads and production authority closed.

### Previous wallet and installation guidance proposal

15 December · Historical proposal superseded by the compact revision above. The owner authorized the reviewed public guest adapter and matching local hook refresh only. No Windows pins changed. Historical build 114522d8e74855a7 predates these sources. Keep both copies and all earlier evidence.

Two independent reconstructions used LF Git blobs at `01d1b0ad74b7afe530adf589a2418b2821124553` plus the ten raw source files below. The commit and unchanged index agreed on the original inputs. The final two overlays agreed on digests and changed rows. The public release calculation used each tree's own reviewed release module. Preview fixtures and experimental themes remain outside the candidate.

| Boundary | Proposed SHA-256 |
|---|---|
| 60 source inputs | `E2C0617B5026940C49BBC6A5EEEE25BC453E8E3BA8F3629AC00FFCD8D3F16BA5` |
| 49 embedded routes, 1,108,124 bytes | `1d5a872609d3f0273f0f93a3eb61b239d53dfd9fc7edf34a3aad633c64e68585` |
| LF policy changing only assetDigest | `19259CA307225E5B81C8D99FB591380C4A8F698DC38770FE625A78F782BE2405` |
| LF vendor license copied as a notice | `C9348E2B10F2119BBE89876CC08CB0CAB0488A229BBA36A2E761A14D6ED6399D` |
| LF build.ps1 changing only source, policy and notice checks | `7A4C1187A942968AA5D31122C88442F5153C06813F650B1C72FC020D083D7D11` |
| MSIX normalizer, unchanged proposal | `7C31A6F5CF0855208B3639DCB43BEF7CC2A23EA20D7BF2DE5A1E3325A91DF177` |
| MSIX script changing only both normalizer checks | `76BA2F72BF47D34D130CF305CC68487F105B2860C63B4742F9A6477872E6C74B` |
| Wallet-enabled website manifest, 47 files | `afa4b317a40c089405d74d8c159b77bc72398f7b02a2c1c73d609ff96fdac1dd` |
| Public index.html, 97,207 bytes | `7ce1ff1b25a6dc225f3693a60195afbdccdd1b91c10ba765ba0ad6390e4451b9` |

| Changed input relative to master | Raw SHA-256 |
|---|---|
| `connect/native/LocalWindow.cs` | `9998c455338c0d68b672e52a7937743344211ec91050d478f7f7b2959c5faf67` |
| `connect/native/ReadAccess.cs` | `be80dad4dc877f77a0e80afc4c98e4ea6865a3bfe52fcef01f9e88b9e573f3f2` |
| `connect/native/Setup.cs` | `ead0bf413b54fcf7be098037f8cb7074acbef1e91b5deef5f5502ee1c9710ce3` |
| `css/style.css` | `b964f90b1e70d329c41af841d5a71759498155f438dc32a056239729d8179e58` |
| `index.html` | `1bdfa5b3f949ea11534ee1babf24f68ed6dd28a007706ee759f25d97f10dce7b` |
| `js/local-pinning.js` | `59169d8a995d16e677c35cacac00c995d97c36f9536f09d3913b141f534c6d50` |
| `js/public-pinning.js` | `049a9698427535574365d05687212ba7dd690ea9c14129905174c8fc63d28691` |
| `js/script.js` | `a1b5b334a380a4eeb7449fe365798e4ed3e5858e8edb6f3561063e01f944916b` |
| `js/workspaces.js` | `77a55d040714bdb4c9030605d081f0b5e2774044ccc97f98c5acd4007bd668ab` |
| `tools/release.mjs` | `89677c80530fec10608685cd9964b6c03b0783fa6fe26ea749009ed5ceb726d6` |

| Changed embedded route relative to historical .49 | Bytes | SHA-256 |
|---|---:|---|
| `/css/style.css` | 79451 | `09b7a0aff7dd627388defa8b81350913a643cac4f5963ab1700a9f7e3a1c372f` |
| `/` | 114632 | `c436df7a195a5b9fc299dc1fa5f956a7433bb7e73773cf86fe7c323894f92acd` |
| `/js/content-viewer.js` | 10447 | `279751c0ec2cabcb8bdf77d88b32a0ad2a37efd36b67215e4c8802afcab7b9b0` |
| `/js/local-pinning.js` | 75325 | `59169d8a995d16e677c35cacac00c995d97c36f9536f09d3913b141f534c6d50` |
| `/js/node-activity.js` | 16956 | `ae065deb08d7bd2f1937b78050b38b5dc119bd4e5510ba34f471f5c4233a9f2b` |
| `/js/script.js` | 60888 | `480e0ccb482592b7dedf29e8f5cbcb099e70e7f31e9af3610a71f05158fc286f` |
| `/js/vendor/LICENSES.txt` | 11228 | `c9348e2b10f2119bbe89876cc08cb0cab0488a229bba36a2e761a14d6ed6399d` |
| `/js/workspaces.js` | 16083 | `77a55d040714bdb4c9030605d081f0b5e2774044ccc97f98c5acd4007bd668ab` |
| `/js/viewer.js` | 12621 | `3f63f9de02f8b9415552c00536f542ee7b583064d5f237071d25f5be395d4063` |
| `/js/viewer-archive.js` | 7236 | `c2260a9d1a767c99962509ed36127ee97ffa189ecbff56db243d9033a418b075` |
| `/js/connect-actions.js` | 10538 | `56df86dcee8325ea532d39388485b8cd07a7ee6979341d8360642f8a57e8412b` |
| `/connect-status.js` | 37524 | `7691c9f15eaf1538dce0810f62b283adbab02bf23c7a484132f8df3d8587c89b` |

**Guard refresh.** The reviewed guest adapter and release hashes are in the input table. Only the current adapter literal changed in the release module. The installed pre-commit digest is `395879EC3A6FE55376F55875B2AF4882A398ECE61BC5E1116A27EDAF03AD820B` and pre-push is `A1466DC0254F6D01E1D16E6DA207E180BB027D9353E0D887B633AAB909E315FD`. Both guard entry points and all three installed modules matched. Master accepted the empty index, Pages refused without approval and both rejected a synthetic invalid destination. Production selection remains closed.

**Approval order.** Compare the owner's committed blobs with this proposal. Review four folder values and both occurrences of the normalizer digest in the MSIX inspection script. Recompute and require the combined release-record test to pass before separately authorizing two private folder builds. The old script and policy still enforce historical values. Never edit an earlier signed record or accept both sets of hashes. Fourteen individual project checks matched the current build file before any substitution. The two line-ending discrepancies and version-specific downstream notice checks are documented below. No installation, introduction of a protocol handler or content activation follows from changing pins.

**Download boundary.** Settings → Downloads is the sole Connect download control. It is disabled and has no URL. Verify the signed package identity, publisher, version, hash, update sequence, cancellation, withdrawal, installation, upgrade and removal independently before wiring an approved destination. Leave the official Desktop installation link separate. Confirm the supported Desktop and bundled Kubo versions against the signed package at that time. Do not suggest that any current public Desktop release qualifies automatically.

The working-copy scan flagged a pre-existing dynamic authorization header in the local adapter. The source was checked against its exact runtime-only expression without printing any values. Using the browser Headers API resolved the ambiguity while retaining the guard and the same authenticated requests. Eight related offline browser tests passed, including same-tab recovery, volunteer confirmation, unpaired isolation and signed operational dispatch. The public profile uses a different adapter and its manifest is unchanged by this correction.

### Earlier four-theme reconciliation


15 December · **Review only.** This section supersedes the proposal in section 3. The earlier comparison and both historical builds remain evidence. Neither compilation nor an approval-pin change is authorized. This is an internal review.

### Byte attribution

The local master HEAD and the independently reviewed revision both name `01d1b0ad74b7afe530adf589a2418b2821124553`. Windows uses `core.autocrlf=true` here. The tracked blobs are LF. A clean Git status can coexist with different working bytes. Independent materializations using the commit tree and the unchanged index agreed. Each was assembled in a new local directory from Git blob bytes with no checkout filters. The three prior source changes and eight prior embedded asset changes were correct for the working directory. Three more files contained CRLF among LF lines. Removing only the carriage returns of those CRLF sequences produced exact blob equality.

| Boundary | Additional path | Extra CR bytes | SHA-256 of reviewed Git blob content |
|---|---|---:|---|
| 60 inputs | `connect/website/bridge.mjs` | 1 | `8a58c9162ebca2c45809a66310a20656fcb14c192aa17dd51293969b9647c461` |
| 49 assets | `js/content-viewer.js` | 1 | `279751c0ec2cabcb8bdf77d88b32a0ad2a37efd36b67215e4c8802afcab7b9b0` |
| 49 assets | `js/vendor/LICENSES.txt` | 11 | `c9348e2b10f2119bbe89876cc08cb0cab0488a229bba36a2e761a14d6ed6399d` |

The embedded payload went from 1,108,116 to 1,108,104 bytes for the same revision. The bridge affects the source list only. The public packer normalizes CRLF for the current version, so its 47-file manifest matched independently. No ordering, hash case or serialization change was needed.

| Comparison | 60 sources | 49 assets |
|---|---|---|
| Approved historical | `6E026A1890B837DF580A912F2C12DEA1A3422DF4BA12F65A4B28E6FDFD411614` | `885021b64af7c52ca524649c017df26b77be9c2ecdd7efeebf53e1631551fa3d` |
| Prior local | `F8AA4DBC89A758297F4E606135A445649FBE50B34BE42843B94748F1AE9501F2` | `f90d9d7423328cf0d77265ea86719e7dee1e0c6185b84a510d9bcf575464eb45` |
| Reviewed commit and index | `2B739206C0811D033C077AE70EDA2E55BDEC7D3B699CFDC1DC1D270FDED4A60F` | `06c7799e53e9d421fd70ca4d472a7872d7507a1e7cf130ae98729715555edc09` |
| Current mixed working tree, unsuitable for approval | `C4222D206D2984A8D43A2015581E33D43D6FBF94C7B1344F5510FAAF82E7CCDD` | `c579abd0c32b9492157b634b908f79a323740622bcfef7902b921c37c6bce8ba` |
| **Proposed clean candidate** | `14C7A290B5676539FD5635496E3BD98BE722C50D21505D83AF1B3F8017D0F746` | `f2a624f2aaaed9891328dcfa2f012d665e50a8014879d538c9cb143101f014e0` |

### Approval scope

Two additional clean reconstructions started with the reviewed Git blobs and overlaid exactly the three changed LF native files and LF `index.html`. Both agreed. These are proposed source bytes pending the owner's commit. The seven differences from the original private build input list are

| Source input | SHA-256 |
|---|---|
| `connect/native/LocalWindow.cs` | `9998C455338C0D68B672E52A7937743344211EC91050D478F7F7B2959C5FAF67` |
| `connect/native/ReadAccess.cs` | `BE80DAD4DC877F77A0E80AFC4C98E4EA6865A3BFE52FCEF01F9E88B9E573F3F2` |
| `connect/native/Setup.cs` | `EAD0BF413B54FCF7BE098037F8CB7074ACBEF1E91B5DEEF5F5502EE1C9710CE3` |
| `connect/website/bridge.mjs` | `8A58C9162EBCA2C45809A66310A20656FCB14C192AA17DD51293969B9647C461` |
| `connect/website/development.mjs` | `1541F70212146CD9979B006E0ABD0F447A9D13F3DC9BF97D55A9994D479F7D76` |
| `connect/website/status.js.txt` | `6CD8F5DE83666070E0B303E33889DB4301B6CFD9548ADC9C2D1D35494D3B3ED5` |
| `tools/release.mjs` | `B3BB816D3189D0164AE6AB2BEA7B76574ADC1F18D41EC607821F2050F971806B` |

Of the ten changed embedded routes, seven non-root rows retain the exact hashes in section 3. Add the two JS tree paths above with a leading slash. Replace the root entry with 115,198 bytes, SHA-256 `3995173e94b04b7d849192ad08cb0b6e1f627b87230c9bfe29d318a4da702753`. The total is 1,107,994 bytes. Public `index.html` is 95,256 bytes, SHA-256 `da9d766c9c4d5ebd8d2a4cbd4b3a6df697c831e15976999e2fde232c6da9e28f`. The wallet-enabled website manifest moves from `5935ea36cb3218c01130c498911f2ad310ab80c89ef135717db935c17231da8f` to `65ea86646219a1e4a6de959517b2411a7993ee60f6fe6c447ce66c300cc187da`. This authorizes no site publication.

If only `assetDigest` is replaced in the existing LF `connect/packaging/operational.json`, the proposed policy SHA-256 is `4882B855F1BC711F0D06271922FDDB29053E86460D0C09C7D333CFB444D30E0F`. Keep the current operational, production, import, cache and export gates closed. The policy file is outside the 60-input digest. The exact .49 assembly contract is assumed. A version change, packaging policy change or different source byte requires fresh review. Use a distinct build identifier and new output directories.

### Additional raw file checks before approval

Two fresh clean source reconstructions after the four-theme changes reproduced the proposed source, asset, policy and public manifest values. The preview remains outside these graphs. Fourteen individual raw file checks matched the existing script, including the **current** policy, eight direct worker and host inputs, the runtime verification script, compatibility matrix, logo, license and attribution. This comparison covers project inputs only.

**PH-06 · Medium · release blocked safely.** The earlier three-value proposal alone would fail. The application folder separately checks the vendor license before compilation. Its 11 extra CR bytes in the working copy account for the entire difference. Review the LF notice with the three existing proposals. For this revision only, the proposed changes are

1. Change only the embedded asset field in the LF policy to the proposed 49-asset value above.
2. In `connect/build.ps1` change the source and policy hashes to the proposed values and the vendor notice from `6D24EEB4FEEC1D676BC65BB8EC1ACB7368EE5B8DD9DB516F592B36DF90B72A1D` to `C9348E2B10F2119BBE89876CC08CB0CAB0488A229BBA36A2E761A14D6ED6399D`. Ship those exact LF notice bytes. With exactly these three substitutions, the script digest would move from `0514495C2047FE79DB14942A46BB3C74123F3B640EDAE93F219965C4D995D5BB` to `70833C9E7A6F5D1D5F0F89B5DE655CEC78AD7E9CBA4E37A29E6D6282C7B3BC81`. Both in-memory calculations agreed. No proposed change has been applied.
3. Obtain separate approval before creating two fresh private folders. Verify all nine outputs in each, including the notice, with an independent inventory. Preserve historical `114522d8e74855a7` and all evidence.

**Later installer gate.** The LF blob for `connect/packaging/normalize.mjs` is `7C31A6F5CF0855208B3639DCB43BEF7CC2A23EA20D7BF2DE5A1E3325A91DF177`. One extra CR produced the existing `A8D204FC53C0BF2ED6A49F738FF8D6AD9BC05F112593D83FD17A50D56F6A1566` pin. The MSIX script itself also differs by one CR. For a future package separately review both normalizer checks and version-specific vendor notice expectations in `connect/packaging/private-msix.ps1`, `connect/packaging/release-record.mjs` and `tools/release-evidence.mjs`. Preserve the old rehearsal and historical evidence paths. Never accept either digest interchangeably or normalize during verification.

**Combined regression gate.** The release-record suite passed 17 of 18 checks. Synthetic signatures, channel comparisons, expiry, rollback, withdrawals and installation state passed. The package pin test at `connect/tests/release-record.mjs:125` stopped on the current source hash. This test also checks the MSIX normalizer later, even for folder preparation. The normalizer is absent from folder compilation. To complete the combined test on clean blobs, review the two normalizer checks separately alongside the four folder values. Replacing only those two hash literals would move the LF MSIX script from `7635949A1B3160FD678EF802D524CD9B496D4DCACDAA9C52B61D79F93E9CB0F3` to `76BA2F72BF47D34D130CF305CC68487F105B2860C63B4742F9A6477872E6C74B`. Commit and index calculations agreed. This calculation does not qualify a package or change the historical notice and inventory rules. Leave the failing test intact until approvals and a clean rerun.

### Reproduction rule

1. After owner review, select the exact approved revision. Export regular blobs for the reviewed input list from its tree using `git ls-tree -rz` and `git cat-file --batch` to two empty private directories. Do not copy the working tree, hidden configuration, Git metadata, test helpers, retained outputs or personal data. Use only authenticated dependencies. A future targeted attributes change could set `text eol=lf` on the exact approved text input paths, including the raw website sources and policy, leaving binary paths untouched. It would not repair pre-existing mixed files by itself. Prefer direct blob materialization now. No attributes, Git settings or line endings were rewritten as a normalization step.
2. Match the exact 60 unique paths in the PowerShell compiler graphs and operational policy. Sort case-sensitive ordinal paths, join path, one space and uppercase SHA-256 of raw bytes per row. Hash UTF-8 rows joined by LF without a trailing LF. Reject any per-file disagreement before bundling.
3. Evaluate `localEntries()` from each clean reviewed source snapshot. Preserve Map order. Serialize an array of objects with keys `route`, `mime`, `bytes`, `sha256` in that order, lowercase file hashes and compact JSON without a trailing newline. Hash the UTF-8 bytes. The public schema 2 manifest instead uses the primary release inventory, production headers, two-space indentation and one trailing LF.
4. Recheck the actual post-commit bytes against all proposed values. Re-run source, policy, embedded and downstream packaging controls after explicit pin approval. The historical checks still reject current inputs. The existing pinned 187-path private review catalog omits the new publication guard and test. Review those files directly and approve a separate catalog revision before calling a new review archive complete.

### Publication and preview evidence

The existing master and linked Pages worktrees share a hooks directory. After confirming no active hooks or hooks-path override, the owner authorized activation. Both real Git entry points now use the shared installed copies. Master accepted its empty index. Pages refused without approval, and both refused an invalid push target. Eight fixture tests passed. A further installed-wrapper exercise accepted clean objects and refused synthetic staged and reverted outgoing secrets. The first manual fixture supplied Windows path separators and failed closed. Repeating with Git's forward-slash paths succeeded. No commit or push was made. The local guard module reviewed here has SHA-256 `3E204B0A430BA90C28492C35740A25D678753081453826C3FA27C9E3EC791F6B`. It installs with `tools/pages.mjs` at `E1A96C94C76965F140B6D8911EA1A1799ADA5CA6F00568B18EEAD1EEA328CE36` and the release module in the source table. The three copies total 64,611 bytes plus two small shell hooks. No Git configuration, owner hooks or remote settings changed. Check the installation again after any guard update.

An optional 189-path catalog adding only `tests/publication-hooks.test.mjs` and `tools/publication-hooks.mjs` in ordinal order with a final LF would have SHA-256 `22875c9ce1eca7b1dc1f2ffd80a105e4bfefdda47503d0b0aab5375f0975d8f7`. This is a proposal for separate review. The existing catalog pin and path count remain in force. One existing credential-shaped URL is a negative test in `tests/diagnostics.test.mjs`. No secret value is needed in a review report.

In a temporary installed Edge window at 125% scaling the original fixed preview used 1,280 CSS px. With the same window maximized, the native viewport measured 1,528 × 732. All four themes were centered with the background spanning the content width. Restoring measured 1,028 × 706. Further resizes measured 1,050 × 644, 768 × 600 and 608 × 540. Measured frame center deviation stayed within 0.41 CSS px of the layout center. A vertical scrollbar uses part of the short viewport. No centering offsets were added. Deterministic tests still start at 1,280 × 720. The public introduction now comes directly from HTML in every palette. Explore remains the guest feed entry.

All four themes passed at 320, 360, 375, 390, 414, 430, 768, 1024, 1280, 1440 and 1920 CSS px. The lowest sampled token contrast ratios were 6.89, 6.37, 6.22 and 5.69 to 1 respectively in selector order. These are samples, not certification. Keyboard, tooltip, selection, short viewport, motion preference, draft, reload and signed-session checks used synthetic Edge profiles. Screenshots remain outside the release inventory.

### Windows qualification delta

- **PH-01 High, open.** The owner now hashes the copied multipart payload and rechecks the grant, connection owner, early response and cancellation after writing headers. Socket timing and Kubo behavior still require a witnessed test. The prior native code checked the socket before the headers and held a guard, so this is additional protection against a timing gap, with no demonstrated unauthorized transfer. Preserve the one-shot journal and uncertain-result hold.
- **PH-02 High, open.** Initial discovery checks the Desktop process name and one IPv4 loopback listener. That is a hint. During verification the owner checks the bundled Kubo path and image hash, process lifetime, exact connected server socket, version and independently supplied public Peer ID. Stock reads use no reusable bearer. The local prompt now rejects stale decisions after 90 seconds, including clock rollback, and a refused stock grant no longer claims a change of access. A new identity check follows approval. The eight-hour grant remains a maximum. Test cancel, elapsed time, process replacement, ACLs, storage continuity, worker exit and credential isolation on Windows. No runtime claim follows from a source-order test.
- **PH-06 Medium, blocked.** Review the additional raw file checks above. **PH-10 Informational, locally addressed.** [Local guards](RELEASE_HISTORY.md#local-publication-guards) active for both working directories. They do not protect other clones or prevent bypass by a user controlling the machine. PH-09 remains a prototype. Other findings in section 4 retain their disposition.
- **Stock enrollment.** The reviewed Windows x64 pair is Desktop 0.50.1 with bundled Kubo 0.43.1. Desktop presence is distinct from cryptographic qualification of the Desktop installer. Keep one exact pair per reviewed package using the compatibility matrix. New versions need authenticated publisher evidence, exact location and image digest, RPC shape tests, clean Desktop and Web UI coexistence, daemon behavior evidence and renewed pins. Never accept unknown binaries by version string. A secured non-stock daemon without enrolled access must remain unavailable. No user-managed key is needed for the supported stock path. Keep the independent Peer ID check and first-use history decision. A public website launch is still unavailable. Use Connect first and compare the address and approval code in its new tab.
- **Disposable trial.** Follow section 6. Before Connect writes, independently exercise local-only export against a generated root with a descendant present only on an isolated second peer. Reject any fetch on cache miss. Repeat with complete local bytes. Test explicitly approved retrieval, interrupted reads, revoked consent, malformed data, insufficient headroom and concurrent requests. Test complete verified import under GC, lost acknowledgments, abrupt stop, restart and duplicate requests. Success requires a recursive pin listing and a second complete independent cache read. Any ambiguity stays held without automatic retry or credit. PinHive reserves the response allowance before dispatch and settles CAR bytes. Record wire traffic, disk changes and unrelated node activity separately. Do not infer a global hard cap.
- **Installer.** Use the existing private folder and then the separate per-user MSIX route. Recheck fresh runtime trust and advisories first. Two independent identical nine-file folder builds and protected non-elevated folder testing precede packaging. Require a trusted publisher, immutable package identity, signature, exact inventory, upgrade continuity, downgrade refusal and digest-verified manual updates. Confirm crash cleanup and recovery before uninstall. Remove only owned registrations and application files. Preserve external IPFS state and retained recovery evidence. Test clean installation and removal without a service, a separate Node installation or security changes. Keep the download control unavailable until signed installation, update, removal, host headers and publication are approved. Installation and real protocol registration are separate decisions.

### Path to a first installed pin

The current private acceptance flags deliberately prevent this milestone. `OperationalAccess.ContentQualified` and the export and import checks in `ReadAccess.cs` require independent local export and import qualification. A successful folder startup cannot supply those flags. Use the disposable trial above to establish the daemon evidence independently before requesting a separately scoped private content build. Keep production closed. Validate the trusted per-user package and authenticated update and rollback policy before using an installed copy for one generated root. Start in Connect, confirm the independently identified node and browser approval, verify MOOP eligibility, approve retrieval and later preservation separately. Require complete CAR verification, local pin listing, independent complete reread, one settled receipt, no duplicate credit and a clean restart. Do not use the owner's repository. A public web launch, public downloads and any protocol registration remain separate reviews.

## 1. What changed

Sections 1–6 retain earlier checkpoint evidence. The current reconciliation and qualification delta above supersede earlier activation, theme count and approval status.

The [previous review](#pinhive-integrated-engineering-review--15-december-2026) lists the 18 files examined. Traced the five client files from the shared CID resolver through operation responses and display, five test and fixture files through signed dispatch and release checks, four safeguards through profile packaging and the four documents through their current claims. The working tree contains earlier changes. The retained build inventories provide a more precise baseline for the proposed application inputs than a comparison with the last Git commit.

This stage changed exactly these 15 paths, including the local directory index.

| Paths | Purpose |
|---|---|
| `tools/preview-access.mjs`, `tools/preview.sh` | Isolated opening preview and strict in-memory receiver model |
| `index.html`, `js/node-activity.js` | First visit, installation, returning user guidance, node terminology and rounding at 100% |
| `connect/website/development.mjs`, `connect/website/status.js.txt` | Explain retrieval and pin consent separately and choose the accessible singular label from the numeric count |
| `tests/browser.test.mjs`, `tests/public-candidate.test.mjs`, `tests/distribution.test.mjs`, `connect/tests/archive.mjs` | Browser, control frame, capacity, profile and exclusion regressions |
| `docs/RELEASE.md`, `docs/CHANGELOG.md`, `docs/DIRECTORY_TREE.md`, `docs/DEVELOPMENT_HANDOFF.md`, `docs/CONNECT_OPENING_REVIEW.md` | Procedure, change history, local index, handoff and this review |

## 2. Opening prototype and first visit

Run `bash tools/preview.sh opening` from the project root in Git Bash. Use the Connect button in Storage → Personal. Close the preview tab to finish. This is a guest preview with no wallet, listener, OS call or installation detection. The reserved offline preview origin renders current wallet-enabled public assets with tighter networking restrictions. The opening panel exists only in the preview harness. Neither public profile contains it.

The proposed input is exactly one literal string, `pinhive-connect:open`. It describes a request to show the normal welcome window. It contains no parameters, credentials, paths or operational commands. The preview checks top-level context, exact URL, visibility and a trusted click. It throttles repeated clicks for 1.5 seconds. It never reports success from blur, focus, elapsed time or handler invocation. A refusal or missing application leaves a manual route through Start. The model treats missing trust evidence as a refusal, a stopped trusted app as welcome, an idle window as reveal, and pending review or paired state as unchanged. The model's package and handler checks are simulated inputs. A website cannot attest handler ownership.

**No handler is installed or enabled.** Launcher.Main rejects nonempty argument arrays. Instance.Acquire and Listen implement local single-instance signaling without a command payload. They do not authenticate an invoking website. The signed handoff remains app-first. A returning user should retain their authorized local tab. A fresh user checks Desktop and the public Peer ID, starts Connect to PinHive in the trusted app, compares the new tab's address and code, chooses what to share and approves. MOOP eligibility is separate. A public click never grants access.

### Decision before implementation

- Prefer testing a signed package identity and a narrowly matched, domain-associated HTTPS opening link first. It requires a verified domain association and compatible browser behavior. Test missing installation, ordinary browser navigation, wrong association, redirects, launch when stopped, pending approval and multiple windows. The association does not prove every browser will dispatch the link. See [Microsoft Apps for Websites](https://learn.microsoft.com/en-us/windows/apps/develop/launch/web-to-app-linking).
- A custom scheme is a fallback proposal only. Any site or app can invoke it. A competing handler can intercept the gesture, present a fake window or cause nuisance launches. A constant URI reduces data leakage but cannot stop this. Do not ship it unless signed package ownership, selection and update/removal behavior can be verified. Never rely on a browser to detect a hijack before dispatch. No registry command templates or shell expansion. Require the original, single, exact input before any decoding, normalization or forwarding. If the activation API cannot preserve that contract, reject the design. See [Microsoft activation guidance](https://learn.microsoft.com/en-us/windows/apps/develop/launch/handle-uri-activation).
- Before showing anything on invocation, prove the handler maps to the expected signed package on the test target. Prove the cold path cannot initialize an unsolicited review, change operational state or cover a confirmation. Protect a pending or paired session from focus changes, restart and grant replacement. An existing app still needs native user action to initiate local pairing. Retain the manual path if these guarantees cannot be met. Keep exact numeric Host and Origin, page proofs, CSP and local-network policy unchanged.

### Browser observations

Guest entry now explains why pinning helps and makes wallet-free browsing explicit. Availability explains each app, the absence of an installer, how to compare codes and when to reuse a tab. The dashboard distinguishes overall IPFS measurements from a plan and free space. The personal action explains the second decision to preserve a copy. The public site remains incapable of authenticated pairing. The opening preview has its own guest label and does not prompt for MOOP.

The initial signed fixture displayed 100% for both 1,000,001 of 1,000,000 repository bytes and 999,999 of 1,000,000 incoming bytes. The corrected display shows >100% and <100%. Exact values drive accounting. A focus outline initially touched adjacent copy. Reusing the setup action spacing cleared both sides. Checks covered 320, 375, 390, 430, 768, 1024 and 1440 px, keyboard and pointer actions. The two public walkthrough profiles also exercised 720 px and reduced motion. No new animation, permissions, inline code in delivered HTML or delay before confirmations.

GSAP is absent. No library is needed for this change. The evaluated optional single-file core was `gsap@3.13.0/dist/gsap.min.js`, **72,435 bytes** uncompressed per [jsDelivr file metadata](https://data.jsdelivr.com/v1/package/npm/gsap@3.13.0), under the [GSAP Standard License](https://gsap.com/community/standard-license/). This figure covers the minified standalone file only. Npm did not return an archive size in its HEAD response. No package or library was downloaded or proposed for installation. Keep existing CSS and reduced-motion support. A future dependency would require license, exact delivery size and owner approval.

## 3. Exact proposal for owner review

**Unapproved.** No pin, approved manifest, build script, operational policy, existing packet or application folder was changed. Neither preserved nine-file build 114522d8e74855a7 contains the corrected website. This proposal excludes an actual protocol handler. A native code or version change requires a fresh comparison.

| SHA-256 commitment | Retained | Proposed for this exact snapshot |
|---|---|---|
| 60 raw source inputs | `6E026A1890B837DF580A912F2C12DEA1A3422DF4BA12F65A4B28E6FDFD411614` | `F8AA4DBC89A758297F4E606135A445649FBE50B34BE42843B94748F1AE9501F2` |
| 49 embedded assets | `885021b64af7c52ca524649c017df26b77be9c2ecdd7efeebf53e1631551fa3d` | `f90d9d7423328cf0d77265ea86719e7dee1e0c6185b84a510d9bcf575464eb45` |
| operational.json raw bytes | `43E93CA17912FCEF26FF5294FDAC495F7E2CAE643FED5EB3951C729B66778949` | `711D1E4FEAD3C7D98B07E2CDC4C217A51959E12FA8EEEC044B4F5CF6B69B255D` if only the asset digest is replaced |
| Wallet-enabled website manifest | `9ae18e8e4b11259a3d619de1ed6bd8207f858933d7cfc7e9bb475a5a625e073b` | `5935ea36cb3218c01130c498911f2ad310ab80c89ef135717db935c17231da8f` modeled in memory for 0.9.37, no release generated |

The retained inputs.sha256 matched its recorded SHA-256 `398DF1573B604BB5421C56BB8810DF79BED6F390A1C3C659108C8A213756ED83`. The 60 sorted paths and recorded hashes reproduced the original commitment. Re-serializing the retained assets.json reproduced the approved asset hash. The same calculations on the current inputs differ. The existing verifier rejected the old asset pin against current bytes. A separate in-memory comparison checked the proposed manifest calculation only. No runtime or build received a new approval.

#### Three changed raw source inputs out of 60

- `connect/website/development.mjs` · `1541F70212146CD9979B006E0ABD0F447A9D13F3DC9BF97D55A9994D479F7D76`
- `connect/website/status.js.txt` · `6CD8F5DE83666070E0B303E33889DB4301B6CFD9548ADC9C2D1D35494D3B3ED5`
- `tools/release.mjs` · `B3BB816D3189D0164AE6AB2BEA7B76574ADC1F18D41EC607821F2050F971806B`

The development injector binds the shared root resolver and instructions, the status client includes the earlier handoff, stale-state and pin count corrections, and the release tool contains the prior profile and private-path safeguards. The 15 native inputs are unchanged. The 60-path graph is not the entire site.

#### Eight changed local routes out of 49

| Route | Bytes | Current SHA-256 |
|---|---:|---|
| `/css/style.css` | 78924 | `3efa374c41ee6561550e3ef54c8884f7863ffdfe6f062b0b350cb72e8f718cdb` |
| `/` | 115308 | `079912d70b344a343c52ab5bcf04aad30c38f9bcc72caa2771069d912a725ea0` |
| `/js/node-activity.js` | 16956 | `ae065deb08d7bd2f1937b78050b38b5dc119bd4e5510ba34f471f5c4233a9f2b` |
| `/js/script.js` | 60719 | `d97b1b67f7e2994c732d7ce65e2f4ce3cc26c14fe97a5e4d3191028d7ea835b2` |
| `/js/viewer.js` | 12621 | `3f63f9de02f8b9415552c00536f542ee7b583064d5f237071d25f5be395d4063` |
| `/js/viewer-archive.js` | 7236 | `c2260a9d1a767c99962509ed36127ee97ffa189ecbff56db243d9033a418b075` |
| `/js/connect-actions.js` | 10538 | `56df86dcee8325ea532d39388485b8cd07a7ee6979341d8360642f8a57e8412b` |
| `/connect-status.js` | 37524 | `7691c9f15eaf1538dce0810f62b283adbab02bf23c7a484132f8df3d8587c89b` |

The primary site comparison changed `index.html`, `js/local-pinning.js`, `js/node-activity.js`, `js/script.js`, `js/viewer.js`, `js/viewer-archive.js`. Local and public variants differ by design. Never substitute one commitment for the other.

**Approval order.** Independently review all three source changes and eight local route changes, including previous CID and onboarding work. Reproduce the raw ordinal path, space, uppercase hash and LF-separated rows without a terminal LF. Compare the ordered compact UTF-8 asset manifest of route, MIME, byte count and lowercase hash against a second clean snapshot. Preserve raw line endings. Only after owner approval may the asset field and the corresponding policy and source pins in build.ps1 be changed together. Recheck the complete policy and all checks after the current failure. Do not replace a historical public packet. A separately versioned website needs a new manifest and independent hosting approval. Review packet labels, website size assertions and version-specific tests again then. Source approval alone authorizes no compilation, execution or publication.

## 4. Security findings and residual risk

No Critical issue was demonstrated. Two High qualification risks remain open. These are conditional risks in disabled or unexercised paths. The prior identifiers remain stable. This is a targeted follow-up across product boundaries, not a second complete historical scan.

| ID | Severity | Evidence, status and remaining control |
|---|---|---|
| PH-01 | High | **Open.** Reviewed reviewedDesktop in windows-host.mjs, repositoryAdmission, TransferCar and the 0.43.1 compatibility matrix. Cache/export/import and operational qualification remain false. Unknown or extra control fields, changed process, owner refusal, abort, invalid amounts, incomplete or altered CAR and missing receipt failed closed in fixtures. Actual cache misses, GC races and post-import daemon behavior remain to be proved. |
| PH-02 | High | **Open.** Reviewed Launcher, Instance, Bundles, storage binding, operational owner and worker. A standard user owns the session. No command payload crosses instance signaling. Worker allowlists and outbound restrictions provide application defense. They cannot establish OS confinement, credential isolation, file ownership, process identity, volume integrity, rollback resistance or shutdown behavior on Windows. Verify on an isolated target. |
| PH-03 | Medium | **Corrected, retested.** Nested link cannot silently select the root for pinning or verification. Signed Edge required explicit selection and another click. |
| PH-04 | Medium | **Corrected, retested.** Replacing input or revoking access cleared the result. Stale viewer reads, declined pins, duplicate submissions and lost receipts produced no new success. Always reconcile a dispatched write before retry. |
| PH-05 | Medium | **Corrected for known names.** Git ignored all three synthetic repository locations. Release path guards and both in-memory profile scans passed. Arbitrary directory names, forced additions and historical commits require separate care. |
| PH-06 | Medium | **Open, correctly blocked.** Only the proposed hashes above describe current source. Windows plan stopped on its original commitment. All later checks in that test remain unqualified. |
| PH-07 | Low | **Corrected for prospective reviews.** Development label and version assertions passed with the in-memory catalog. Old packet bytes remain historical. Full packet generation was excluded. |
| PH-08 | Low | **Corrected and extended.** Grouped controls, usage scope, pin records and keyboard checks passed. Localized singular labels now use the numeric count. The new signed one-byte boundary regression failed before the change and passed afterward. Full internationalization and assistive-technology qualification remain open. |
| PH-09 | Informational | **Prototype only.** Fixed request, fail-closed malformed input and no navigation/storage/authority in Edge. The scheme remains vulnerable to handler selection risk if deployed without verifiable ownership. Do not activate. |
| PH-10 | Informational | **Open operational precaution.** No configured hooks path or previously active local commit hooks. Ignore rules and release checks do not prevent a forced Git addition. Keep owner-controlled inspection of staged paths, secret patterns and target profile. No hooks or Git settings changed. |

**Integrated review.** The two public profiles exclude the prototype and were checked for private paths and credential patterns. Role checks use independent wallet proof and owner consent. Signed request counters, session revocation, targeted cancellation, exact loopback identity and no bearer handoff remain in place. The static viewer stays inert under CSP, rejects wrong roots, malformed graphs and unsupported media, and does not auto-pin. Synthetic community and publication checks exercised signer identity, expiry, replay, allowance, prior journal and readback. Guest safety and voluntary paths remain independent of MOOP. Browser security tests cannot certify actual OS handlers, privileged sockets, real RPC agreement, Desktop networking or live hosting. No new provider call or credentials were used.

The release review exercised the pinned 187-entry source catalog, private-path checks, installed package and license evidence, patched ws guard, mock deployment profiles and rollback. The 130-path Connect source allowlist passed. Dependencies stayed unchanged. No external scanner or repeat historical binary inspection was used. No new advisory or revocation clearance is implied. Preserve Barys, Pantera and Boxter evidence and quarantines. No false-positive classification. Standard protection preflight and postflight passed. Service status cannot establish console history.

## 5. Regression and measured resources

| Selected final group | Cases | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| Edge developer selection including opening contract | 45 | 45 | 0 | 0 |
| Public profile Edge previews | 8 | 8 | 0 | 0 |
| Core archival, accounting, authorization, community, viewer and release tests | 210 | 208 | 1 | 1 |
| Founding Hive, source inventory, dependency, release and mock hosting selection | 39 | 39 | 0 | 0 |
| Explicit pinning and companion guards | 4 | 4 | 0 | 0 |
| **Distinct total** | **306** | **304** | **1** | **1** |

No cancellations. Two opening cases passed again after moving the page-idle wait before measuring requests. Counted once. The disabled opt-in HTTPS browser trial skipped. The one failure was `connect/tests/release-record.mjs:125` at windowsPlan with Unreviewed Connect source inputs. Separate retained asset rejection confirmed. The other 17 release-record cases in that group were independent. No tests were changed to accept new approval pins.

The selected browser run included opening, operator profiles, signed grants, dashboard, embedded operations, storage, activity, viewer, health and navigation. The two excluded live-publication and mock-Kubo listener cases were never selected. Five named server, release generation or retained packet cases were excluded from the release/Founding group. No other test totals are implied. An exploratory run surfaced requests during screenshot navigation. An isolated history-change test identified Edge re-requesting the local logo twice. Only that exact intercepted GET during history changes is allowed. The opening gesture still requires zero requests. The test checks trusted keyboard activation, ignored scripted clicks, duplicate suppression, wrong query context, receiver failure, unchanged storage and no grant. Invalid model inputs include extra arguments, whitespace, Unicode lookalikes, separators, encoding, fragments, queries, paths and unknown ownership.

**Measurements.** Edge 158.0.4370.61 under interception. One guest opening capture reached DOMContentLoaded end in 169.7 ms with 872,650 decoded resource bytes. The synthetic signed dashboard recorded 273.4 ms and 1,010,826 bytes. These are individual samples from different pages, not production or comparative benchmarks. Local assets total 1,108,116 bytes. The public primary totals 966,317 bytes across 47 files, 455 bytes above the previous measured preview. The 4,096-block CAR fixture admitted 864,524 bytes in 43 ms with 708,817 encoded bytes. Process CPU was 109 ms user and 16 ms system. RSS moved from 203,956,224 to 206,491,648 bytes in the shared Node test process. No native peak, network throughput or hard disk limit was measured.

Five captures remain outside the repo in the session's private visualization folder. Opening, compare, guest entry, mobile node readings and desktop node readings use controlled data. The browser screenshots show no real wallet, node or production session.

## 6. Incremental Windows plan for separate approvals

Prefer a pre-existing, disposable Windows 11 x64 test machine or a separately approved isolated target already in place. There is no confirmed target in this session. Do not run on the primary development account, reopen the account-switch trial, change networking or provision a VM. A disposable IPFS path alone does not isolate the user's credentials or publishing identities. If no target meets the conditions, stop at offline source work.

### Costs and authority before any request

- **Offline source review and proposed trial on a pre-equipped target** require zero software download bytes and zero external IPFS or Ethereum traffic. Existing Edge, retained build tools, Task Manager, Windows PowerShell, Get-FileHash, Get-Acl, Get-NetTCPConnection and antivirus are sufficient for the proposed observations. Required OS image, security updates, certificate refresh and any missing installation media are outside this zero-download plan. Re-estimate and obtain approval if any are missing.
- **Disk**. Each retained application is 102,348,062 bytes, nine files. The prior two trees used 231,304,638 logical bytes together. Budget at least 300 MB additional workspace for two fresh folders and temporary build outputs above existing source and dependency storage. The exact size of a new build is unknown. Reserve another 250 MB for disposable Kubo work. Keep 1 GiB plus 24 MiB (1,098,907,648 bytes) free on each required data volume throughout maximum admission. On a pre-equipped target allow roughly 2 GiB of free working space beyond existing OS and tools, more for Desktop installation and logs. No fixed bound on peak physical allocation is claimed.
- **Desktop**. The retained trust record lists the local Desktop 0.50.1 installer at 169,875,736 bytes. This is historical media size only. Do not expose the owner's profile or reuse its repository. A target needing installation requires separate approval, provenance review and disk estimation. An existing copy of the installation on the owner machine does not qualify the test target.
- **Privileges**. Routine launch and use must be non-elevated. A custodian may need separate authority to provision a protected, read/execute-only application folder on the independent target. Data belongs in the test identity's protected writable store. No administrator token for Connect, permanent service, antivirus modification, trust-store change or installer is part of the first trial. No additional license or infrastructure purchase is proposed.

### Witnessed sequence

1. **Source decision first.** Review the proposal independently. If accepted, authorize only updating the exact source and asset commitments and rerunning all previously blocked checks. Preserve the original snapshots. Choose a distinct private candidate identifier. If bytes or version change, renew the proposal. Require current tool, runtime, Desktop and antivirus evidence and an explicit owner decision on outstanding historical incidents before any relevant build or launch.
2. **Build later under separate approval.** Use two independent clean reviewed trees, fresh output paths and the existing private application-folder procedure. No installer or activation. Compare nine expected files, sizes, bytes, hashes, notices, embedded assets, exact versions, private flags and disabled capabilities. Targeted antivirus scans before and after copying. Stop on disagreement or an alert. Preserve both original folders.
3. **Authorize one startup separately.** Confirm standard-user identity, protected application path, no real profiles, browser secrets, shares, production repositories or wallets. Confirm independently isolated external connectivity on that target and capture the initial process and socket baseline. With Desktop stopped, launch once from the verified folder. Observe welcome, no unsolicited grant, expected worker parent, paths, identity, private user store and numeric loopback-only listener behavior. Compare 49768 and 49770 by lifecycle. No public or wildcard listeners. Close normally and verify child exit, socket cleanup and no automatic relaunch. Stop on a mismatch, unexpected activity or antivirus event.
4. **Authorize a disposable read-only session separately.** Only after startup passes, use stock Desktop 0.50.1 and Kubo 0.43.1 in an empty isolated profile with new disposable identities. Verify Desktop owns the expected local API and Web UI still works. Check PID, process epoch, Peer ID and strict mismatch refusal. Exercise absent Desktop, first use, rejected and approved sharing, measured zero, unavailable inventory, revocation, restart and change of identity. Confirm no unrelated persisted credentials and no ambient operational scope. No production network, provider or wallet interaction.
5. **Storage and recovery.** Exercise first-use witnesses and protected Windows credential access. Test read-only, changed or redirected storage, unavailable capacity, corrupt records and partial history on disposable copies only. Require fail-closed behavior. Interrupt the worker only under a separate fault-injection approval. Confirm scope removal, no orphaned listener and no repeated side effects. Test encrypted restoration against the matching node and explicit reconciliation. Fully deleted or coherently rolled-back evidence remains a limitation.
6. **Future content qualification requires separate reviewed inputs and authorization.** The restricted package must refuse content. Never flip a flag to force a test. For an approved later disposable exercise use at most two isolated daemons, 1 MB generated data and 250 MB additional storage. No public peers. Start with cache hits and missing descendants with an instrumented local fixture peer, observing both ends for unrequested traffic. Require separate retrieval and preservation consent. Check cancellation, closed sockets, reservations, rejected and malformed CARs, exact import bytes, concurrent GC, recursive pin status and independent complete local readback. Exercise dropped acknowledgments, lost receipts, restart and one-time reconciliation without duplicate credit. The 32 MiB and 1 MiB settings are private allowances. Meter actual loopback traffic and disk change separately. No hard bound on daemon overhead, unrelated IPFS traffic or physical allocation is implied.
7. **Handler and installation are separate future decisions.** After identity and packaging review, qualify missing, incorrect and conflicting handlers, signed registration, user-initiated cold/warm launch, repeated clicks, unrelated sites, pending review, retained session, malformed input, update and uninstall on the isolated target. Verify no stale association and no takeover of another program's ownership. For a folder-only trial there should be no registration or uninstall entry. Compare final processes, sockets, protected files and antivirus state with baseline. Retain evidence, remove only explicitly approved disposable data and leave owner data and all quarantines untouched.

**Next practical decision.** Approve or reject the recorded source and embedded-asset changes for a separate pin-update and revalidation step. No approval for a real handler, build, installer, native test, production content, signing or deployment is implied. The safest usable connection path remains app-first until the handler design passes ownership and cold-start qualification.
