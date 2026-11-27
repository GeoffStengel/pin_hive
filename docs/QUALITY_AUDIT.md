# PinHive v0.9.5 quality and security audit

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
