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

**Historical table.** The 15 December [website-only review](RELEASE.md#website-only-decision-at-cd642ad) supersedes this selection for development. The retained .37 packet is valid historical evidence but differs from the committed adaptive viewer. The [Windows proposal](CONNECT_OPENING_REVIEW.md#final-interface-and-windows-proposal) targets .49. No website or Windows distribution is authorized.

| Target | Exact selection | State |
| --- | --- | --- |
| Website | 0.9.37 wallet-enabled, 47 assets, 964,155 bytes | Internal candidate, current browser acceptance pending |
| Manifest | `9ae18e8e4b11259a3d619de1ed6bd8207f858933d7cfc7e9bb475a5a625e073b` | SHA-256, wallet-enabled, approval pending |
| Required headers | `58c5499316ad4e4c915af6d8376f7ab1479152a3e931e6bb02186d248996b892` | SHA-256 of headers.json, outside the site |
| Recovery | 0.9.35 restricted-wallet-free, `bcd4f12a37f23eb3fc835326b87b835bc2bfc5fcfe0c900f6042c8fc854abe3e` | Historical only, no deployment authority |
| Windows | 0.9.37.44 with private content scopes held | Source only. [Runtime evidence and detection holds](../connect/packaging/WINDOWS.md#runtime-provenance). No build or native acceptance. |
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

The [0.9.37.41 integration record](BETA_REVIEW.md#authenticated-operational-path) traces the signed worker route. Its targeted embedded Edge viewer case passed offline. The .44 source holds content scopes after [measured failures](../connect/tests/NATIVE-ACCEPTANCE.md#measured-kubo-results). It includes protected continuity, explicit observation-only reconciliation, encrypted recovery and stricter enrollment. Prove provider issuance, verified datastore mapping, actual daemon restrictions, native UI and protected state on the [new candidate](../connect/tests/NATIVE-ACCEPTANCE.md#integrated-beta-matrix) after clearance.

The v0.9.36 uninterrupted offline Edge run passed 103 of 105 cases in 154.058 seconds with zero failures. Node Activity retained its position. The external publication file and socket pairing fixture remain excluded. Both walkthrough profiles passed keyboard, pointer, navigation and reload checks. See the [engineering review](BETA_REVIEW.md) for the verified interfaces, findings and exclusions.

The current 186-path source-only catalog excludes historical images, Git control files, local settings and private records. The diagnostics redaction test deliberately includes a synthetic credential URL. The exporter checks that fixture separately. Inspect the outgoing revision, commit history and dependencies before publication. The checked-in browser JavaScript bundles and license notices are included. Connect tests generate temporary website fixtures. Installed license comparison needs the matching dependency tree.

The next packet label is review-wallet-enabled-v0.9.37-connect49-development. This label distinguishes current source from the retained .49 applications. Earlier packets and digests are historical. No new packet is approved. See [profile selection](RELEASE.md#profile-and-packet-verification). Before wallet availability confirm the actual dedicated HTTPS origin serves the reviewed site bytes and all six response headers including CSP frame-ancestors, framing denial, MIME, referrer, permissions and transport controls. Test normal, redirect and error responses, cross-origin framing, TLS, MIME, cache invalidation and CID matching independently. Pages remains test-only. The restricted profile is recovery-only.

Existing evidence covers the retained Node 26.15.0 win-x64 digest across three copies, the embedded OpenJS leaf and license digest, the ten production package notices, MIT selection for multiformats, base-x and Bitcoin Core attribution and owner-authorized logo uses. Carry these forward. Authenticate the upstream signed checksum list independently, verify current support and advisories and compare final signed package notices, derivatives, trust chain, timestamp and revocation. The historical unsigned MSIX predates the supplemental notices.

## Windows signing submission draft

**December 14, 2026 review.** [SignPath Foundation terms](https://signpath.org/terms) still require release in the requested form. First-release eligibility and an acceptable upstream runtime packaging policy remain unresolved. The [trusted GitHub build procedure](https://docs.signpath.io/trusted-build-systems/github) needs protected sources, workflows, an exact artifact identity and separate approval roles. Reproduce the same pinned public inputs on a clean runner before relying on CI. Plan a signed Windows package, authenticated release metadata, SHA-256 list, dependency and license inventory, source revision, build provenance, privacy and installation instructions, known limitations, withdrawal policy and update verification. Do not use a laboratory identity or unsigned artifact to meet eligibility.

The [Bitdefender worksheet](../connect/packaging/WINDOWS.md#bitdefender-review-worksheet) remains two independent metadata-only drafts. The recorded script detection and the earlier test-driver incident have no vendor disposition. No later clean scan can classify them. Retain quarantine and await explicit approval for any redacted vendor contact. Never upload either artifact based on this checklist.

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
