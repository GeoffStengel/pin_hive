# PinHive · Connect opening and qualification review

15 December 2026 · Website 0.9.37 and Connect 0.9.37.49 development source

**GO for offline engineering and review of the proposed commitments only.** Native execution, protocol registration, production capabilities and private beta remain NO-GO. Gate B remains deferred and unpassed. Public release remains on HOLD. This internal engineering review provides no independent professional certification.

## 1. What changed

The [previous review](INTEGRATED_REVIEW_2026-12-15.md) lists the 18 files examined. Traced the five client files from the shared CID resolver through operation responses and display, five test and fixture files through signed dispatch and release checks, four safeguards through profile packaging and the four documents through their current claims. The working tree contains earlier changes. The retained build inventories provide a more precise baseline for the proposed application inputs than a comparison with the last Git commit.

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
