# Launch and distribution records

> Historical evidence only. Commands, approvals, versions and results are scoped to the recorded time. Use [current procedures](../RELEASE.md#local-maintenance) and [security policy](../SECURITY.md) for new work.

- [LAUNCH](#pinhive-0937-launch-review)
- [PUBLIC_WEBSITE_CANDIDATE](#public-website-candidate-0937)
- [RELEASE_ARCHIVE](#release-archive-inventory)

---

# PinHive 0.9.37 launch review

December 14, 2026 · Internal candidate · **Hold public release**

## Release notes

PinHive helps people discover community preservation requests and decide what to store on their own IPFS node. An accepted request, a published request and verified preservation are different states. Availability can change. The site cannot promise retention.

The wallet-enabled site is the intended product. Guest access requires no wallet. The restricted-wallet-free build exists solely for recovery. Open Pin to validate an address or prepare a draft. Explore shows public requests, verified publications and the limits of available evidence. My Hive groups browser-local records and provides a way to clear unsuccessful searches. Storage → Personal contains the five-step walkthrough, a summary, Windows release information, contribution planning and safety controls. No installation is needed to browse. No Connect installer is offered.

The primary profile includes MOOP Access, ownership verification, protected views and offline content inspection. Hold at least 1 MOOP to unlock this feature. MOOP Verified lasts for the current verification session. PinHive does not spend tokens, ask for token approvals, stake them or charge a subscription. Obtaining MOOP and operating a node can cost money. Each eligible wallet can have up to 100,000,000 bytes of active accepted community requests, counted cumulatively. Contributor capacity is a separate voluntary preference. Cancelling or expiring a request frees only the applicable allowance. A signature or wallet balance never grants local node access.

## Onboarding and support

1. Start in Explore. Use the source and observation dates to decide whether a result is current. If discovery fails, keep the last verified evidence and retry after the cooldown. Do not treat an unavailable measurement as zero.
2. Paste a CID into Pin and use Enter for address validation. Validation alone does not fetch bytes. In the development profile, Inspect offline content takes a matching block or complete CARv1 archive. Choose a folder or preview its index, then use View source, Up one level or Root folder. Cancel inspection or press Escape to stop. Scripts and network resources are disabled. A verified hash says nothing about the safety of opening the original file elsewhere.
3. For voluntary contributions, review capacity and safety limits in Storage. Physical disk use and ISP billing can differ from estimates. Manual pinning uses independently installed IPFS Desktop. Verify the CID and available capacity before approving any operation. Stop if content is unexpected.
4. A future signed Connect release will use a bundled runtime on qualified Windows x64 systems. No separate Node installation will be required. The current target is Windows 11 x64. Supported builds still need clean-machine acceptance. No separate retrieval service, automatic updater or always-on Connect service is planned.
5. If a node is unreachable, check IPFS Desktop status first. Never share private keys, pairing phrases, session codes, raw logs or backups. Compare the public Peer ID and the exact local address and codes yourself. Reject mismatches and restart the approval flow only from the trusted app. A public web page cannot approve your local node.

## Security and privacy

- Wallet interactions are available only in controlled synthetic review. The recovery build omits provider access and signing. Neither website includes a privileged node transport. Requests, contribution plans and other browser-local data can persist on the device. Clearing site data can remove local work. Export needed records first. Review exports before sharing them.
- Public discovery may contact configured IPFS gateways. Those services can see requested identifiers, IP addresses and timing. Opening an external link discloses the visit to its destination. Do not use sensitive content identifiers in public requests. Signed requests can link an address, a CID and a title. Copies of publications can outlive an expiry or cancellation.
- The isolated viewer accepts local bytes. It verifies supported raw and UnixFS graphs and reconstructs limited HTML without active attributes or URL loading. Text is inert. PNG and baseline JPEG have size and pixel limits. Unsupported scripts, complex layouts, media, symlinks and sharded directories may require a different review method. Never lower browser protections for a preview.
- The local design uses separate wallet eligibility and user consent. Personal dashboard readings, advanced management, active inspection, personal pinning and community requests need current eligibility. Free browsing, public statistics, address validation, voluntary participation, contribution limits, cancellation, disconnect and essential safety controls remain independent. The wallet-capable development profile is restricted to synthetic testing.
- Report suspected vulnerabilities privately to the approved maintainer contact once designated. Before launch, publish and test that contact, incident ownership, withdrawal authority and rotation procedure. Do not post sensitive reports in public issues.

## Candidate and integrity

**Historical table.** The 15 December [website-only review](RELEASE_HISTORY.md#website-only-decision-at-cd642ad) supersedes this selection for development. The retained .37 packet is valid historical evidence but differs from the committed adaptive viewer. The [Windows proposal](ENGINEERING_REVIEWS.md#final-interface-and-windows-proposal) targets .49. No website or Windows distribution is authorized.

| Target | Exact selection | State |
| --- | --- | --- |
| Website | 0.9.37 wallet-enabled, 47 assets, 964,155 bytes | Internal candidate, current browser acceptance pending |
| Manifest | `9ae18e8e4b11259a3d619de1ed6bd8207f858933d7cfc7e9bb475a5a625e073b` | SHA-256, wallet-enabled, approval pending |
| Required headers | `58c5499316ad4e4c915af6d8376f7ab1479152a3e931e6bb02186d248996b892` | SHA-256 of headers.json, outside the site |
| Recovery | 0.9.35 restricted-wallet-free, `bcd4f12a37f23eb3fc835326b87b835bc2bfc5fcfe0c900f6042c8fc854abe3e` | Historical only, no deployment authority |
| Windows | 0.9.37.44 with private content scopes held | Source only. [Runtime evidence and detection holds](../../connect/packaging/WINDOWS.md#runtime-provenance). No build or native acceptance. |
| Source | tools/release-source.txt and the exact source.sha256 review list | Proposed files only, no staging or history approval |

A private review packet belongs outside the website. Validate the independent packet checksum before relying on its files. The site sums cover paths relative to the site directory. Pages sums include CNAME and .nojekyll. The unsigned Windows rehearsal and the read-only Gate A payload are separate historical inputs. Neither represents the new source.

## Internal qualification and residual risk

This assessment covers the December 14 working files. It is an internal review using local fixtures. Independent reviewers must inspect the selected revision, reproduce the checks and verify the trust inputs separately.

| Boundary | Internal evidence | Outstanding acceptance |
| --- | --- | --- |
| Access and privacy | Synthetic accounts, changed balances, account changes, expiry, hidden tabs, delayed responses and reauthorization. Guest controls remain available. Local host decisions are tested in process. | Real session isolation, native origin and consent, private data retention and operator recovery on a clean machine. |
| Preservation | Retained 14-command coordinator and earlier 100 MB evidence. Offline checks cover CAR integrity, malformed graphs, cancellation, resource limits, traffic counters, stopped records, publication continuity and cumulative allowance. Missing predecessors now produce a history error. | Real Desktop and Kubo versions, production writes, independent readback, cache, sustained resource use, journal interruption, migration, publication and live monitoring. |
| Viewer | Synthetic PinHive and MOOP archives, inert source, restricted static output, unsupported content, cancellation and malformed inputs. Only the restricted fallback excludes viewer modules. | Independent review of parser and isolation boundaries, platform accessibility and performance on representative hardware. |
| Distribution | Lock and notice comparisons, package and channel fixtures, withdrawal and rollback controls, exact website inventory and previous recovery bytes. | Current advisory and rights review, current Windows runtime trust, trusted package, real host responses, signing, recovery and independent publication approval. |

The [0.9.37.41 integration record](ENGINEERING_REVIEWS.md#authenticated-operational-path) traces the signed worker route. Its targeted embedded Edge viewer case passed offline. The .44 source holds content scopes after [measured failures](../../connect/tests/NATIVE-ACCEPTANCE.md#measured-kubo-results). It includes protected continuity, explicit observation-only reconciliation, encrypted recovery and stricter enrollment. Prove provider issuance, verified datastore mapping, actual daemon restrictions, native UI and protected state on the [new candidate](../../connect/tests/NATIVE-ACCEPTANCE.md#integrated-beta-matrix) after clearance.

The v0.9.36 uninterrupted offline Edge run passed 103 of 105 cases in 154.058 seconds with zero failures. Node Activity retained its position. The external publication file and socket pairing fixture remain excluded. Both walkthrough profiles passed keyboard, pointer, navigation and reload checks. See the [engineering review](ENGINEERING_REVIEWS.md#pinhive-0937-and-connect-093741-operational-integration) for the verified interfaces, findings and exclusions.

The current 186-path source-only catalog excludes historical images, Git control files, local settings and private records. The diagnostics redaction test deliberately includes a synthetic credential URL. The exporter checks that fixture separately. Inspect the outgoing revision, commit history and dependencies before publication. The checked-in browser JavaScript bundles and license notices are included. Connect tests generate temporary website fixtures. Installed license comparison needs the matching dependency tree.

The next packet label is review-wallet-enabled-v0.9.37-connect49-development. This label distinguishes current source from the retained .49 applications. Earlier packets and digests are historical. No new packet is approved. See [profile selection](RELEASE_HISTORY.md#profile-and-packet-verification). Before wallet availability confirm the actual dedicated HTTPS origin serves the reviewed site bytes and all six response headers including CSP frame-ancestors, framing denial, MIME, referrer, permissions and transport controls. Test normal, redirect and error responses, cross-origin framing, TLS, MIME, cache invalidation and CID matching independently. Pages remains test-only. The restricted profile is recovery-only.

Existing evidence covers the retained Node 26.15.0 win-x64 digest across three copies, the embedded OpenJS leaf and license digest, the ten production package notices, MIT selection for multiformats, base-x and Bitcoin Core attribution and owner-authorized logo uses. Carry these forward. Authenticate the upstream signed checksum list independently, verify current support and advisories and compare final signed package notices, derivatives, trust chain, timestamp and revocation. The historical unsigned MSIX predates the supplemental notices.

## Windows signing submission draft

**December 14, 2026 review.** [SignPath Foundation terms](https://signpath.org/terms) still require release in the requested form. First-release eligibility and an acceptable upstream runtime packaging policy remain unresolved. The [trusted GitHub build procedure](https://docs.signpath.io/trusted-build-systems/github) needs protected sources, workflows, an exact artifact identity and separate approval roles. Reproduce the same pinned public inputs on a clean runner before relying on CI. Plan a signed Windows package, authenticated release metadata, SHA-256 list, dependency and license inventory, source revision, build provenance, privacy and installation instructions, known limitations, withdrawal policy and update verification. Do not use a laboratory identity or unsigned artifact to meet eligibility.

The [Bitdefender worksheet](../../connect/packaging/WINDOWS.md#bitdefender-review-worksheet) remains two independent metadata-only drafts. The recorded script detection and the earlier test-driver incident have no vendor disposition. No later clean scan can classify them. Retain quarantine and await explicit approval for any redacted vendor contact. Never upload either artifact based on this checklist.

**Do not submit.** Preferred program is SignPath Foundation. Confirm eligibility and current terms directly with the program after approval. Evidence of a qualifying existing release is unresolved. Keep Microsoft Artifact Signing as a separately approved fallback. No purchase, enrollment, certificate, external submission or public release has occurred.

| Submission field | Proposed material or required decision |
| --- | --- |
| Project and owner | PinHive Connect, Geoff Stengel, pinhive.xyz. Supply the approved canonical public repository and release history after source approval. |
| Purpose | Lightweight Windows desktop companion for independent IPFS Desktop users. Consent covers one authenticated local session. Describe actual network behavior and full-trust capabilities of the final package. |
| Rights | MIT for original source, Copyright (c) 2026 Geoff Stengel. Include project, Node and bundled component notices. Carry forward recorded logo permissions and verify final packaged attribution. Keep IPFS Desktop and Kubo separately installed. |
| Reproducibility | Bind the reviewed source revision, dependency lock, signed upstream runtime checksum list, SDK, compiler, artwork and worker inputs. Provide two clean matching builds, the thirteen-file operational staging inventory, unsigned package hash and block verification. |
| Identity | Obtain an approved publisher subject, package identity and family continuity plan. Replace all lab names in a separately approved production build. Never use a placeholder certificate or re-sign upstream Node. |
| Governance | Identify project administrators, authors, independent reviewers, signing approvers, MFA enforcement, protected release refs, security contact, incident response and key rotation. Confirm required public policy wording and attribution before submission. |

**Draft signing policy.** Sign only the reviewed Windows x64 MSIX built from a protected, approved source revision. Require independent review of the exact staging hashes, dependency notices, reproducibility and release metadata before a separate human signing decision. Restrict signing to the expected package and manifest. Reject arbitrary uploaded executables, private data, development tools, lab drivers and unreviewed changes. Record the certificate, timestamp, approved revision and final SHA-256. Withdraw affected releases and block further signing if integrity or account control is in doubt.

## Install, update and recovery rehearsal

These are acceptance instructions for a future approved signed candidate. Do not run them on the retained development binaries.

1. Verify the independently authenticated Node v26.15.0 checksum list, exact win-x64/node.exe entry and Windows trust. Confirm support, timestamp, chain and revocation. Rebuild from the same inputs in two controlled clean environments. Verify licenses, manifest identity, declared capabilities, architecture, all package blocks and final signer. Keep the historical antivirus holds in force.
2. Publish only after separate approval. Require one exact signed package across the versioned pinhive.xyz download route and official GitHub release. If a mirror is approved, bind the IPFS CID in signed metadata and check independently acquired bytes. Verify the authenticated release record, sequence, expiry, withdrawal list, byte count and digest before offering it. Compare Windows signature and publisher separately. An IPFS mirror cannot establish trust by itself.
3. On a clean test machine, install as a standard user through Windows package installation. Test without a separate Node installation, with IPFS Desktop absent, stopped and running, and with the supported Kubo version. Confirm graceful errors, no automatic node changes, independent local approval and no restored grants after exit or restart.
4. For manual updates stop Connect, retain separately protected journal and profile evidence, and verify the higher version and sequence. Install only a verified package with the correct family. Compare installed hashes, publisher and historical records. Recheck revocation and restart consent before advancing protected state.
5. For failure or withdrawal, stop the affected build and remove download links. Retain evidence. Use a newly signed higher version containing the approved recovery code. Refuse downgrades, replay and reused consents. Unresolved reservations require reconciliation, never another automatic write.
6. Test removal through Windows Settings → Apps → Installed apps. Check processes, listeners, startup entries, permissions and retained application data against the disclosed removal policy. Confirm IPFS Desktop, live repositories, keys and personal files are untouched. Verify clean reinstall with no restored permission.

## Website deployment and rollback

1. Freeze changes. Have the owner independently review the complete source inventory, history, private-path exclusions, credential findings, dependency advisories and exact release checksums. Resolve untracked, ignored and historical-only differences. Review the exact clean development revision. No deployment from master.
2. Obtain explicit approval of the website profile, version, manifest digest, target and action. Use the dedicated gh-pages worktree and the check, prepare, verify-staged and verify-commit controls in tools/pages.mjs as described in the release runbook. Only the reviewed site bytes plus the empty .nojekyll and the pinhive.xyz CNAME belong on Pages. Keep headers.json, manifests, review material, private data and Windows artifacts out of that tree.
3. Before public use, verify HTTPS and required response headers on the actual host. Require the exact restrictive CSP with frame-ancestors 'none', X-Frame-Options DENY, nosniff, no-referrer, the permissions policy and HSTS. A meta tag alone cannot supply framing protection. If the origin cannot enforce the policy, hold launch and keep wallet interactions and native authority unavailable publicly.
4. After any approved deployment, verify every site file, required headers and representative missing paths against the selected record, including cache, redirects, local-only and development paths. Check desktop and mobile navigation, unauthenticated browsing, correct download availability, status messages and recovery controls. Record timestamps and redacted evidence.
5. On mismatch or privacy risk, stop promotion and invoke the incident plan. Use an independently approved wallet-free recovery version with the rollback option in the dedicated worktree. Verify staged and committed bytes again. Use a new fast-forward commit. Repeat live verification and document any cached copies. If no safe baseline exists, use the reviewed withdrawal procedure and verify removal.

## Release approval checklist

- [ ] Owner confirms scope, source revision, complete inventory, public history and absence of sensitive material.
- [ ] Independent security review, remediation verification, runtime provenance, rights and current dependency advisory review complete.
- [ ] Both prior antivirus findings resolved. Controlled native Gate B accepted under separately approved isolation and launch conditions.
- [ ] Live-node compatibility, authenticated consent, bounded retrieval, production write and readback, monitoring and interrupted recovery accepted.
- [ ] Migration, duplicate prevention, community admission and publication continuity accepted with real integrations.
- [ ] Trusted Windows signing, clean installation, update, withdrawal, removal and recovery accepted.
- [ ] Hosting, mobile and assistive technology checks, privacy contact, incident response and rollback rehearsal accepted.
- [ ] Closed beta completed. Operator approves the exact artifacts, channels and deployment separately.

---

# Public website candidate 0.9.37

December 14, 2026 · **Internal review only.** The [launch record](#candidate-and-integrity) selects the 47-file wallet-enabled website. Guests browse this same application without connecting. The site includes MOOP Access and the static viewer and excludes privileged transport. Host policy, wallet qualification and deployment approval remain open.

The 44-file schema 1 site from 0.9.35 is a restricted-wallet-free recovery reference. Earlier evidence below is historical. The profile-labelled schema 2 artifact, independent approval and exact deployment target are now required.

## Historical 0.9.34 recovery candidate

December 13, 2026 · **GO for offline review. NO-GO for deployment.** The operator approved original MIT artwork and a temporary wallet-free public profile. The static site runs independently of PinHive Connect. The recorded GitHub Pages response policy still falls short of the [required host controls](RELEASE_HISTORY.md#host-policy-and-origin). No deployment, source publication or native distribution is authorized.

## Candidate

- `release/pinhive-v0.9.34/site/` contains 44 files and 656,472 bytes. This saves 248,110 bytes (27.4%) against 0.9.33. Thirteen files differ. CSS, logo, chart templates, original project license and vendor notices are unchanged.
- Manifest SHA-256 `5f82bb91a6aa61be0db205a9afe2dd74af4eab3d0697f573c19c2ce56833e5e5`. Policy record `headers.json` SHA-256 `58c5499316ad4e4c915af6d8376f7ab1479152a3e931e6bb02186d248996b892`. Keep both outside the site.
- With empty `.nojekyll` and the exact 11-byte `CNAME` value `pinhive.xyz`, the Pages inventory is 46 files, 656,483 bytes. Generated and checked in memory only. No publishing checkout prepared.
- Retained 0.9.33 manifest SHA-256 `e215bd926d0fcff9834ed0a4c5ad8fae794dd0396e2349f5b021baa457f482cd`. It remains valid historical evidence, ineligible for public rollback.

## Personal walkthrough in development source

December 13, 2026. **Initial 0.9.35 walkthrough checkpoint, before MOOP Access.** The public transformation removed the local setup section and the guest adapter supplied one availability card. Reviewed all six retained Stage 10 views at 375 and 720 px and compared the local guide. The public adapter now uses the same setup card, five progress bars, step count, installation or availability disclosure, Back and forward actions. It ends with a guest summary and a link into the existing storage plan. The summary reports unconfirmed identity and no website access. No simulated grant, local connection, download or installation action. Progress resets on reload. The local guide and native authorization path are unchanged.

The public verifier pins the canonical guest adapter alongside the dependency check. Retained 0.9.34 passed static verification with its original digest. Reusing that version for the new adapter failed. The initial walkthrough in memory had 44 files and 662,532 bytes. Only the stylesheet, HTML size marker, version configuration and guest module differed. Five targeted cases passed in the checked Node runtime, covering the adapter, private paths, locked dependency, response policy and simulated withdrawal and restoration. No live host verification.

The initial approval covered only the offline public walkthrough in installed Edge. That intercepted run in 158.0.4370.61 passed six views at 320, 375, 390, 430, 720, 768, 1024 and 1440 px, 880 px high. Tested keyboard progression, pointer Back, disclosure reset, focus, guest status, storage-plan navigation, tab return and reload. No requests or storage changes during the 48-view navigation loop. The test used a temporary profile, in-memory public assets and blocked service workers. No live requests, Connect, injected wallet, release build or deployment. This evidence covers only this walkthrough. A new artifact still needs full review.

## Development suite migration

December 13, 2026. Source 0.9.35 only. The operator authorized migration testing in installed Edge with ephemeral profiles, synthetic wallets, intercepted in-memory responses and mock companion calls. The [development suite](../../tests/browser.test.mjs) now loads allowlisted source files and an in-memory wallet-free profile under separate project paths. It uses an in-memory clipboard, simulated transfers and isolated browser storage. There is no startup server, release directory or network fallback in the offline run. Header and route probes check the simulated page policy. They cannot qualify the actual development server or hosted headers.

**Final offline suite.** 82 passed, zero failed, two excluded in 143.755 seconds. The live publication import needs a separately supplied file. The two-write mock Kubo integration needs separately authorized sockets. Leave both inputs unset. No actual Kubo, native authorization, external call, wallet extension, hardware wallet, host change, Git command, build or deployment. The public source comparison yielded 44 in-memory files and 668,489 bytes with twelve paths different from the retained 0.9.34 release. The retained manifest and file checks passed. Keep its adapter digest and framing restrictions.

**Separate profile rerun.** All eight intercepted cases in `tests/public-candidate.test.mjs` passed on installed Edge 158.0.4370.61 in 35.012 seconds. Each profile covered 70 navigation layouts and 48 walkthrough layouts with keyboard, pointer, navigation and reload checks. The two Bitdefender services were running after both suites. Service state does not replace the operator's console review.

**Coverage.** The tests distinguish passive balance readiness from a separate ownership signature, request signature and publisher signature. A suspended request prompt cannot save after expiry, a silent wallet switch, balance loss or failed balance read. An expired session, insufficient balance or another verified wallet cannot submit the original signed request. Stale personal pin confirmation cannot dispatch a write. Basic CID validation stays local while loss of eligibility blocks the active probes. Guest browsing, statistics, public audits, manual instructions, verified volunteer requests, contribution settings, safety controls, diagnostics and disconnect are covered independently. History and private readings use verified fixtures. See [operator preview](RELEASE_HISTORY.md#synthetic-moop-preview) for the three states. Only the headless path was exercised here.

**Test corrections.** The initial run exposed 23 failures in the old expectations and fixtures. They included pre-policy access, an obsolete setup link, collapsed controls after reload, initial focus, clock resets after proof issuance, gateway fallback and audit timing. A later submission fixture omitted the optional request ID's explicit null value. It now passes the query fields and waits for the allowance and the selected account. The final run had no late route errors. Node warned that persistent localStorage was unavailable in the runner. Browser storage remained confined to the temporary contexts.

Use the checked runtime and the service checks from the preview procedure. For the approved headless harness, keep `PINHIVE_PUBLICATION_FILE`, `PINHIVE_LOOPBACK_FIXTURE`, `PINHIVE_RETAINED_SIGNING` and browser overrides unset. The run used `PINHIVE_PREVIEW_ONLY=1`, `--test --test-isolation=none --test-reporter=tap` and the single file `tests/browser.test.mjs`. Any socket or live input requires separate permission.

## MOOP Access development review

The operator separately cleared both offline synthetic profiles on December 13. At that earlier checkpoint the 0.9.35 wallet-free source produced 44 in-memory entries, 667,949 bytes, with twelve paths changed from 0.9.34. The retained 0.9.34 manifest and all its files verified unchanged. No new release. The adapter guard is bound to canonical guest bytes. The temporary public profile strips all live wallet controls and signing code. Its locked dashboard leaves the six walkthrough states, free contribution planning and manual instructions available.

The [offline harness](../../tests/public-candidate.test.mjs) used installed Edge 158.0.4370.61, a temporary profile, blocked service workers and intercepted requests, with no passthrough. The wallet-enabled test applied the historical guest transformation to **current source in memory** for wallet modules plus the guest adapter. It used neither the old saved 0.9.33 site nor a publishable new wallet artifact. A generated signer accepted only matching ownership and Pin Request fixture messages. No private key entered the browser. The release selector and framing requirements are unchanged.

Eight final cases passed. Each profile covered 70 navigation layouts, 48 walkthrough layouts, keyboard and focus behavior, programmatic dashboard opening refusal, saving a zero contribution plan, navigation, CID validation, protected health prompt, framing refusal, independent signed imports, duplicate detection, signature tampering and expiry. One earlier run observed an extra intercepted browser request during navigation. The harness now waits for page startup to settle before checking for zero requests during the walkthrough. The wallet-enabled case also covered eight verified dashboard widths, connection, one base unit below the threshold, exactly one token, above one, forced review, signature recovery, reuse, wrong chain, RPC failure, synthetic time advance, account switch, disconnect and access to free controls. The wallet-free case rejected injected providers and forced signing. Coverage is limited to these cases. The actual development server, socket tests, real extensions, live providers, authenticated Connect and the hosted origin still require separate review.

## Capability and security review

The static release strips marked wallet sections before hashing. The builder rejects malformed or missing boundaries, unexpected provider markers and a different verification bundle. `js/wallet.js` contains only a historical balance formatter and constants. The original provider, eligibility, request signing and publisher signing source remains for separately qualified interfaces. The public profile cannot be enabled for signing through an option, DOM switch or URL.

The release keeps independent EIP-712 recovery, CID checks, publisher and request verification, expiration, duplicate protection, signed imports, unsigned feed preview, drafts, manual instructions, Explore and browser-only storage planning. Historical MOOP observations confer no present eligibility. No public wallet balance lookup, submission, contribution credit, local transport, installer or direct write. Failed requests must not silently become signed or unsigned publications.

**Reproduction.** Verified the installed Windows x64 esbuild 0.28.2 executable and metadata byte-for-byte against the cached tarball after verifying the lockfile SHA-512. Executable SHA-256 `c7bee37877d0aa6a046e52783fa0a2cf1a9ce5579d68bb3083bda99d4bff18ef`. The approved offline invocation of `tools/build-verification.mjs --create` and an independent `--check` produced identical 71,229-byte output. The source `js/vendor/verification.js` replaces the full bundle at the existing public path. Retain both sources separately. The private build still uses the original 275,209-byte bundle. No package upgrades or downloads.

**Sensitive-data and integrity review.** The allowlist, source comparison, two independent temporary builds including a CRLF variation, saved artifact verification, pinned bundle, license comparison and wrong-digest refusal passed. Scanned for private keys, cloud and bearer tokens, literal credentials, credential URLs, user paths, native protocols, Kubo RPC, authorizations, installers, source maps and executable references. No matching disclosures. Two loopback references are the gateway rejection list and the development publisher guard. The public document denies native form submission and omits local connections. Public publisher addresses, signed checkpoint evidence and CIDs are intentional. Pattern checks cannot prove absence of all secrets. Tracked paths, history and publication state remain out of scope until approved.

**Offline tests.** 16 request, eight focused community, three release and six Pages tests passed. Temporary fixtures used simulated repository and HTTP responses. No Git commands or live HTTP checks. In-process preview handler tests covered exact host, HEAD, method refusal, private paths, security headers and no-store. No listener was started.

**Saved-site Edge 158.0.4370.61.** All three offline cases passed with intercepted requests and synthetic fixtures. Coverage includes 70 layout checks at 320, 375, 390, 430, 768, 1024 and 1440 px, all four main tabs, keyboard navigation, framing refusal without added host headers, two simulated gateway 429s with verified fallback, CID and link inputs, manual guidance, storage and draft changes across reload. A focused rerun covered the six-step public tour at 320 and 1440. Synthetic injected providers, a remembered selection, announcements and tab return produced zero application provider access. Forced request and publisher actions were rejected. Signed imports, modified and expired requests, duplicate handling, a one-byte feed mismatch, publisher signature tampering and unsigned preview passed. The full development-server suite, real gateways, hardware wallets, native startup and live hosting were not run.

## Rights record

December 13, 2026. The operator selected **MIT for multiformats 14.0.7**. The installed package metadata and lock identify Apache-2.0 OR MIT. The installed README and LICENSE offer the choice. Preserve the original dual-license notice and links in `js/vendor/LICENSES.txt` lines 162–167. The full MIT grant and warranty appear in the same file from line 249 and match the terms of the shipped `LICENSE`. No separate multiformats copyright line was identified in the supplied license. Do not assign it the project's copyright. Preserve the distinct base-x contributors and Bitcoin Core notices at lines 242–247. Both notice files are in the inventory below. This decision required no change to the candidate bytes.

The operator confirmed permission to use, resize and publicly distribute the original 1,254 px PinHive logo and the 128 px derivative as website branding, including commercial use. Original SHA-256 `40d21d9fe6ce41ddb124425a5d90dc0ed9c8a0a69d05f6981deed4b378d4b4e5`. Only the derivative ships. The operator subsequently confirmed [Windows and download branding](../../connect/packaging/WINDOWS.md#current-local-inputs-and-rights-inventory) separately. Third-party branding rights remain outside this permission.

### SVG provenance

The operator approved replacement on December 13, 2026. New PinHive project drawings were authored in this workspace with Codex assistance under the project [MIT License](../../LICENSE), copyright (c) 2026 Geoff Stengel. No third-party icon set, downloaded asset or external generator was used. The brief retained the earlier visual vocabulary and CSS. Geometry was newly specified from lines, arcs, circles, folded sheets and polygons. Preserve the MIT copyright and permission notice with the code. Branding remains separate.

- Public `index.html` lines 95, 105, 115, 309, 319–331, 397–409, 432 and 475 cover the eye, pushpin/tick, request, hive, statistics, library and search drawings. The hive uses staggered regular hexagons on a 216 × 108 canvas, with an inset accent cell. The two local-only download glyphs were also redrawn. They are absent from the public tree.
- `js/content-cards.js` defines 13 new 24-unit line icons. `js/ui.js` line 52 uses the matching confirmation tick. The inventory below pins all three files. No path from the 32 static drawing path occurrences matched the previous token sequences. This comparison is a regression aid, not proof of legal ownership.
- Only the two chart templates (lines 733 and 756) match previous inline SVGs exactly. Runtime measurements supply their paths. The approved PNG, chart code and CSS remain byte-identical. Offline checks confirmed all 13 card paths have nonzero length, decorative semantics and no external SVG references. Visual review covered mobile Pin, mobile and desktop Living Hive, and desktop draft controls. No claim of exhaustive assistive technology testing.
- The older provenance review traced all three drawing files through seven manifests from 0.9.27 to 0.9.33 (21 checks) without resolving their original authorship. New artwork approval does not clear those historical releases.

## Guest Pages clearance

**Security decision.** Retain GitHub Pages and pinhive.xyz. The approved wallet-free change removes exposure to wallet prompts and passive account access. It does not supply required HTTP response protections. No repeated host probe. Evidence remains the previously recorded HTTPS 200, HTTP 301, document CSP and incomplete HTTP and error response policies.

| Gate | Current evidence and required action |
| --- | --- |
| Client separation | Offline pass. No wallet provider or signing implementation. No public bridge authorization, privileged CORS grant, loopback discovery, proxy or download. Keep native operations isolated. |
| Framing | The early script rejects an iframe in Edge. Require response CSP frame-ancestors and X-Frame-Options under the existing policy. Meta CSP and JavaScript cannot provide that response assurance. The page still handles local state, imports, exports and outbound links. |
| Host policy | Require response CSP, no-referrer, HSTS, nosniff, permissions restrictions, valid HTTPS, correct MIME types, restrictive errors and private-path 404s. The retained policy file and local handler demonstrate the intended behavior only. Do not treat unverified headers as present or absent individually. |
| Release and recovery | Verify revalidation, no mixed versions, cold and returning tabs, same-origin retained state, independent discovery and an approved compatible rollback before production. Cached earlier code can still hold wallet permissions. A new site cannot revoke them. |
| Re-enabling wallet features | Requires owner approval, actual framing protections and separate security qualification. No public wallet test on a live origin. |

## Withdrawal and restoration rehearsal

December 13 follow-up. The recovery verifier now requires a complete set of public paths before its first request. If Pages metadata is supplied, require both the empty marker and exact domain. Capture the expected bytes before checking the first response and reject changes through the last exclusion check. Cancellation applies to both verification and withdrawal, including delayed headers and stalled responses. Four targeted in-process cases passed with injected responses, including an incomplete inventory, mutation, wrong domain, policy errors, mixed versions, maintenance and restoration. No live host changes, remote checks or publication. The current hosting and rollback gates still apply.

December 13, 2026. The retained manifest and current source still match the 46-entry Pages inventory, 656,483 bytes. With the local release handler injected in process, 44 successful GETs matched the policy, MIME and file bytes and 11 HEAD checks returned policy-protected 404s. The first harness lacked the response object's end method. With that fixture corrected the same verifier passed. No listener, remote request, browser or publishing operation.

The proposed maintenance document in [tools/pages.mjs](../../tools/pages.mjs) is 598 UTF-8 bytes, SHA-256 `6375d2bcd5f5200cc2604e9f6d40dbc2ccc8a0d1f6e150dd566404d757e99c49`. The root contains no script, external assets, navigation or form. A restrictive document policy complements the required response headers. The offline verifier uses an injected response source and requires the other 43 application paths plus the same 11 excluded paths to return 404. It cannot select a release or publish this page.

Synthetic responses passed the same-origin application → withdrawal → restoration sequence. A residual wallet module during withdrawal and mixed configuration on restoration failed. Other checks refused missing framing and policy headers, stale caching, origin changes, cookies, storage clearing, ranged responses and stalled reads on cancellation. Do not treat this as an approved rollback target. Actual GET errors, cache revalidation, TLS, atomic switching, old tabs, browser state retention, wallet isolation and independent discovery remain open. Prior tabs and origin permissions can outlive withdrawal. Keep both wallet-enabled source and wallet-free artifact private pending separate qualification.

## Publication review sequence

1. Keep this artifact local. Use the [static verification instructions](RELEASE_HISTORY.md#wallet-free-local-preview) and compare all 46 entries. A matching source tree and explicit permission are required for preview. Do not infer host security from the preview.
2. Only after authority and host gates pass, review the tracked source, sensitive paths, prior history, linked gh-pages worktree, clean base and current approved digest using [the owner procedure](RELEASE_HISTORY.md#publish-the-selected-release). No branch preparation, commit or push has been authorized. Never publish the development tree, this record, manifest or policy file.
3. Require exactly the regular files below with reviewed modes and exact staged and committed bytes. Verify the intended single parent. After an independently approved deployment, compare 44 hosted responses, origin, headers, MIME, error behavior, cached state and discovery. Host metadata is verified in the branch.
4. The Pages selector refuses pre-0.9.34 targets, even with rollback requested. With 0.9.35 source the in-memory selector rejected 0.9.34 as current, rejected a wrong rollback digest and reconstructed exactly 46 entries (656,483 bytes) only with the historical digest and explicit rollback selection. This confers no publishing approval. No earlier compatible production fallback exists yet. Resolve [rollback readiness](RELEASE_HISTORY.md#roll-back-without-rewriting-history) before launch.

## Exact Pages inventory

Paths are relative to the hosted root. The last two are host metadata only.

| Path | Bytes | SHA-256 |
| --- | ---: | --- |
| `LICENSE` | 1070 | `2bda8cd6128f8c491a11ba8192e5820814036d5c491806362976e2421c957ac2` |
| `css/style.css` | 66622 | `e20eefc1aa244d56b3db07776ff69ff8a6ce09c4a7b63f4088a4c547af31ea01` |
| `images/pin_hive_logo_128.png` | 16330 | `12a0966585f33a501b368b0583c08e38c7dba4a83a5daac9769ab0114aa9e532` |
| `index.html` | 85021 | `9109ebecf4de1ec2aefdf474c33cddf0015679839123f32103f6978d31da44a2` |
| `js/bandwidth-budget.js` | 2449 | `bff3f27acd694e4c09e16421150ea8e5c6966d0488326714ea8acaef0cc7d0c6` |
| `js/bandwidth-dashboard.js` | 17104 | `e922d7236d591644572e5f3412a953e62798cf6ab56ba95c722a1651c16db383` |
| `js/bandwidth-format.js` | 702 | `633abf38c5079496b6cb97ec122d84c84907032fc4f05892213431c7092e1dcc` |
| `js/cid.js` | 3580 | `df5ad2398c4d83c49542606fd5210c9548be3d6909dae673a22ca3e57cead868` |
| `js/community-store.js` | 32290 | `e0c9f02c0fd842dc2be96b5d2405c2402ee6862b361438f38c01eef2f8d612e2` |
| `js/community.js` | 95159 | `44694df4274e626928150497a142d675a386026f68b7531324f270c58b2de94f` |
| `js/companion-config.js` | 97 | `b559798e418e43fd3474f5b2b0c950d8f6a9f3e027fe2c57bd2e4351eaea199b` |
| `js/config.js` | 2459 | `ab83c44c0794922b3524f87147d69927e5b1b1183074e14f58e9c9c7ea321c41` |
| `js/content-cards.js` | 8963 | `500834dde644755c1e938334e3f4f849edfd5ad4f5e6520a1ed0db1e25cebc3a` |
| `js/content-viewer.js` | 10348 | `ac050b882fad02a5703a37cc72608e735ca96cc3d184344c3c4c2873f6eab67b` |
| `js/dashboard.js` | 13139 | `16d25fc042e3ffd15944ff911c90dab7f48811ee358a963e19115ebd4f8886c9` |
| `js/diagnostics.js` | 4378 | `e93f3cbf9ea719581f7f93a006acff49da928b1e92876d12269aa4242a3c86cf` |
| `js/feed-publication.js` | 11890 | `04ed860367c63571bb4a4837e19b33539d1ab1502060741c478d2c0b5309d202` |
| `js/feeds.js` | 9455 | `9f7f5fbcd425f16d637b08945992cde17b1c64bff468a0d18ad81e2ce46b6c2f` |
| `js/followed-feed.js` | 4470 | `2cc8b5a1513f22b800ec66b3aebc9c9eec2755beca78eb13a682cfb7fec3acd4` |
| `js/founding-checkpoint.js` | 2333 | `9c70316b9b2834d0155e3e4c49d9e98ae8f515927f2bb17bca995c1866e78bbc` |
| `js/gateway.js` | 19033 | `b0b9f1ea85f3bca4f3af66d3fa23673d1879781424aaed80f6e0d5709099ef44` |
| `js/health.js` | 13635 | `17b54a7a314803809a7f3465199cb3e66a56c50a8866d4314ca80629147aebd2` |
| `js/hive.js` | 16164 | `9bb485c53eccb414e941777469f303251268af5215d1e5f192bb4f88f6ea4224` |
| `js/json-input.js` | 1035 | `1f1a9dc359c3f87957f3c1b402202a8eb229f377d65feb11ba0fe842ef709daf` |
| `js/local-pinning.js` | 4289 | `ccc0b1261ffc9122609566853910e8746411d311856c751f4e49d1521bb62b63` |
| `js/logger.js` | 9250 | `3d21ea015965e01364f5460727880692e2112ad9fca8a66825de3bc620cd76b3` |
| `js/node-activity.js` | 15786 | `050c4f38f64248cbbe31ab5b6c9045a51792a1c1f2cf9f3b3e483b7c793234bd` |
| `js/notifications.js` | 6389 | `ce2e8face8d02bf2c1e939e1e7b16919cbfe48c1adcc49f936734030b0af5bae` |
| `js/pin-history.js` | 4826 | `1abba1b4d94398942c34c82d6de47fdd6c6a3b79a15a4f48aff0d89c8eebc701` |
| `js/pin-library.js` | 14831 | `9a0add989217aa99787c4d802e05108e5c876bc457ff4a095f9053e5db2ceafb` |
| `js/preview-text.js` | 1050 | `1140b6b8979d7d7485ea9bced63bec1b0a0bf66ec590379aae3d8efca1ca673e` |
| `js/publication-history.js` | 1903 | `119f73951fdb8020ad678bbf9ade780252b0522c38e85324a62b742770f5ffd6` |
| `js/request-store.js` | 4435 | `dc58013a0a5e4c7cde2a2c1142e7260aea3afa0a7e13ba191c25b1fb5ccb1e60` |
| `js/requests.js` | 6405 | `66ba09cd34449d50dcd4a61b6e84a45a4278712097a5074beed9ceb37b48b47d` |
| `js/resource-protection.js` | 2388 | `59da9f5ecb2754848c8489f9eca644ed7e2a261aafe8c494bd7511abd2b0a97a` |
| `js/script.js` | 35177 | `b8d840066e0fd21f73c8f08c33a1897d16d0d2b02b9b1edd682407121773e63f` |
| `js/storage-plan.js` | 2243 | `fc4678bbf126d372e1cbd41b0d61794e7d9db64ba91bc84596fbdec279d86b0d` |
| `js/storage-size.js` | 1085 | `51198e989b3cffa16fd7baf81f658bea59158dae93d325d416e10c33f1634f5b` |
| `js/ui.js` | 5058 | `2064374b6d2231ce0224fc82155a4b82af03efa39cb6684addd5c01024d79b47` |
| `js/vendor/LICENSES.txt` | 11228 | `c9348e2b10f2119bbe89876cc08cb0cab0488a229bba36a2e761a14d6ed6399d` |
| `js/vendor/ethereum-and-cid.js` | 71229 | `466c20a51515d8964e7ef81252c686a323bb70b0d494cb69aaec1bc9fa0b0120` |
| `js/volunteer.js` | 6324 | `c15ec345033401749c88ced94d975d4264a83cf3ad02e57d4c17e87c043600af` |
| `js/wallet.js` | 431 | `70bed0d4fec6063545ad6868418adcae13ac063318956e0a28329074c4cbbfe9` |
| `js/workspaces.js` | 14419 | `18e0794aa8469f35b90709080ec17c0e8b9ed3d3863249039071e3aa2dfc2f2a` |
| `CNAME` | 11 | `6a7f8ea2b0c6cfb5997771cef4da665d6abc65370b12ef07ac8bec841846a3df` |
| `.nojekyll` | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |

---

# Release archive inventory

On December 16, 2026 the owner approved consolidation of exactly 20 loose historical output folders. All 643 files, including 215 distinct file digests, were retained with original relative paths. The original 229 archive entries were independently hashed and compared before replacement. The archived files were read back and compared with the originals before cleanup and verified again afterward. No archive extraction is necessary to inspect the inventory.

- Archive in master under `release/PinHive-qualification-through-0.9.40.zip`. Current size is 8,049,643 bytes with 873 entries.
- Current SHA-256 is `94225b723cf423dc3f6971fc29371c216cc197fa7f4c48ad5aa49d9fc0f62db9`.
- Previous SHA-256 was `bfa9e6680a59774b91c1201d909d485599df20847d568e643b095fa3ea829acf`.
- The new `Historical-releases/SHA256SUMS.txt` covers 13,455,023 bytes. Its SHA-256 is `9d8b5f20d5a70ccd196d5c4cf97b81df67055387ce86f6a5497214b84df7ab38`.
- The original `retained-inventory.csv` still describes the earlier records. The four original source review ZIP and checksum pairs are unchanged outside the archive. Keep all evidence private.

## Kept as working release folders

| Folder | Purpose |
|---|---|
| pinhive-wallet-enabled-v0.9.40 | Current standard application release |
| pinhive-wallet-enabled-v0.9.40-pages-candidate | Prepared Digital Network Pages bytes |
| pinhive-wallet-enabled-v0.9.39-pages-candidate | Direct rollback to the currently published site |

## Consolidated under Historical-releases

| Former folder | Files | Bytes |
|---|---:|---:|
| pinhive-v0.9.27 | 44 | 1684296 |
| pinhive-v0.9.28 | 44 | 878965 |
| pinhive-v0.9.29 | 44 | 881787 |
| pinhive-v0.9.30 | 44 | 938941 |
| pinhive-v0.9.31 | 45 | 950200 |
| pinhive-v0.9.32 | 46 | 912009 |
| pinhive-v0.9.33 | 46 | 912079 |
| pinhive-v0.9.34 | 46 | 663966 |
| pinhive-v0.9.35 | 46 | 681099 |
| pinhive-wallet-enabled-v0.9.35 | 49 | 967888 |
| pinhive-wallet-enabled-v0.9.36 | 49 | 969699 |
| pinhive-wallet-enabled-v0.9.37 | 49 | 972167 |
| pinhive-restricted-wallet-free-v0.9.38-pages-candidate | 9 | 515468 |
| pinhive-wallet-enabled-v0.9.38-pages-candidate | 9 | 779874 |
| review-layout-v0.9.35 | 5 | 227819 |
| review-v0.9.35 | 13 | 83987 |
| review-wallet-enabled-v0.9.35 | 13 | 86382 |
| review-wallet-enabled-v0.9.36 | 14 | 109981 |
| review-wallet-enabled-v0.9.37 | 14 | 118233 |
| review-wallet-enabled-v0.9.37-connect41 | 14 | 120183 |

Only the active forward and direct rollback routes are supported by the three loose folders. An older historical review that expects a loose folder needs the original matching archived evidence. Do not substitute rebuilt bytes, change a release grant or extract over a current release.
