
# PinHive Changelog

All notable project changes are documented here.

## [0.9.31] - 2026-12-09

- Prepare a same-origin signed preservation checkpoint with exact CID, verifier, sequence and expiry checks. The public checkpoint and live audit source remain unset.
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
