# PinHive Development Roadmap

PinHive explores community preservation of IPFS content. Requesters hold at least 1 MOOP on Ethereum mainnet. Volunteers choose what to pin and can participate without a wallet. The project targets three independent replicas per CID and plans to add independent disk headroom checks.

## Delivered through v0.9.10

- [x] Static GitHub Pages-compatible site, local dashboard, volunteer preferences, and capacity calculator.
- [x] Ethereum mainnet wallet checks and read-only verification of at least 1 MOOP.
- [x] Verified ENS display in the wallet panel and header, with address fallback.
- [x] CIDv0 and CIDv1 parsing, review and gasless EIP-712 signing, and local signature verification.
- [x] Signed JSON import and export, draft migration, and manual pinning instructions for IPFS Desktop and Kubo.
- [x] Community feed creation, export, import, per-record verification, and wallet-free request browsing.
- [x] Optional gateway discovery with raw IPFS CID verification and visibly unverified IPNS resolution.
- [x] Copyable pin commands, private volunteer status tracking, and explicit local versus network counts.
- [x] Optional loopback IPFS Desktop companion with pairing, explicit CID confirmation, and local recursive pin verification.
- [x] Read-only local pin classification, duplicate-pin prevention, and reconnect-safe status controls.
- [x] CID health with bounded gateway HEAD probes, paired Kubo storage metrics, optional offline DAG measurement, and locally recorded remote reports.
- [x] Accessible operation notifications and wallet disconnect within the browser tab.
- [x] Compact four-workspace app shell with one CID field, inline pairing, and distinct views for contribution history and existing Kubo roots.
- [x] Share-link input, alias-aware recursive pin checks, node-scoped contribution history, and paged local inventory.
- [x] Honeycomb identity, scoped Living Hive tiles, and compact contribution cards with historical node details.
- [x] Dedicated pin workflow views and consistent decimal storage sizes.
- [x] Optional publisher-signed snapshots, exact-byte exports, and a manual Kubo publication workflow.
- [x] Browser-local CID subscriptions with explicit publisher wallet selection, bounded refresh, and verified file import.
- [x] Explore deduplication, requester search, measured-size sorting, and contextual pin review with planning estimates.
- [x] Independent wallet and local node lifecycle checks, same-tab pairing restoration, and accessible modal dismissal.
- [x] Scoped companion feed publication with explicit approval, raw CID verification, local retention verification, and share actions.
- [x] Plain-language connection and pin status, contextual controls, and consistent decimal storage display.
- [x] Optional local publisher admission, independently checked MOOP and content-size policies, and separate voluntary storage reservations.
- [x] Browser-local subscription to trusted, signed snapshot chains, with manual Kubo IPNS publication and preserved checkpoints on failed updates.
- [x] Scope-labeled Hive overview and a filter for requests without a verified local pin.
- [x] Independent wallet and eligibility status, passive foreground wallet reconciliation, and explicit in-workspace Founding Hive submission and receipts.
- [x] Dedicated wallet dropdown, independent settings, field-specific request validation, bounded IPFS Desktop recovery, and both startup modes covered by isolated tests.
- [x] Source-specific Pin Request publication workflow, browser-local verified version suggestions, request status feedback, and compact Explore and pin inventory refinements.
- [x] Living Hive overview, focused My Publications stages, separate source management, and an interactive storage plan.

The decorative honeycomb may evolve into participant tiles once reliable evidence is available. [Future community reporting](DESIGN_GUIDELINES.md#future-community-reporting)

See [Pin Request Protocol v1](PIN_REQUEST_PROTOCOL.md), [Community Feed Protocol](COMMUNITY_FEED_PROTOCOL.md), [Founding Hive](FOUNDING_HIVE.md), and [Local Companion](LOCAL_COMPANION.md) for verification rules and trust boundaries.

- [x] Consolidated wallet verification, contextual Advanced Tools, evidence-based request progress, and a dashboard-first storage planner.

- [x] Direct contribution plans with exact legacy migration, centralized Settings tools, and combined startup readiness feedback.

## PinHive Connect distribution

Prototype an installer that bundles the existing Node companion and static site, exposes a small native start/pair/stop interface, and opens the verified loopback URL in the default browser. Continue using the installed IPFS Desktop node. A separate node would add another repository and could conflict with Desktop's ports. Keep manual pinning available when Desktop or its local RPC is unavailable.

| Approach | Benefit | Trade-off |
| --- | --- | --- |
| Bundle Node and the companion with a small launcher | Keeps the companion code and terminal-free setup with a familiar browser | Requires per-platform runtime packaging, signing, updates, and a small native interface |
| Node single executable | Bundles the Node runtime and app into a platform-specific binary | Still needs a launcher or pairing interface, asset bundling, target verification, and installer/update integration |
| Electron | Provides a shared GUI toolkit and supported desktop packaging | Adds a Chromium runtime and renderer security and patching work. Built-in updates cover Windows and macOS |

Start with a per-user Windows pilot that bundles the runtime and signs the installer. Evaluate signed MSIX or another signed per-user installer. On macOS, sign with Developer ID and notarize the application or installer. On Linux, prefer signed distribution packages and package-manager updates. Test installation, update, rollback, uninstall, supported desktop and CPU targets, and IPFS Desktop compatibility before publishing. Install updates from a signed release channel and keep signing credentials outside the application. [Node single executable documentation](https://nodejs.org/download/release/latest-v22.x/docs/api/single-executable-applications.html) · [Windows MSIX signing](https://learn.microsoft.com/en-us/windows/msix/package/signing-package-overview) · [Apple notarization](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution/) · [Electron updates](https://www.electronjs.org/docs/latest/api/auto-updater)

Keep the exact loopback Host and Origin checks, short-lived in-memory sessions, and explicit per-CID confirmation. Pair through the installed app with a temporary code displayed on deliberate request. Keep stored credentials out of URLs and evaluate the OS credential store if volunteers later request persistent pairing. Test port collisions and require a compatible local API before presenting the pairing UI.

## Next core milestone for community discovery

Run the approved two-revision subscription test with independent publisher and reader profiles. Test gateways, mirrors, offline recovery, and a publisher host migration. Add verification of signed IPNS records, key binding, expiry, and record sequence to complement the existing signed snapshot chain. Define key recovery and moderation before any public submission pilot. [Live discovery procedures](COMMUNITY_FEED_PROTOCOL.md#live-community-discovery-tests)

| Approach | How discovery works | Main trade-off |
| --- | --- | --- |
| IPFS snapshots with IPNS | Operators pin versioned manifests of signed envelopes and publish an IPNS pointer to the latest snapshot | Portable and independently mirrorable. Operators need a way to discover trusted pointers, retain older snapshots, and handle conflicting indexes. |
| Signed feeds | Independent publishers append signed envelopes to signed, sequence-numbered feeds. Readers subscribe, mirror, and merge them. | Gasless and easy to replicate. Feed discovery, key rotation, moderation, and conflict handling need explicit rules. |
| Optional blockchain event registry | A publisher logs an envelope hash or snapshot CID as an Ethereum event. Indexers rebuild discovery from logs. | Provides a shared, ordered reference. Publishing requires fees, and referenced IPFS data still needs independent retention. |

Define moderation and key-recovery rules before accepting open submissions. Keep CID subscriptions available when moving-address resolution fails. Retain explicit pin confirmation throughout. [IPNS concepts](https://docs.ipfs.tech/concepts/ipns/)

### Operator evidence

Use signed, expiring operator availability records and per-request acceptances. An acceptance is a promise. A completed operator report attests to what the operator says it stored and should include the CID, request ID, operator identity, and time. Mirrors can distribute these envelopes with requests while keeping their separate meanings.

Probe discoverability through delegated routing separately from storage. An independent verifier should challenge a registered operator endpoint and validate returned blocks against the CID, with explicit byte budgets, timestamps, and expiry for results. A partial challenge establishes only the blocks checked at that endpoint. Count independently verified replicas only after designing full-DAG or statistically defined verification and a way to establish operational independence. A shared gateway cache, multiple addresses, or repeated operator claims cannot establish this count. Remote pinning-service credentials and request adapters belong in operator-controlled processes.

## Storage and public readiness

- [x] Verify a live PinHive write for the locally seeded MOOP V10 CID through the independent Kubo pin API.
- [x] Verify live network retrieval, a recursive pin, and offline readback for the 20-byte fixture on the receiving node. [Live test](LOCAL_COMPANION.md#live-network-retrieval-result)
- [ ] Complete the approved independent-provider retrieval test with a fresh, safe CID and offline readback. [Procedure](LOCAL_COMPANION.md#independent-network-retrieval-test)
- [x] Enforce Founding Hive admission and reservation limits using bounded offline DAG measurements and a local request ledger.
- [ ] Design bounded, CID-verified retrieval for remote-only content and a reviewed public intake service separate from private management APIs.
- [ ] Define node-level capacity enforcement before offering hard physical storage quotas. Keep pinning opt-in and automatic pinning deferred.
- [x] Keep the existing local Kubo RPC private and expose only manual pinning and verification through a paired companion.
- [ ] Verify retrieval independently of volunteer reports, use MOOP V15 for read-only validation, and distinguish observed replicas from targets.
- [ ] Test recovery of the registry and frontend from independent mirrors. Evaluate whether to publish the static frontend via IPFS and attach a stable name.
- [ ] Complete security review, privacy and moderation policies, capacity controls, and public launch readiness checks.

## Future Raspberry Pi 400 pilot

Use 64-bit Raspberry Pi OS with Desktop for the first visual pilot. Raspberry Pi OS Lite is suitable for a later headless setup, with fewer desktop components and a separate management workflow. The current IPFS Desktop support table lists Linux x64, so use official Linux ARM64 Kubo and its browser-based Web UI on the Pi. Verify the release checksum and test the exact Kubo version's RPC behavior before moving publisher state. Open the Web UI locally on the Pi and leave Kubo's administrative RPC bound to loopback. [Raspberry Pi OS downloads](https://www.raspberrypi.com/software/operating-systems/) · [IPFS Desktop supported platforms](https://github.com/ipfs/ipfs-desktop#supported-platforms) · [Official Kubo downloads](https://dist.ipfs.tech/#kubo) · [IPFS Web UI](https://github.com/ipfs/ipfs-webui)

1. **Persistent storage.** Use an external USB SSD with a stable mount and enough free space for the operating system, Kubo repository, working space, and backups. Make service startup depend on that mount so a missing drive cannot redirect writes to the system disk. Keep the initial reservation allowance at 1 GB. Compare `ipfs repo stat` with filesystem free space. Content sizes and reservations are logical. Kubo’s `StorageMax` contributes to garbage-collection thresholds and is separate from a hard disk quota. [Kubo garbage collection settings](https://docs.ipfs.tech/how-to/kubo-garbage-collection/)
2. **Operations and recovery.** Start Kubo only after the mount is ready, then start the local publisher and check its private health endpoint. Stop the publisher before stopping Kubo and unmounting the drive. Rehearse a reboot, missing-drive startup, and backup restoration with disposable fixtures. Record pinned roots and verify an offline readback after restore.
3. **Identity and backups.** Back up the private admission ledger and exact snapshots outside the live repository. Keep encrypted backups of the dedicated IPNS key and its publishing state. Retain the Ethereum publisher wallet separately and record the latest feed sequence, raw CID, and IPNS record sequence. Ensure only one publisher writes the namespace during migration. [Publisher migration procedure](COMMUNITY_FEED_PROTOCOL.md#moving-a-publisher-to-a-new-computer)
4. **Starlink reachability.** Default Starlink IPv4 uses CGNAT and blocks unsolicited inbound connections. Test actual IPv4, IPv6 and IPFS peer reachability from an independent network. Any future swarm networking plan is separate from the loopback administration and publisher endpoints. [Starlink IP policy](https://starlink.com/ws/support/article/1192f3ef-2a17-31d9-261a-a59d215629f4)
5. **Independent preservation.** Use two Kubo repositories with different Peer IDs and a disposable, checksummed fixture. Explicitly retain it on the second node, verify its recursive pin and full offline readback, then retest after reboot with the publisher offline. Keep existing founding-node pins through the pilot. Any later retirement requires a separate, explicit operator decision with independent preservation evidence. [Two-node procedure](COMMUNITY_FEED_PROTOCOL.md#separate-two-node-test)

## MOOP reference

| Item | Value |
| --- | --- |
| Network | Ethereum mainnet (chain ID 1) |
| Token | MOOP, 18 decimals |
| Contract | `0x75965be2a4c8ba0e9003a512c1914b71e4101ef0` |
| Minimum at request preparation | 1 MOOP |
| Contract wallet | `0xd406056470a454513946B05980E330AA3822C0cf` (`moop.eth`) |
| Fee recipient reference | `0xc4042DfAbF63F9d32849ca257b1EE1699a21a134` |
| Uniswap V3 pool reference | `0xc7DE0B5E955A58f69e01e45470F5A8DC52eafC43` |
| Explorer | [MOOP on Etherscan](https://etherscan.io/token/0x75965be2a4c8ba0e9003a512c1914b71e4101ef0) |
