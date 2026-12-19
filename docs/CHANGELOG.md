# PinHive Changelog

All notable project changes are documented here.

## PinHive Connect in-window reviews · 19 December 2026

Connect now displays the running version at the bottom center throughout setup, reviews and the dashboard. Moved Connect’s consent prompts, operation reviews, resource settings and recovery steps into its main window. Session read access and Protected history use the Welcome layout and show the complete node fingerprint. The pairing screen now scales with the setup card. My node marks an earlier identity match during a verified session and shows a checkmark for authorized website access. Escape declines the current request. Windows still handles recovery file selection and startup failures. This source change is pending packaging.

## IPFS Desktop settings · 19 December 2026

- Show connection status and available actions above the IPFS Desktop download card.
  Keep the PinHive Connect shortcut, Connection help and Technical details together below it.
  Public tabs show setup guidance while local pairing remains available in supported sessions.
- In Settings → Downloads, show separate IPFS Desktop and PinHive Connect cards with
  versions and supported platforms. Expand Verify ZIP and connect to check a downloaded file.

## Website MOOP Access · 19 December 2026

- Use one explicit **Connect** action across the wallet menu and protected sections.
  Connect if needed, check the balance and request an ownership message only for eligible accounts.
  Keep the entered viewer CID when switching sections.
- Show one wallet session action at a time. Detecting an account does not sign the user in.
  Cancelling the signature after a new connection returns the tab to disconnected.
  An already available account remains unverified until a successful retry.
- Keep the balance and one verified badge in the wallet. Remove the manual balance button,
  repeated verification text and the Content Viewer’s redundant **Review Connection** shortcut.
- Move the borderless **Copy address** icon into the wallet address row. After copying the
  full address, highlight the row in green and show a corner check for two seconds.
- Reuse the in-memory website proof in this tab for [up to eight hours](SECURITY.md#moop-access)
  from challenge creation. Keep wallet prompt deadlines and Connect operation limits unchanged.
- Discover browser wallets by default on both local watchers. Keep simulation available with
  `-SimulatedWallet`. Allow IPFS Desktop and Connect to run alongside the site. Native permissions
  remain limited to the tab launched by Connect.

## Documentation · 18 December 2026

- Keep one [resume checkpoint](DEVELOPMENT_HANDOFF.md) for transfers and meaningful pauses.
  Clarify diagnostic privacy and group historical reviews under [archive](archive/) and separate past release commands.
  Align the wallet guidance and the approved viewer references. No application version change.

## 0.9.41 · prepared locally

- Keep the ownership signature in the wallet menu. The viewer, My Hive, Personal Storage and request form share the same five-minute proof in the current tab.
- Restore the centered Content Viewer in direct local previews and during Pages startup and release retries. Connecting in the header or viewer updates both without another account prompt.
- Connect 0.9.41.58 discovers custom IPv4 loopback Kubo RPC ports from the local API hint. It checks owner continuity across port changes, explains discovery failures, and shows verified node details and the full build version. Approved local tabs show the current Peer ID under Settings → IPFS Desktop. The generated site retains the signed .57 download.

- Generate the wallet-enabled Pages site directly from edited master files and validate rollback from Git history. Keep initialized guest controls available during temporary version-check outages.
- Integrate the authenticated portable ZIP panel with the normal website build. Support 180-day Ed25519 records, same-archive renewal and local file verification. Enable downloads only for authenticated releases.
- Refresh authenticated local node readings without extending grants or approving operations. Built operational Windows x64 release candidate 0.9.41.55 twice. Verified downloaded startup, Desktop discovery, pairing and normal exit. Rebuilt as 0.9.41.56 to restore the native window for explicit operation review, dismiss timed-out questions and repaint refreshed identity timestamps. Fixed the .57 handling of Kubo 0.43.1 empty pin inventories during planning, final checks and independent verification. Documented unsigned-publisher notices separately from detections and execution blocks.

## 0.9.40 · previously prepared

- Retire the shared Git publication hooks and release selectors. Keep manual checks for staged files, outgoing commits and website integrity.

- Build and compare the private .52 portable ZIP and unsigned MSIX. Distinguish an expired node check from an identity change. Verify .51 Desktop pairing, protected shell startup, exit and removal. Add the separate Ed25519 ZIP record, owner commands and fail-closed Downloads proposal. See [portable evidence](PORTABLE_WINDOWS.md).

- Check discovery against disposable IPFS Desktop, verify real CAR reconstruction and recursive readback, and measure a minute of private loopback bandwidth. Interactive write acceptance and live wallet verification remain outstanding.
- Add Git Bash identity checks, Microsoft signing preparation, versioned HTTPS download verification, and an optional loopback Live Server preview. Check older review fixtures directly from the qualification archive.

- Build and compare the private Windows x64 0.9.40.51 application and unsigned MSIX. Separate compilation, explicit development consent, Windows signing and distribution.
- Verify local-only CAR exports, recursive import and independent readback with disposable Kubo peers. Keep the narrow terminal header stable when a measurement changes.
- Pin the owner-approved Ed25519 release identity and add local signing and download verification commands. The public installer remains unavailable.

- Start the verified Digital Network site on its dark background without routine startup text. Preserve the inert shell, release verification, connection indicators, bounded retry and failure guidance.
- Link IPFS Desktop downloads directly to official releases. Keep the Windows installation guide in Help.
- Prepare the separate Connect operational build and authenticated GitHub download integration. Activation remains closed pending witnessed Windows, daemon and signing evidence.

## Proposed 0.9.39 · Digital Network and embedded Connect interface

- Shortened the header wallet label to Connect, kept Connect Wallet in My Hive and restored the centered, compact status popovers. See [interface preservation](UI_UX_GUIDELINES.md) before editing shared controls.
- Restored the three IPFS Desktop, node identity and website access indicators. Only approved local readings can light the node indicators. A MOOP ownership proof alone gives no device access.
- Kept My Hive drafts and manual reports accessible, added the welcome and verification states, and linked IPFS Desktop settings to Downloads and troubleshooting.
- Replaced the temporary version-check dialog with bounded automatic verification. Preserved form inputs, cleared protected access, and retained a non-interactive warning for a conflicting release. No automatic signing or submission.
- Updated the Windows source inventory. The two .38.49 builds and live .38 website remain unchanged.

## 2026-12-16 · Operational source and signed download review

- Integrated cancellation and challenge cleanup in the corrected worker. Added distinct retrieval and pin decision checks and rejected mixed wallet and voluntary evidence. Reopened the retained synthetic journal for independent local readback of the first-pin fixture.
- Implemented the approved GitHub installer and separate signed website record. Added strict offline replay of the two captured artifacts through publisher, version, integrity and Windows inspection checks. Public download remains disabled.
- Recorded the one-laptop startup restrictions, source inventory and signing options. Existing wallet-enabled v0.9.38 stays online. No new Windows build or native execution.

## 2026-12-16 · Windows preparation and website recovery

- Verified both previously built Connect 0.9.38.49 folders. Prepared the first witnessed pin fixture and linked the signed session to independent CAR and journal verification in offline tests. Isolated two worker fixes for the next approved source graph.
- Added future non-lab manifest and signing-input preparation, signed worker and notice checks, canonical metadata and verified download expiry handling. No installer, publisher trust, signing or operational activation.
- Recorded owner-restored guest availability and prepared ongoing wallet service with direct guest rollback. The owner controls publication.

## Proposed 0.9.38 · 2026-12-16 · Website only

- Prepared a separate Windows 0.9.38.49 proposal against the current embedded site. Preserved the active historical pins and the two saved public profile inventories.
- Extended offline release verification to check the saved installer file, the exact Ed25519 public bytes and a local Downloads rehearsal with browser-side signature and digest comparison. Public downloads remain disabled.

- Connected the pinned static Pages reader and source revision check to the publication CLI and proposed shared hooks. Maintenance, withdrawal, restricted rollback and restoration have distinct history-bound approvals. Both selectors remain empty. The installed hooks, live site, Windows commitments and Digital Network application bytes are unchanged.
- Reproduced both release inventories and checked transition behavior in disposable folders. See the [owner approval scope and release runbook](archive/RELEASE_HISTORY.md#controlled-pages-procedure).

- Verified the existing Pages baseline, reproduced the reviewed assets and tested simulated cache expiry, rollback and withdrawal. Prepared a separately pinned owner wallet rehearsal with no change to production origin checks. The owner confirmed real-wallet ownership and MOOP Verified display. Further real-wallet use and publication remain on hold.
- Prepared a pinned, unpublished Digital Network website candidate. Tested real elapsed expiry with a synthetic provider and verified the saved viewer closes on loss of eligibility.

- Added an offline GitHub Pages review profile for both public variants. It starts with an inert document, checks the browsing context before loading the application and binds the complete script graph and styles to one revision. Rejected versions retire local authorization and stale listeners. The existing strict profile and deployment denials remain in force.
- Adopted the selected Digital Network palette, navigation icons and responsive workspace. Fixed a blank compact wallet button. All four palettes remain in the offline preview.
- Kept the Windows assembly and historical website manifest separate. Public release remains on hold pending hosting remediation, real wallet acceptance and explicit release approvals.

## Unreleased · 2026-12-15 · CID feedback and adaptive viewer

- Check the address locally as the CID changes. The checkmark and accessible tooltip identify CIDv0 or CIDv1. Incomplete typing gets a brief grace period. Clearing restores the neutral field. Validation makes no availability, file or pin claim.
- Guide visitors through wallet connection, ownership verification, balance checks and separate node approval. Reuse the authorized retrieval button and show cancellation while retrieval is pending. A signed observation-only session does not offer retrieval.
- Keep pin instructions and Hive requests secondary. Retain the full verified directory and file viewer. Offer the generated PinHive and MOOP examples directly in the intercepted verified preview only.
- Recomputed the [website and private Windows proposals](archive/ENGINEERING_REVIEWS.md#final-interface-and-windows-proposal). No new dependencies, approval changes, generated packages or live content operations.

## Unreleased · 2026-12-15 · Independent review follow-up

- Matched Enter with Inspect CID for public and embedded viewers. Preserved nested paths, explicit retrieval consent and the separate preservation decision. Bounded foreground image waits and cancelled stale thumbnail work.
- Corrected single-file breadcrumbs, accessible review labels, file sizes and list and grid alignment. Verified the four palettes and narrow layouts in intercepted Edge.
- Added scoped LF checkout rules, a single offline qualification command and three private source-review entries. Removed a machine-specific documentation path. Kept publication guards and historical release pins active.
- Hardened private package preparation against reuse of the old launcher and file replacement during checks. Updated proposed Windows commitments. No builds, installation or live operations.

## Unreleased · 2026-12-15 · Windows candidate preparation

- Connected Inspect CID to the appropriate authorized viewer choices. Added installer availability links to setup and help. Kept the installer disabled and clarified the separate public Peer ID and website approval steps.
- Restored the shared operation lock in the disposable preservation driver. Tightened worker permission checks and unsigned package reinspection. Separated private .49 staging from signed release evidence and rejected backward time changes between successful channel checks.
- Corrected offline Inspect CID guidance and the IPFS Desktop touch target in Getting started. All 67 selected offline Edge cases passed after retest, including all four preview themes.
- Reproduced the revised Windows commitments. Awaiting owner checkpoint and pin review. No new Windows package or live pin.

## Unreleased · 2026-12-15 · Unified Content Viewer

- Browse a verified directory with breadcrumbs, Back, Forward, Up, List or Grid. Request bounded image thumbnails on demand. Switch between isolated static HTML and inert source. Open Info for the CID, size, integrity and preservation state.
- Save original verified file bytes up to 2 MiB with a CID-derived .bin name. Treat downloaded content as untrusted. The interactive synthetic preview continues to block downloads. Preserve selects the displayed CID for separate review without submitting a request.
- Checked desktop and phone layouts in all four preview palettes. Reproduced the revised [Windows proposal](archive/ENGINEERING_REVIEWS.md#final-interface-and-windows-proposal) twice. Existing build approvals, production gates and retained candidates remain unchanged.

## Unreleased · 2026-12-15 · Content Viewer layout

- Moved the tagline under the brand, kept an accessible Pin heading and removed the separate introduction and decorative lattice. Placed offline restrictions in the preview status area.
- Enlarged the isolated static website viewport. Pin text and folder listings scroll with the workspace. Kept verification, consent and viewer sandbox rules unchanged.
- Fixed narrow Connect preview tooltips intercepting wallet clicks. Tested the unthemed embedded header separately. Updated the proposed Windows input checksums without changing approval records.

## Unreleased · 2026-12-15 · Compact Pin introduction and offline Windows checks

- Brought CID entry and the Content Viewer closer to navigation, keeping the approved copy, offline notice and authorization guidance. Reduced decorative geometry and hid it on narrow and short screens.
- Replaced Daylight with Bloom Hive in the fourth preview slot. Preserved the other three palettes. Checked theme exclusion from both public profiles.
- Added separate offline coverage for Windows CAR activation restrictions. Reconciled the compact revision with the historical inputs and recorded proposed checksums for owner review. No Windows approvals, distribution or capability flags changed.

## Unreleased · 2026-12-15 · Wallet and installation guidance

- Made Verify ownership the primary wallet action, aligned secondary controls, separated Disconnect and cleared the stale disconnect notice on reconnection. The balance requirement, signatures and local consent rules are unchanged.
- Linked the shared Connect my node introduction to the official IPFS Desktop guide and Settings → Downloads. Added installation and verification guidance, with no Connect installer link. Preserved Connection troubleshooting.
- Updated only the approved public guest adapter commitment and matching shared Git hook copies. Recomputed the proposed Windows and website values from two clean source reconstructions. The Windows commitments and activation rules remain unchanged.

## Unreleased · 2026-12-15 · Local safeguards and palette comparison

- Activated the reviewed local commit and push guards for this machine's shared master and Pages working trees. Other clones require their own setup. Production remains blocked.
- Added Daylight Hive to the offline preview. Four named circles support keyboard selection, hover, focus, a visible selection ring and 44 px minimum targets. The active page, draft and session survive changes. Distribution profiles stay unchanged.
- Confirmed the proposed clean Windows inputs twice. Identified a separate raw vendor notice approval for the folder and a later installer normalizer mismatch. Kept all historical commitments, builds and activation gates intact.

## Unreleased · 2026-12-15 · Offline onboarding and qualification

- Added [owner-controlled publication hooks](archive/RELEASE_HISTORY.md#local-publication-guards) for staged and outgoing objects, linked worktrees and independent production approval. Activation is pending.
- Corrected Edge window sizing for interactive previews and used the same Pin introduction in all themes. Explore still opens the community feed.
- Bounded the native read approval decision, distinguished a denied stock request from a change of access and rechecked multipart bytes and socket continuity before CAR delivery. Source checks only. See the [clean input comparison](archive/ENGINEERING_REVIEWS.md#current-input-reconciliation) before proposing a private build.

- Added a [preview-only mobile theme comparison](archive/RELEASE_HISTORY.md#synthetic-moop-preview) with bottom navigation, wider touch targets, short-screen scrolling and keyboard selection. Restored the offline notice and optional opening example on reload. Neither distributed profile includes the experiment.

- Added an isolated, gesture-only [opening preview](archive/RELEASE_HISTORY.md#synthetic-moop-preview) and refusal cases. Clarified the first visit, installation, storage and preservation instructions. Fixed near-100% rounding and localized singular pin labels.
- Compared historical input and asset approvals with [the current proposal](archive/ENGINEERING_REVIEWS.md#pinhive--connect-opening-and-qualification-review). No approval pins, handler registration, installer, activation or website release changes.

## Unreleased · 2026-12-14 · Connect 0.9.37.49 private source

- Recorded the [two open antivirus cases](../connect/packaging/WINDOWS.md#bitdefender-review-worksheet), reviewed tool provenance and tightened [private build checks](../connect/packaging/WINDOWS.md#build-only-security-decision). Bound both asset packer calls to the approved site digest. No build or launch authorization.

- Connected cache-only historical verification, explicit observation-only reconciliation and signed publication readback to the gated native owner. Corrected unrelated pending status on historical checks.
- Bound additional owner and worker policy inputs to the build, tightened independent folder checks and recorded [fresh signed issuer evidence](../connect/packaging/WINDOWS.md#fresh-node-issuer-results). No executable generated, activated or released.

## Unreleased · 2026-12-14 · Connect 0.9.37.48 private source

- Replaced manual drive and provider entries with a verified-layout admission path and two fixed mainnet providers. [Kubo checks](../connect/tests/NATIVE-ACCEPTANCE.md#automatic-setup-and-private-exercise) confirmed that a reported path can be wrong.
- Added first-use confirmation during approved setup, protected PH1 defaults and a second sealed history head. Connected viewer consent, charge and independent verification to the owner transport.
- Updated private build and source catalogs, issuer status instructions and the independent folder comparison. No native build, chain access, content activation or release.

## Unreleased · 2026-12-14 · Connect 0.9.37.47 private source

- Added explicit stock Desktop read approval without Kubo configuration changes, bearer provisioning or restart. Retained support for existing restricted installations and independent website consent.
- Separated cumulative CAR retrieval charges, interrupted holds and logical preservation commitments from informational IPFS totals. Bound owner evidence and recovery to protected usage. Added native allowance controls and updated monitoring language.
- Preserved the verified import and GC records. Added [shared-block evidence](../connect/tests/NATIVE-ACCEPTANCE.md#stock-rpc-and-shared-blocks). Updated private package pins. Content activation and distribution remain closed.

## Unreleased · 2026-12-14 · Connect 0.9.37.46 private source

- Added the Windows owner's guarded CAR export and import transport, separate network-restricted verification mode, consent-bound digest and durable reservation checks. Earlier journal rows retain their original encoding.
- Added offline rejection and interruption coverage. [Disposable Kubo evidence](../connect/tests/NATIVE-ACCEPTANCE.md#interrupted-import-and-local-block-inspection) documents partial storage and a path grant permitting online reads. Updated private package inputs. Content remains disabled. No build, installation or release.

## Unreleased · 2026-12-14 · Connect 0.9.37.45 private source

- Moved authenticated reads into the Windows owner. Removed credential replies to both workers and restricted the operational worker to approved monitoring reads.
- Staged privately verified CAR bytes through the preservation coordinator with one-use dispatch and cleanup after transport drain. Kept native content routes disabled.
- [Concurrent GC experiment](../connect/tests/NATIVE-ACCEPTANCE.md#verified-car-import-during-garbage-collection) preserved the complete fixture without observed peer transfers. The configured datastore target did not prevent excess storage. No native build, enrollment, submission or release.

## Unreleased · 2026-12-14 · Connect 0.9.37.44 source

- [Follow-up experiment](../connect/tests/NATIVE-ACCEPTANCE.md#alternative-gateway-and-import-experiment) measured two no-fetch gateway misses with HTTP 200 and zero new blocks. Both failed independent verification. Offline root pinning during incomplete CAR import fetched a 20-byte child. Keep content access closed.
- Recorded [three unsent maintainer inquiries, threat model and design comparison](../connect/DEVELOPMENT.md#enrollment-and-enforcement-decision), [fresh certificate status procedure](../connect/packaging/WINDOWS.md#fresh-revocation-evidence) and separate vendor drafts. Feature freeze and version unchanged.

- Controlled Kubo 0.43.1 experiments confirmed reversible synthetic enrollment and two failed daemon guarantees. A cache bearer can fetch content and recursive pinning can fetch missing descendants despite offline options.
- Bound Windows credential selection, packaged worker admission and package review to the measured restrictions. Kept the complete wallet-enabled website and existing safety and recovery rules.
- Recorded [measured acceptance and cleanup evidence](../connect/tests/NATIVE-ACCEPTANCE.md#measured-kubo-results), runtime trust checks and first-release constraints. No native Connect build or release approval.

## Unreleased · 2026-12-14 · Connect 0.9.37.43 source

- Verified the Node 26.15.0 signed checksum list, Windows ZIP and exact runtime and license members. Corrected the standalone comparison without changing the runtime pin. Both packaging scripts require the new pinned offline verifier.
- Recheck anonymous denial, grant continuity, socket and final request options. Invalidate cancelled consent and reject changed scopes, volumes and provider bindings. Preserve wallet-free contribution controls.
- Validate node-bound histories before restore, retain the minimum journal state after uncertain acknowledgments and withhold personal evidence on cancelled reconciliation.
- Consolidated [integrated acceptance](../connect/tests/NATIVE-ACCEPTANCE.md#integrated-beta-matrix). Desktop issuance and daemon enforcement remain open. Gate B is deferred and unpassed. No new Windows artifacts or distribution authority.

## Unreleased · 2026-12-14 · Connect 0.9.37.42 source

- Bound the private host to a reviewed Desktop image inventory, explicit enrolled access and volume identity. Kept status independent of retrieval and preserved separate wallet-free contribution decisions.
- Added protected continuity for both histories, disconnected recovery controls and optional encrypted backups. Reconciliation records an independently checked observation without retry or credit. Full allowance stops retrieval.
- Added operational and package regression fixtures, updated candidate inputs and recorded the unresolved upstream runtime checksum discrepancy. Build and package preparation stop before invoking the disputed runtime. Native acceptance and release remain on hold.

## Unreleased · 2026-12-14 · External review remediation

- Replaced the ownerless Founding Hive lock with a per-write owner marker and conservative local process recovery. Existing unidentified locks require operator review.
- Validated both companion confirmation formats before fixed-length timing-safe comparison. Preserved expiration, pairing, request binding and single use.
- Removed Connect test dependencies on ignored website builds and checked access-change registration in both simulated documents. Added isolated ledger and confirmation regressions. No distribution or activation change.

## Connect 0.9.37.41 · 2026-12-14 · Private source review

- Linked the signed local website controller to a standard-user Windows owner, scoped socket grants, independent eligibility reads, protected storage and recovery. Missing optional grants restrict the available actions.
- Added a pinned private worker graph, deterministic package inputs and a separate private MSIX profile. Activation remains off in normal builds. No Windows build or installation performed.
- Checked signed operation lifecycles offline and passed the embedded viewer case in Edge. The wallet-enabled 0.9.37 website and restricted recovery artifact remain unchanged.

## Unreleased

### 0.9.37 · December 14, 2026 · Private operational integration

- Joined the embedded website, signed session, native review protocol, preservation coordinator, CAR viewer, monitored traffic and publication readback in a private worker path. Added fixed, scoped Kubo request construction, resource admission, cancellation and uncertain-write recovery checks.
- Retained the read-only Windows package policy. Kept the operational code outside the public website and normal Windows worker graphs. Added separate input inventories and asset integrity checks. See the [current qualification record](archive/ENGINEERING_REVIEWS.md#pinhive-0937-and-connect-093741-operational-integration).

### 0.9.36 internal beta review

- Restored manual CID entry and plain-text paste in the offline preview. Moved the populated archive to the directory option.
- Bound wallet prompts, cleared stale dashboard observations and hardened ledger recovery and cumulative MOOP request limits.
- Added host-only retrieval and cache verification with separate consent. No public retrieval endpoint, production write or automatic pin.
- Added application version checks, an embedded-site input inventory and a source-only review package. [Internal findings and qualification limits](archive/ENGINEERING_REVIEWS.md#pinhive-0937-and-connect-093741-operational-integration).

### Prior development changes

- Made the wallet-enabled application the primary website. Guests can browse without connecting. Restricted wallet-free output is reserved for recovery. New paths and manifests identify the profile and Pages requires separate, exact approval.
- Added a Git Bash synthetic preview launcher, verified directory example and pinned source-only review export. The uninterrupted intercepted browser run passed 101 cases with two integration exclusions.

- Compact Storage → Personal onboarding preserves the five steps and summary, with a Windows availability and recovery panel. My Hive can clear a search and filters together. Public browsing and contributions stay free.
- Added folder navigation, index previews, cancellation and clearer recovery messages to development CID inspection. The synthetic preview includes PinHive and MOOP website examples.
- Corrected missing publication history reporting. A missing predecessor still prevents acceptance.
- Prepared wallet-free website 0.9.35, recovery inventories and a private integrity review. Added offline checks for matching signed release metadata and independently captured channel bytes. No Windows installer or public wallet interaction is available.

- Added MOOP Verified offline inspection in the development Pin workspace. Check a selected block or CARv1 export against the CID, browse directories, read text or source, and preview limited HTML, CSS and raster images. Kept free address validation and the wallet-free public file list.
- Added separate host decisions for cache viewing, one retained record check and a private traffic sample. Compare stopped legacy evidence without importing it. Recheck publisher continuity, eligibility and node identity before disclosing delayed results.
- Repaired the embedded site transformation for the current node-approval wording. Gate B remains deferred to final integration. The earlier native build and public website retain their original scope.

- Bound signed publication readback to a fresh host decision. Added stopped journal evidence checks and a private comparison of legacy contribution records that grants no credit.
- Tightened offline checks for complete Pages restoration, matching unsigned package bytes and installed-state evidence. These checks do not authorize installation or publication.

- Added development-only host checks for separate wallet eligibility and local consent, signed volunteering, a second CAR read after requested retrieval and bounded traffic sampling. Normal Connect writes remain disabled.

- Migrated the development browser cases to intercepted Edge pages, synthetic ownership proofs and mock companion responses. Added a [three-state local preview](archive/RELEASE_HISTORY.md#synthetic-moop-preview). No public wallet interaction, listener or build is required.
- Revalidate eligibility after the request prompt, on wallet return and before protected reads and pin review. Keep free CID validation, public evidence, voluntary contributions and safety settings independent. Require both live sessions when displaying private local readings.
- Linked publication continuity review to readback in the same host session, checked the node again after journal review, and compared digest-bound legacy and saved histories separately. No new write or migration authority.

- Added MOOP Access to the 0.9.35 development source. A short-lived ownership signature and fresh mainnet balance guard the private dashboard and protected actions. Volunteering, planning, safety controls, cancellation and disconnect remain free. Both profiles passed targeted offline Edge checks with synthetic data.
- Tightened publisher selection for local CAR readback, retained journal comparisons, identity checks around traffic observations and the connection between reviewed staging inputs and Windows package inspection. No native launch, build or release.

- Restored the five-step Storage → Personal guide and guest summary in the wallet-free 0.9.35 source. Connect remains in development. Pinned the reviewed guest module and verified the walkthrough offline. Added same-PC isolation and integrity checks for operator review. Native acceptance remains on hold.

- Added isolated Connect checks for retained reservations, direct and recursive pin state, bounded CAR readback, signed publication continuity and historical resource preferences. Strengthened Windows staging checks and Pages response validation. Rehearsed static withdrawal and restoration offline. The app remains read-only and the private 0.9.34 website is unchanged.

- Prepared 0.9.34 for local review with new MIT-licensed SVG drawings. Removed wallet access and signing from the static build. Kept wallet-free drafts, unsigned feed preview and independent signed imports. Added a restricted snapshot preview and prevented rollback to wallet-enabled releases. No deployment.

- Updated the Pin introduction for public candidate 0.9.33 to describe address inspection, manual pinning guidance and request preparation. Preserved the wallet-free Explore link. Storage improvements remain deferred.

- Qualified synthetic wallet consent and wallet-free request and feed imports on the saved public candidate. Recorded the multiformats MIT selection, website logo permission, remaining SVG review, guest hosting requirements and Gate B status check.

- Prepared a separate public 0.9.32 candidate. Its guest module replaces the legacy transport. The public page omits local pairing, native setup and dispatch controls. Added offline Edge checks for guest navigation, community fallback, storage, framing and responsive layouts. No deployment or native launch.

- Fixed the native Resources dialog guard that rejected the Settings screen. Recheck identity and key validity before applying changes. Distinguish expired read keys from changed node identity.
- Prevented retired measurements from entering a fresh website grant. Activity disclosure requires explicit consent and retains its original age across status reads. Native and browser acceptance pending.

- Retired reflection-based native credential testing. Added an operator-led acceptance checklist and stricter synthetic proof, session and denial checks. Native qualification remains suspended.
- Connected publication verification to bounded host readback. The shared validator checks exact feed bytes and signatures. A changed pairing, node or reviewed snapshot invalidates legacy publication evidence.
- Added daemon continuity checks to CID review, protected reconciliation against journal changes during readback and kept the normal package read-only.
- Invalidated prior readiness when changing or clearing a session key. Added received and sent totals to saved activity details. These Windows changes await build and qualification.

- Added optional native session access for Kubo reads after a verified denial. Keep normal setup credential-free. Each request needs its own socket proof, and the website receives no credential. Shared Desktop provisioning and end-to-end interaction still require qualification.
- Settings now distinguishes an unconfirmed activity save and keeps the original and pending files intact. History remains advisory.

- Integrated the verified Kubo image and per-connection Windows ownership check in the normal read-only observer. Require a fresh private-pipe proof for each allowlisted request, with explicit denial handling and no retry.
- Added opt-in saved activity under native Settings → Resources. The current Windows user can retain 30 completed manual samples with a combined MB warning. History stays local and does not confer website access or contribution credit.
- Enabled local signed publication review in the bundled site and canonical CID alias search in the approved inventory. No publication or preservation writes were enabled.

- Bound all authenticated receiver calls in an isolated private Kubo test to the connected process and reviewed image. Persisted a partial daemon-wide bandwidth interval with a verified process epoch. Added a host-only recursive preservation check for supported arbitrary roots. No write authorization or contribution credit.
- Reused one native process per advisory snapshot for four independent Windows permission scans. Added stopped-update comparison of monitoring history, policy and retained journal evidence.
- End local grants on browser controller changes. Retained both nested base-x copyright notices, added a notices-only regeneration option and pinned the local Node certificate and product version. Read-only development payload `58b84582dae71587` supersedes `43c3fd6662f9ccc2` for local checks. The previous MSIX remains historical.

- Applied the MIT License to original PinHive and Connect source, copyright 2026 Geoff Stengel. Added the license to the 0.9.32 release layout and reproduced a private, read-only Windows payload and unsigned MSIX with all four notices. Asset rights and upstream provenance review remain open.
- Restricted native authorization to the installed local interface. Tested the public guest page and frame refusal offline in Edge and exercised local discovery, consent and revocation with packaged assets and a test bridge.
- Bound a disposable Kubo export to the owner of its connected loopback socket. Verified a generated directory under both CID versions. Added bounded review scheduling and a stopped-journal comparison for future lifecycle qualification.

- Qualified authenticated bounded HTTP exports, late stream error rejection and session cancellation on three private disposable Kubo pairs. Confirmed incomplete caches and zero new pins.
- Added bounded failure categories, mixed CIDv0 and CIDv1 coverage, retained uncertain-dispatch checks and offline public versus local trust tests. Documented the proposed GitHub Pages and installed-app separation.
- Added component attribution and signed-package notice checks. Third-party redistribution requires separate ownership and notice evidence before release.

- Added development-only Kubo export checks for late stream errors, incomplete CARs, cancellation and review budgets. Exercised saved local preferences and partial bandwidth history with synthetic observations.
- Added independent hash retention for disposable journals and tested fresh-process recovery and coordinated receipt loss. The normal application remains read-only.
- Rechecked private MSIX integrity, bounded stalled release reviews and prepared an offline HTTPS routing plan. Intercepted Edge passed. Public hosting, trusted signing and actual installation remain outstanding.

- Verified complete, partial and cancelled retrieval between private disposable loopback Kubo peers. Independent CAR validation rejected incomplete output even on a successful CLI exit. No new pins or contribution credit.
- Added an isolated resource-limited review for non-fixture CARs, a host-supplied journal prefix check and a read-only aggregate review of legacy bandwidth history.
- Added independent payload verification to the Windows signing rehearsal and bounded the offline HTTPS trial with cancellation and an overall deadline. The regular package remains read-only.

- Qualified the generated 100 MB site on disposable offline Kubo with a separately timed execution, three independent readbacks and one durable receipt. Added bounded import diagnostics and reduced temporary copies. Native writes remain isolated.
- Reused verified local Founding Hive snapshots within the creation second, rejected submissions before expensive checks when full and added busy retry hints.
- Hardened offline HTTPS response validation and rejected copied release verification results during manual Windows update rehearsal.

- Added a disposable website preservation harness with deterministic nested files, bounded CAR admission, streamed independent verification and separate Kubo resource samples. Kept fresh consent and journal recovery checks. The ordinary application remains read-only.
- Documented community scaling constraints and added an offline forward rollback rehearsal for withdrawn releases and retained installation history.

- Qualified a single unpinned CAR import followed by explicit recursive pinning for 48 generated files on disposable offline Kubo. A cancelled import remained unresolved with zero credit. Kept all native writes outside the regular package.
- Added an optional local pin size warning in Resource Protection. Contributor plans, wallet-free preservation and community wallet allowances remain independent.
- Reproduced a read-only Windows candidate and two matching private unsigned MSIX packs. Kept separate pinned checks for the earlier package.

- Qualified an eight-block nested directory on disposable offline Kubo through the local application. Added per-operation native byte limits to this isolated review and measured streaming across larger synthetic graphs.
- Added an opt-in owner-only local journal witness for restart tests. Update rehearsal now rejects a changed installation baseline. Offline Edge verifies the signed HTTPS comparison and rejection path.

- Adopted direct Kubo integration without a separate service. Added incremental CARv1 validation, operator-set offline review budgets, command exclusion during preflight, and separate delivered and admitted export counters. The normal application remains read-only.
- Bound the HTTPS trial verifier to the reviewed manifest digest before its first request.

- Added a deterministic offline HTTPS hosting manifest and cross-checks between release metadata and Windows inspection reports for manual update rehearsal.

- Added bounded offline CARv1 validation for raw and UnixFS content and an isolated single-export readback per verification pass. Staging, native consent, independent audits and journal checks remain separate.

- Qualified an individually approved five-block offline directory through the full local website in an isolated WinForms configuration. The private test adapter shares the application asset map and authentication client. The normal package remains read-only.
- Extended bounded transient-file handling to numbered FlatFS temporary files and revalidated journal history after content checks. Added signed-package length and expiry gates and stricter HTTPS trial response checks.

- Qualified the isolated WinForms and Edge accounting flow through two journal reopenings, verified display and automatic disconnect clearing. Distinguished missing, partial, unresolved and legacy evidence in the isolated contribution summaries.
- Addressed observed offline Kubo file rotation races with one narrowly scoped complete storage rescan. Added a bootstrap-only diagnostic mode and bounded unresolved-operation diagnostics. No automatic command retries.
- Added streaming checks for release withdrawal, expiry, cancellation and backward clock changes. The normal package remains read-only.

- Fixed hidden native review windows in the isolated pin pilot. Only consent dialogs request visible launch. Recheck exact decision output and expiry when the helper returns.
- Bound the offline release inspection result to the reviewed identity, publisher, architecture, length and expiry. Reject trust policy changes during validation.

- Added a visible countdown and default rejection to the isolated pin dialog, plus a rejection-only return-path test. The combined consent workflow remains under qualification.

- Connected the isolated WinForms website comparison panel to Edge and exercised aggregate receipt display using the existing contribution elements. Retained journal regression checks across sessions in the same worker and improved storage-monitor diagnostics.
- Added a read-only signed MSIX inspection mode, clean-machine acceptance matrix and stricter offline release and HTTPS checks. The bundled read-only application remains unchanged.

- Added an isolated Edge session for pin qualification, bounded offline Kubo readback by expected length and blocked journal regression within an open pilot. Native writes remain outside the normal package.
- Prepared reproducible unsigned Windows packaging of the retained read-only payload, offline signed release metadata checks and an installation and recovery plan. No installer is publicly available.

- Stage 39C binds the offline pin pilot to authenticated test page sessions. Add exclusive write-through journal records, private receipt-based contribution history, per-CID readback, disk monitoring and raw socket accounting. The new integration remains outside the retained application. No live or browser contribution credit.

- Stage 39C extends the disabled Connect pin pilot with Windows approval for one raw CID, shared operation exclusion, bounded private recovery records and cancellable synthetic loopback transfers. The Stage 39B package stays read-only. Offline Kubo 0.43.1 passed corrected raw-block recovery and a fixed five-block directory with a multi-block file. The isolated driver coordinates the packaged observer with native-approved writes, checks scratch space and verifies FlatFS contents independently. An isolated WinForms build passed cancellation and interrupted directory staging with two independently verified chunks and no root pin. No live write profile or contribution credit.

- Stage 39B adds in-page signed request refresh in Community Storage and a bounded second IPNS hint route for the configured publisher. Preserve the last verified publication on failure. Connect distinguishes clock, freshness and compatibility failures. The single-block pin intent harness remains synthetic and outside the read-only package.

- Stabilize repeated Back clicks in Personal Storage setup. Add the official IPFS Desktop download link and explain that PinHive Connect has no public download yet.

- Keep the last setup step awaiting authorization. Check connection reports this tab’s access. Expanding the guest preview no longer shifts the header and footer.

- Add setup shortcuts, a collapsed guest Storage preview and a separate reconnection message. A verified reading opens the full dashboard in the approved tab. Connect now opens guest browsing directly and distinguishes Desktop detection from identity verification.

- Restore the five-step Personal Storage setup guide and guest summary. Only native approval in the requesting tab unlocks local readings.

- Restore the Stage 10 welcome and guest guidance in the unified read-only app. Show the difference between unavailable node readings and zero counts. Personal checks and browsing remain wallet-free.

- Restore the original Personal Storage rings, metric cards, contribution plan and Resource Protection disclosure for guests and Connect. Use approved pin counts and optional interval averages, clear private readings on disconnect and mark history in seafoam.
- Keep invalid CIDs inline, clear transient workspace notices on navigation and preserve important warnings. Ordinary success and information notices last about three and five seconds respectively.

- Guide first-time users through node verification and separate read-only tab approval. Inspect addresses locally in Connect, distinguish wallet actions, keep refresh in place and label historical evidence across the four workspaces.

- Keep authorized local readings searchable and clearly marked historical after 90 seconds. Disconnect, revocation, expiry, node change or document loss clears the private view. Refresh is explicit and cannot renew the eight-hour grant.
- Separate compact refresh from storage navigation, show recovery actions in all three status popovers and retain sanitized connection-loss diagnostics. Native pinning and public website pairing remain unavailable.
- Show verified local pin counts and repository measurements in PinHive Connect's authorized tab. Sharing individual CIDs or a recent activity sample requires separate native selection.
- Give guests useful Pin, Explore, My Hive and Storage states before node authorization. Keep contribution planning available and preserve verified community publications during discovery failures.
- Restrict Kubo 0.36.0 terminal behavior to isolated tests. Keep exact Kubo qualification and add a source-level Connect test command.

## [0.9.31] - 2026-12-09

- Prepare a same-origin signed preservation checkpoint with exact CID, verifier, sequence and expiry checks. The subsequent approved v0.9.31 artifact includes sequence 2. External audit discovery remains unset.
- Share a rolling browser budget across automatic and manual publication discovery. Add cooldown feedback and authenticated companion limits for expensive observations.
- Preserve the exact custom-domain CNAME during Pages updates and rollbacks. Keep hosting metadata outside the immutable IPFS site.

## [0.9.30] - 2026-12-08

- Add a wallet-free Community Storage dashboard with signed Founding Hive request counts and visible limits for unverified storage metrics.
- Keep local storage and bandwidth controls in Personal. Clarify setup, connection labels, and ways to participate.
- Render the footer version from APP_VERSION and use plain Node stdout for the verified Windows publishing command.
- Place the contribution plan in Node Activity and show its measured percentage. Add a signed request-date chart, a Preserve PinHive panel with a verified build size and pending CID, and an optional keyboard-accessible tour.
- Add offline preservation evidence scoped to the paired node. Compact the contribution plan, correct the two Storage tour steps, add the Settings tooltip, and calculate the public build size in local development.
- Accept manually shared, expiring preservation audits from a separately trusted verifier. Show wallet-free pilot counts with explicit scope and keep Verify Pin local.
- Support automatic discovery from an approved audit source with gateway fallback and a reverified tab cache. Share the resulting verified figures between Community Storage and Explore.
- Add the approved 24-hour signed audit policy, hourly visible discovery, historical pilot measurements, and an operator-owned 12-hour read-only renewal draft workflow.
- Allow an explicit retry five minutes after an incomplete or interrupted sweep. Use a dedicated forced-command SSH key for the Pi check. Signing and publication remain separate operator approvals.
- Verify automatic, wallet-free dashboard statistics locally using the signed two-node audit. The sample covers one 51-byte CID, two copies, and 102 replicated bytes. Local Kubo gateway access is opt-in for development. The production audit source remains disabled.
- Record the Pi's verified systemd restart, the configured Windows renewal schedule awaiting its first verified run, and the completed encrypted backup and isolated recovery checks. The website IPNS identity remains unpublished. A separate physical backup and public release qualification are pending. [Operator verification](QUALITY_AUDIT.md#operator-verification-and-outstanding-checks)

## [0.9.29] - 2026-12-08

- Retain up to 100 sanitized Diagnostics reports through same-tab reloads, with an in-memory fallback. Preserve copy and clear controls, timestamps, counts, and verified-publication fallback reports.
- Check release paths for suspicious private artifacts. Extend Git exclusions for local credentials, keys, recovery material, and diagnostic exports.
- Prepare a local, verified `gh-pages` publishing workflow with a separate linked worktree. Normalize text line endings for cross-platform release reproducibility and exercise the Pages project path with isolated browser tests.

## [0.9.28] - 2026-12-04

- Ship a 128 × 128 transparent PNG for the brand and favicon. Retain the original artwork and provenance in source and keep the prior release available for rollback.
- Clarify contribution planning, advisory bandwidth tracking, repository targets and peer connection thresholds. Keep calculations and node controls unchanged.
- Record the preliminary Raspberry Pi 400 Eco Node experiment and preserve the existing public release gates.

## [0.9.27] - 2026-12-04

- Resolve the High-severity ws advisory with a scoped ethers override to 8.23.0 and regenerate dependency notices.
- Build and verify an allowlisted static read-only distribution with a deterministic SHA-256 manifest and production response policy.
- Keep hosted and paired local capabilities separate. Test the actual static artifact and document HTTPS verification, origin selection, rollback, and staged beta gates.

## [0.9.26] - 2026-12-04

- Reject duplicate JSON fields at signed import, companion and operator API boundaries. Require valid UTF-8 for signed request file imports and preserve exact accepted feed bytes.
- Recheck pairing before returning delayed node and storage observations. Reject ambiguous Ethereum replies and requests that expire while eligibility is being verified.
- Restrict script, resource and connection origins in the static application. Add local frame, referrer and permissions policies and clarify the Content Viewer boundary in Help.
- Add defensive regression coverage, document the security review and release gates, and retain the original publication checkpoint and recovery rules.

## [0.9.25] - 2026-12-04

- Reset transient Pin state on navigation, retain unfinished request work, and resume an outstanding local pin review explicitly.
- Put the clear icon inside the CID field and show brief, accessible feedback on the Pin action after verification.
- Distinguish a recognized offline directory from missing blocks, unsupported files, oversize files, node disconnection and unknown preview failures.
- Adopt monthly data allowance and community eligibility terminology. Document the existing fee, wallet and voluntary preservation boundaries.
- Document the Kubo 0.36.0 encrypted backup and offline recovery procedure, and prioritize the remaining beta checks.

## [0.9.24] - 2026-12-03

- Joined the shared CID input and offline Content Viewer, with Preview beside the input and preservation actions below the viewer.
- Reduced confirmed local pin feedback to a dismissible status with measured size and optional details. Dismissing it keeps the CID and viewer.
- Gave saved publications compact revision cards with full-width details. Separated offline verification from explicitly confirmed republication of the exact snapshot.
- Reviewed authenticated delegated IPNS requirements and kept the original verified checkpoint and existing discovery limits.

## [0.9.23] - 2026-12-03

- Kept the Content Viewer expanded by default and placed local pin results alongside the shared CID and its preview.
- Added compact My Requests actions, moved historical browser balance to Technical details, and emphasized the explicit submission step for a freshly saved request.
- Added New Publication and condensed review and result screens. Publication confirmation, exact exports and separate local and public evidence remain available.
- Made active requests the Explore default and added the displayed verified revision and check time.
- Recorded the partial live IPNS pilot, current gateway observations, and the next independent reader check.

## [0.9.22] - 2026-12-03

- Bundled the exact public Founding Hive checkpoint so an unpaired reader can open it when immutable gateways are unavailable.
- Separated checkpoint recovery from the last successful name check. Trusted publisher checks can reuse saved immutable bytes and skip the body for a matching raw root hint.
- Paused automatic discovery when Explore becomes inactive. Preserved exact-CID, publisher, request and predecessor verification, and kept verified publications visible after failed refreshes.
- Updated public resolver findings, the two-revision verification procedure, and the IPNS key recovery plan.

## [0.9.21] - 2026-12-03

- Added eight expandable Help & How-to Guides in Settings, with shortcuts from Storage and IPFS Desktop settings.
- Added coverage-gated daily and billing-period estimates, a measured budget pace, readable transfer units, and chart time labels. Resource Protection remains advisory.
- Accounting backs off during local outages and resumes with a fresh baseline. Recorded intervals and preferences stay available after reconnecting.
- Documented version-specific resource controls, intermittent operation, and safe verification for metered connections.

## [0.9.20.1] - 2026-11-29

- Node Activity and Resource Protection open when entering Storage. Both can be closed, and background refreshes respect that choice.
- Monthly bandwidth budgets use plain decimal GB in the form and exact bytes in storage. Existing budgets are shown as saved, with an explicit correction option for unusually small amounts.
- The budget card shows the measured remaining allowance or overage. Its ratio and advisories reflect the current budget. The reset-day control explains UTC and short-month behavior.

## [0.9.20] - 2026-11-29

- Added opt-in companion-side bandwidth accounting with exact byte deltas, daily and recurring UTC billing totals, coverage, and five historical views.
- Added wallet-free monthly budget preferences, an advisory budget ring, and persistent threshold state at 50%, 75%, 90%, and 100%.
- Added status-dot colors and a quiet expired-pairing warning. Successful copy actions now highlight the control and announce confirmation without a floating toast.

## [0.9.19] - 2026-11-29

- Added **Storage → Node Activity** with repository and traffic ratios, distinct connected IPFS peers, an explicit object count, and incoming/outgoing rate history.
- Added bounded, authenticated read-only measurements through the local companion. Sampling pauses when the section is closed or the tab is hidden. The graph leaves gaps across failures, pauses, and detected counter resets.
- Documented the boundaries of Kubo accounting, physical disk checks, and future metered operation. Resource Protection shows the current monitoring scope and planned controls.

## [0.9.18] - 2026-11-28

- Distinguished IPNS resolution, transport failures and cooldowns from immutable publication retrieval in Diagnostics. Added retention and recovery events for the configured Founding Hive source.
- Preserved an older locally verified publication when the same browser's trusted subscription advances. Kept the configured IPNS name, publisher wallet and version-1 checkpoint.
- Documented live resolver evidence, the browser verification requirements for signed IPNS records, and the next steps for the existing two-revision pilot.

## [0.9.17] - 2026-11-28

- Covered automatic wallet-free Founding Hive discovery and verified two-revision continuity with isolated fixtures. Signed predecessor feed IDs now match the verified preceding snapshot when supplied.
- Prepared the separately approved live publication and stable IPNS pilot. Documented publisher key custody and the current IPNS resolver limits.
- Moved the Pin workspace's Content Viewer below its main actions and added a compact empty state. Previews remain explicit and use the same bounded offline read.
- Documented the future MOOP resource principle. The existing 1 MOOP rule for community requests and wallet-free local and volunteer workflows remain in effect.

## [0.9.16] - 2026-11-28

- Integrated the same expandable Content Viewer into Pin, Explore, My Pins, My Requests and publication details. Previews start on request, abort when the CID changes and distinguish payload availability from verified pin status.
- Removed the permanent 56 px notification row and restored consistent workspace spacing. Notifications float inside the workspace without moving content or covering primary controls. The skip link appears on keyboard focus.
- Scoped Founding Hive receipt lookups and browser caches to the exact signed request fingerprint. Separated historical browser balance records, current eligibility, and admission in the interface.

## [0.9.15] - 2026-11-28

- Added sequential publication retrieval with authenticated offline reads, public gateway fallback, progress, cancellation and exact-byte plus signature verification.
- Added optional Founding Hive discovery from a configured publisher, IPNS name and trusted checkpoint. Diagnostics now explains service transitions and gateway outcomes.
- Added five publication steps, a persistent verified result, top-of-workspace notifications and a bounded offline Content Viewer for text and JSON.
- Recorded the first successful live publication and independently checked its downloaded file and public gateway response.

## [0.9.14] - 2026-11-27

- Shared the compact card and search toolbar patterns across My Pins and My Requests. Expanded details span the desktop row and follow the selected card on mobile.
- Grouped pin actions and unified the local name editor. My Requests shows signing, submission, publication, and preservation evidence separately and links to contextual JSON tools from Technical details.
- Moved node diagnostics to IPFS Desktop settings and kept the history selector in My Pins. Compact inventory controls distinguish recursive-only compatibility from direct and recursive coverage.

## [0.9.13] - 2026-11-27

- Replaced the secondary My Hive navigation with count cards and a unified library of recorded contributions and existing IPFS pins.
- Added automatic, bounded local inventory on My Pins, page-aware filters, editable browser-local names, and compact pin details.
- Standardized short clipboard toasts and distinguished Publication CIDs from Content CIDs, including in the publication confirmation.

## [0.9.12] - 2026-11-27

- Added Settings → Diagnostics with tab-local, bounded technical reports, clipboard controls, and clearing.
- Added sanitized publication failure details for preparation, node checks, existing pin lookup, write, and readback. Verified the normal raw-CID absence response in isolated tests.
- Returned HTTP 200 for intentional Founding Hive disablement. Kept distinct presentation for malformed or failed responses and retained earlier checked figures.

## [0.9.11] - 2026-11-27

- Reset optional panels and workspace scroll on navigation while keeping drafts, filters, pairing, active work, and required confirmations.
- Preserved the hand-tuned Pin actions, Explore source entry, expanded section colors, and keyboard skip link. Removed obsolete storage allocation markup and retained the contribution ring and metrics.
- Distinguished local service, IPFS Desktop, and Founding Hive connection states. Gateway absence and incomplete local measurements have separate messages.
- Rejected incomplete or ambiguous local DAG measurements. Founding Hive admission continues to use local blocks only. Storage identifies physical disk availability as unverified.

## [0.9.10] - 2026-11-26

- Replaced the reserve slider with a direct contribution plan and a two-color ring. Legacy preferences retain their exact effective contribution.
- Moved manual pinning, JSON import and export, publication recovery, and local storage diagnostics into Settings → Advanced Tools.
- Matched the two main Pin action buttons and kept CID health directly accessible as a secondary action.
- Combined startup prints its site address once the development server and companion are listening. The app explains when the Founding Hive API is missing.

## [0.9.9] - 2026-11-26

- Kept full MOOP verification in the wallet dropdown and added compact eligibility feedback when creating requests.
- Moved signed JSON, feed exports, and manual publication recovery into collapsed Advanced Tools. Kept CID copying and feed discovery directly accessible.
- Brought publisher receipts forward in My Pin Requests, separate from feed membership and local pin checks.
- Moved the storage plan above its controls. Settings links to the same preference editor in Storage.

## [0.9.8] - 2026-11-25

- Redesigned the Living Hive with a decorative honeycomb, four compact measurement tiles, and a reservation bar that emphasizes remaining capacity. Missing community counts remain visibly unverified.
- Added distinct Explore empty states with actions to discover feeds or clear filters.
- Simplified My Pins with contribution tiles, a compact IPFS Desktop status, historical scopes under **Node Details**, and compact pin cards. Existing IPFS Pins displays one page at a time.

## [0.9.7] - 2026-11-25

- Added a Living Hive overview with scoped publisher measurements, a reservation bar, and a labeled stale state.
- Moved publishing to staged **My Publications** and grouped discovery under **Explore → Manage Sources**.
- Added a contribution-plan ring, reserve slider, and explicit zero-allowance state. Kept current pin checks and repository usage separate.
- Simplified community Pin Request cards and documented permanent interface guidelines.

## [0.9.6] - 2026-11-25

- Introduced Pin Request and Pin Request Feed terminology, a wider Explore search, and a visibly separate publication workflow.
- Fixed stale Founding Hive selection feedback, protected source switching from late responses, and added a selected count and known sizes.
- Added history-aware signed publication versions and an advanced recovery path. Preview, cancellation and failed writes leave the verified history in place.
- Added request receipt timestamps and unchanged and failure states. Expanded Existing IPFS Pins by default while preserving inventory pagination and contribution accounting.

## [0.9.5] - 2026-11-25

- Added a dedicated wallet dropdown with current network, address copy, provider switching, and an Etherscan link. Application settings now include the existing storage preferences.
- Corrected CID-first request focus and attached CID and title validation to their respective fields. Covered typed input, clipboard paste, Enter, and workspace navigation.
- Bounded passive IPFS Desktop recovery and browser response parsing. An unpaired requester-only tab probes once and reconnects when requested.
- Verified both local startup modes with isolated Founding Hive configuration and documented a future Raspberry Pi 400 pilot.

## [0.9.4] - 2026-11-24

- Separated verified wallet connection from MOOP eligibility. Added native Brave discovery alongside EIP-6963 and legacy injection, same-tab wallet selection, and passive refresh when returning to the tab.
- Moved **Check MOOP balance** into the verification panel and provided one contextual **Connect wallet** or **Disconnect wallet** control outside it.
- Distinguished **Pin to My Device** from **Request Pin to Hive** and added explicit Founding Hive submission and receipts to the signed result in **Pin**.

## [0.9.3] - 2026-11-23

- Added an opt-in loopback Founding Hive publisher with independent EIP-712 and MOOP checks, verified-size admission, a cumulative per-wallet allowance, and local receipts in My Requests.
- Added a separately bounded publisher ledger and voluntary storage reservations. Unknown-size requests wait for verification. Reservation capacity does not affect request admission.
- Added browser-local signed publisher subscriptions with trusted checkpoints and rollback protection. Operators publish IPNS names manually through Kubo.
- Added **The Hive** overview and a filter for requests without a verified local pin. The overview labels the scope of measurements and keeps independent replica counts unverified.

## [0.9.2] - 2026-11-23

- Simplified wallet and IPFS Desktop connection controls and moved service and node information under **Technical details**.
- Standardized displayed storage sizes on decimal MB and GB, with spelled-out bytes for very small measurements and a separate unknown-size state.
- Used the shared formatter in local requests, feed records, and size notifications. Preserved exact bytes for planning and diagnostics.

## [0.9.1] - 2026-11-23

- Added independent wallet, MOOP, companion, and Kubo status. Wallet discovery supports EIP-6963 and legacy injection. Read-only rechecks avoid repeated authorization prompts.
- Added bounded companion health checks and same-tab pairing restoration across refreshes.
- Added consistent modal dismissal and focus restoration, including safe cancellation of an unapproved publication.
- Replaced the three-column feed tools with one contextual view at a time.
- Added companion API v5 with explicit, exact-byte feed publication and local retention verification. Retained JSON export and manual Kubo publication.

## [0.9.0] - 2026-11-23

- Added optional EIP-712 publisher signatures, sequence numbers, and previous raw snapshot CIDs while preserving v1 feeds and signed requests.
- Added feed sharing from My Requests, exact-byte export, native IPFS links, and a manual Kubo publication procedure.
- Added browser-local immutable subscriptions with publisher wallet selection, last successful gateway check, refresh, removal, and exact-byte file import by CID.
- Updated Explore with counts scoped to discovered requests and the connected Kubo node, requester and CID search, known-size sorting, and grouping for equivalent CIDs.
- Added requester context, a planned capacity estimate, and a return to Explore in the existing wallet-free pin flow.
- Added controlled snapshot discovery tests and documented separate single-node and two-node live procedures.

## [0.8.2] - 2026-11-23

- Replaced the stacked device pin flow with dedicated checking, connection, confirmation, progress, and result views.
- Added **Pin more content** and **View My Pins** to verified results and kept detailed connection controls in Settings.
- Standardized decimal size displays and kept exact size and block counts in technical details.
- Kept the header total scoped to the connected node while browsing older history.
- Recorded the successful live retrieval and offline readback of the 20-byte `hello world` fixture on Kubo 0.36.0.

## [0.8.1] - 2026-11-23

- Added pasted IPFS links with explicit root selection for nested paths while preserving signed CID payloads.
- Checked both CID spellings for equivalent DAG-PB roots and showed existing recursive pins without issuing confirmation.
- Bound confirmations and new history to the local Kubo Peer ID. Kept earlier browser records in a separate unidentified history.
- Added visible pinning phases, paged recursive inventory, local pin labels, and an allocation bar with overage reporting.
- Documented an approval-only independent-provider retrieval test and checked the existing MOOP V10 and V15 pins read-only.

## [0.8.0] - 2026-11-23

- Added a compact application frame with Pin, Explore, My Hive, and Storage workspaces and hash navigation.
- Consolidated local pinning, preservation requests, and CID health around a shared CID. Pairing and pin confirmation stay in Pin.
- Added settings for IPFS Desktop and wallet management and separated confirmed history, existing Kubo roots, and self-reported pins.
- Moved feed management, technical diagnostics, and record actions into expandable sections.

- Added CID health, read-only Kubo metrics, offline DAG measurements, local operator reports, accessible notifications, and `npm run dev`.
- Added a discoverable IPFS Desktop connection action, pairing and retry feedback, and combined site and companion startup for Git Bash.
- Added offline size estimates in pin review, browser-local contribution history, custom storage allowances, and clearer gateway probe diagnoses.

## [0.7.1] - 2026-11-23

- Added read-only pin-type detection, fresh checks that suppress duplicate pins, and a documented controlled local test procedure.

## [0.7.0] - 2026-11-23

- Added an optional paired IPFS Desktop companion for manual recursive pins and local verification, plus safe content links and stricter pasted JSON size handling.

## [0.6.0] - 2026-11-23

- Added verifiable community feeds, wallet-free browsing and personal pin tracking, and read-only IPFS/IPNS feed discovery.

## [0.5.0] - 2026-11-22

- Added gasless EIP-712 pin requests, strict CID parsing, signed JSON import and export, ENS wallet labels, and a local request dashboard that preserves existing drafts and supports manual volunteer pinning.

## [0.3.0] - 2026-11-22

### Added
- Ethereum mainnet wallet verification.
- MOOP V3 ERC-20 contract integration.
- Read-only MOOP balance checking.
- Minimum eligibility requirement of 1 MOOP.
- Wallet account and network change detection.
- Eligibility status displayed in the pinning interface.

### Security
- No token approvals or transfers.
- No gas-consuming transactions.
- No private keys or RPC credentials stored.
- Frontend eligibility is informational only.

### Pending
- Secure server-side or on-chain eligibility enforcement.
- Live CID submission.
- Community pin reporting.
- IPFS replica verification.


## [0.2.0] - 2026-11-22

### Changed
- Replaced the large homepage hero with an application-first workspace.
- Added Request a Pin and Help Pin Content tabs.
- Moved CID submission to the top of the homepage.
- Added a compact network overview sidebar.
- Redesigned the community CID catalog.
- Improved mobile layout and accessibility.
- Corrected stylesheet filename to css/style.css.

### Preserved
- Local CID catalog and search.
- CID copying and removal.
- Browser storage preferences.
- Storage capacity calculator.
- Ethereum wallet connection groundwork.

### Limitations
- CID submissions remain local to the browser.
- MOOP eligibility verification is not active.
- Live IPFS pinning and node monitoring are not connected.
- CID validation is preliminary.


## [0.1.0] - 2026-11-22

### Added
- Initial mobile-first website.
- Dark dashboard design.
- Community CID catalog prototype.
- Browser-based CID storage using localStorage.
- CID search, copy, and removal.
- Volunteer storage preference calculator.
- Ethereum wallet connection groundwork.
- Network overview placeholders.
- IPFS Desktop information.
- Initial project documentation.

### Notes
- PinHive is a temporary working name.
- No live IPFS pinning is enabled.
- No smart contract has been deployed.
- No MOOP token verification is active.
- Network statistics are not connected.
