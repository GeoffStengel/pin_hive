
# PinHive Changelog

All notable project changes are documented here.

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
