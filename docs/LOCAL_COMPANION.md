# Local IPFS Desktop companion

**Scope as of Stage 39A.** This document describes the original terminal service and its historical/test workflows. The current compatibility manifest grants no live terminal read or write profile. Pairing alone cannot enable them. The 30-second terminal recheck below does not apply to native Connect. For the current read-only Windows flow use [Connect development](../connect/DEVELOPMENT.md). Keep existing private state separate.

PinHive is still served as static files. The optional Node.js process listens at `http://127.0.0.1:8787` and talks only to a configured HTTP RPC origin on `127.0.0.1`. The defaults are the site at `http://127.0.0.1:8000` and Kubo at `http://127.0.0.1:5001`. The companion uses the existing node and expects the standard locally accessible Desktop RPC. Custom Kubo RPC authentication is outside this release.

## Startup and pairing

PinHive checks `/health` for API v5 at startup. A paired tab uses bounded recovery on return or during the visible, idle 30-second check. An unpaired tab can recheck explicitly through **Connect IPFS Desktop**. **Connect IPFS Desktop** checks the connection or submits the connection phrase when prompted. **Technical details** offers a manual connection check and shows companion pairing, Kubo availability, version, and Node ID (Kubo Peer ID). The browser checks Kubo through the authenticated `/node` endpoint when it has a token. The header shows **IPFS Desktop connected** only after Kubo responds with a valid Peer ID. Connection feedback distinguishes an unpaired browser, an expired or changed session, and a running connection service whose IPFS Desktop RPC refuses the connection. A stopped service, rejected origin, or browser policy block can surface as the same browser network error. The message explains what the browser could reach and links to setup guidance.

Use the exact configured `http://127.0.0.1:<port>` site address. A website opened via `localhost`, a LAN IP, a hosted domain, or `file:` can still use the manual tools where the page is served correctly. Keeping both services on IPv4 loopback avoids the public-to-local address-space boundary in typical Chromium setups. Managed browser policies can still restrict loopback access. [Chrome local network access](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access) · [Edge local network access](https://learn.microsoft.com/en-us/deployedge/ms-edge-local-network-access)

The startup script requires an interactive Node TTY to hide input. In Windows Git Bash, use `winpty node.exe companion/start.mjs`, optionally with `--dev` to serve the site in the same process. In a terminal where `node -p "Boolean(process.stdin.isTTY)"` returns true, use `npm run companion` or `npm run companion -- --dev`. On Windows, npm runs scripts through `cmd.exe` by default even when invoked from Git Bash. The direct `winpty` command gives Node an interactive terminal when MinTTY needs the bridge. [Git for Windows terminal FAQ](https://gitforwindows.org/faq#some-native-console-programs-dont-work-when-run-from-git-bash) · [Node.js TTY documentation](https://nodejs.org/api/tty.html) · [npm scripts](https://docs.npmjs.com/cli/v10/commands/npm-run-script/)

With `--dev`, the launcher also starts the local website on port 8000 by default. Stop any separate development server using that port before starting it. Open the exact URL printed after the companion is ready. A frontend-only preview or plain `npm run dev` without Founding Hive configuration may show the app while the submission API is unavailable. The companion is a separate connection even when both processes start together. Pair again if prompted after a restart. [Official IPFS Desktop installation](https://docs.ipfs.tech/install/ipfs-desktop/) · [Founding Hive startup](FOUNDING_HIVE.md#start-the-local-service)

Manual commands are under **Settings → Advanced Tools → Manual pinning**. The field there is separate from the Pin workspace's CID and preserves its own unfinished input when Settings closes.

## Authorization and boundaries

The hosted read-only beta cannot pair with the companion. The production artifact omits loopback from its connection policy, and its host policy turns off Local Network Access where supported. The browser's companion client and the launcher also require the exact HTTP IPv4 loopback site. A public site's browser permission grants no pairing authority. A legitimate local request still needs the configured Origin, exact Host, bearer session and relevant confirmation. Public CDN or arbitrary gateway origins have no allowlist entry.

Chromium Local Network Access rules can apply to public HTTPS requests to local targets. Current Chrome and Edge also allow managed or user policy to restrict or deny that access. Pilot the supported standalone local site on real platforms for Stage B. Any future direct hosted pairing calls for a separate browser compatibility and authorization review. Keep the raw Kubo RPC private in every configuration. [Chrome Local Network Access](https://developer.chrome.com/blog/local-network-access) · [Edge Local Network Access](https://learn.microsoft.com/en-us/deployedge/ms-edge-local-network-access) · [Release stages](archive/RELEASE_HISTORY.md#independent-reader-and-beta-stages)

- The listener binds to IPv4 loopback and checks the exact `Host` and configured browser `Origin`. CORS is scoped to that origin, including preflight. The static UI attempts companion calls only from a local `127.0.0.1` site.
- The operator enters a long, unique phrase at the hidden prompt. The server retains its digest in memory and issues a random eight-hour bearer on explicit pairing. A successful pairing replaces the previous server session, including sessions in other browser profiles. Failed attempts are limited to five per minute. The bearer stays in the page's origin-scoped session storage so it can survive a refresh. Some browsers carry session storage over to a duplicate or restored tab. Such a tab inherits the same token, expiry, and server checks. The phrase stays out of storage. A companion restart clears its server session. A rejected token or **Disconnect IPFS Desktop** clears the tab's copy. A temporary disconnect preserves the copy for a recheck. Re-enter a private phrase after restarting and rotate it if exposed.
- Protected routes need the bearer token. Pinning and publication need separate, one-use confirmations bound to the CID, session, and observed Kubo Peer ID. Confirmations expire after two minutes. Keep the local origin under your control. Scripts on that origin can access the tab's bearer.
- Node, pin, and storage observations recheck the session before returning protected data after Kubo responds. A replaced pairing must be established again before reading those details.
- RPC redirects are rejected. JSON requests have a 2 KiB limit, with a 256 KiB limit for the exact feed bytes on the publication preparation route. Kubo responses have a 32 KiB limit, with 256 KiB caps for a full pin-root listing and feed readback. Logs omit pairing credentials and RPC payloads.

## Community snapshots

API v5 adds two fixed routes for feed publication. Preparation validates UTF-8 JSON, the v1 or v2 manifest, every request signature, and any publisher signature. It calculates the raw CID and keeps at most one bounded prepared snapshot in the paired session. Approval submits only its CID and one-use confirmation. The companion checks the session and node again before sending the original bytes to Kubo's fixed `block/put` RPC as a pinned raw SHA-256 block. It checks the returned CID, the local recursive pin, and the hash of the offline block readback on the same Peer ID. A duplicate checks the existing block and pin without another write. A timeout can leave publication uncertain. Retry the same snapshot for verification. Feed publication records remain separate from contribution history for volunteering. [Publication and live test](COMMUNITY_FEED_PROTOCOL.md#publication-and-sharing)

Explore can recover the bundled public Founding Hive checkpoint without pairing. A connected companion can still supply missing immutable bytes through the existing authenticated offline route. Browser name checks are separate from Kubo publication and only update the browser after verification. Reserve live snapshot publication, IPNS updates and key backup for the operator's separately approved procedures. [Two-revision operator checklist](FOUNDING_HIVE.md#operator-checklist-for-the-two-revision-milestone)

## Offline Content Viewer

The optional API v5 capability `localRead: "offline-v1"` advertises two authenticated GET routes. `/publication-bytes?cid=…` retrieves an exact raw SHA-256 block up to 256 KiB. `/content-preview?cid=…` requests at most 16 KiB plus one sentinel byte using Kubo's offline `cat`, and accepts small UTF-8 plain text and JSON. PinHive accepts a file CID or root link, including CIDv0 and CIDv1. Linked path traversal, directory browsing, and remote file previews are deferred.

Both routes accept one validated CID. They preserve exact loopback Host, Origin and session checks and allow one preview or publication read at a time. Each upstream call uses the bounded Kubo read deadline. Missing blocks use the offline block store path and stay unavailable. The companion sends bounded, uncached attachments with MIME sniffing disabled. The viewer writes text using `textContent` and supplies its own metadata. Standalone markup documents and binary input are rejected. Markup appearing inside accepted text or JSON displays as literal text. Previewing issues no pin request. [Kubo offline API](https://github.com/ipfs/kubo/blob/v0.36.0/core/commands/cmdenv/env.go)

The Content Viewer disclosure in Pin opens by default. Use **Preview content** beside the shared CID field to authorize a read. An equivalent spelling of the same root can retain the preview. A different root, a node change, collapsing the viewer or leaving the workspace discards the prior content. The 16 KiB limit applies to preview payload bytes, which are measured separately from the full content DAG.

Kubo 0.36.0 returned an explicit directory error in a one-byte offline `cat` check for the supplied MOOP V15 root. The old companion mapped that rejection and several other failures to the same unavailable message. The current companion maps recognized directory and missing-local-block responses to distinct classifications. Unknown replies and timeouts remain preview failures. Pairing, the offline flag and the preview limit are unchanged.

Pin to My Device keeps the CID and preview during checks. Successful verification briefly changes the action label. The viewer and My Hive retain their node-scoped observations. A new pin still needs explicit confirmation. A return through normal navigation restores the empty Pin view. An outstanding approval can be reopened through **Resume local pin review**. Approved operations continue and report completion even when the initiating view has been cleared.

To verify, start the latest companion through the established local procedure and pair from the printed address. In **Pin**, paste the CID of a small file already on the node and choose **Preview content**. Compare the text, payload size and local pin evidence. Use **Hide preview** or Escape from the viewer to collapse it. Try a missing CID and check **Settings → Diagnostics**. Inspecting cached publication metadata works independently of pairing.

## Publication troubleshooting

The local service reports sanitized failure stages on the existing paired endpoints. Preparation validates the exact snapshot and obtains the node identity. Confirmation checks that same node before and after the targeted offline pin lookup for the prepared raw CID. An already-recursive result requires matching block readback and another identity check. An eligible result can proceed to the explicitly approved write and the same independent verification. A timeout, unfamiliar pin listing, or identity failure still blocks a write when it happens before submission. If the write already ran, a later failure leaves the outcome unverified.

Settings → Diagnostics distinguishes the browser-facing HTTP status from the upstream Kubo status. For example, HTTP 200 can describe a valid operation result whose offline pin lookup failed at Kubo. Reports include stages such as existing-pin, pre-write-node-recheck, write, and written-readback. The Kubo version is the last verified version seen in this tab. The reports leave out raw error text, snapshot contents, CIDs, node IDs, URLs, and credentials. A report can show the RPC and failure class even when Kubo's local reason is unavailable.

### Read-only triage

1. Start the combined local service in Git Bash with `winpty node.exe companion/start.mjs --dev`, then pair with IPFS Desktop at the printed address. Keep the existing browser profile for the saved snapshot.
2. Open **My Hive → Publications**, expand the snapshot, and choose **Verify publication**. Copy its CID from the collapsed or expanded card. The verifier reads at most one exact raw block offline. To check the republishing dialog, choose **Republish** and cancel before confirmation.
3. Enter that exact CID in **Pin → Pin to My Device**. This checks the same targeted pin status without writing until **Confirm pin**. Stop at the confirmation if offered. A result here checks the lookup at that moment. It cannot reproduce a failure limited to the publication approval flow.
4. Open **Settings → Diagnostics**. Expand a report and use **Copy report** if needed. Prepare or pin-check failures may appear here. A failure specifically after publication approval requires either the simulated test below or a separately approved live test.

To reproduce the same publication failure message safely, run `node --test --test-name-pattern "publishes only after explicit confirmation" tests/browser.test.mjs`. The fixture exercises the Settings report after a mocked pin-lookup failure. The companion tests independently check that a genuine lookup failure never reaches `block/put`.

For a separately approved live test, reopen the same snapshot, compare the review CID, and confirm once. If verification fails, copy the report before closing or reloading the tab. Record the stage, Kubo status, and whether the UI reported an unknown outcome. This update reproduced the message with isolated failures. The original Kubo 0.36.0 cause still needs a report from the affected environment.

## Pin semantics

Each status check is a targeted, offline `pin/ls` with `type=all`. It distinguishes an absent pin, a direct pin, an indirect pin under another root, and a recursive pin. Kubo can retain separate CIDv0 and CIDv1 pin keys for the same DAG-PB root. PinHive checks both spellings when the CID supports them. **Already pinned** requires a positive recursive observation. If neither spelling is recursive and a lookup was inconclusive, PinHive stops before the write. The companion checks again just before `pin/add`. [Kubo pin RPC](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-pin-ls)

After Kubo accepts a recursive pin, the companion checks the targeted pin record again. A positive result confirms the record at that moment. A complete on-disk DAG audit and network reachability are separate checks.

The companion accepts one pin at a time. The Pin workspace replaces the entry form with a view for checking, pairing when needed, confirmation, progress, or the result. While a write is active, the status endpoint serves the retrieval and verification phases from memory. The phase carries no download percentage. Kubo receives a two-minute pin deadline, and individual status RPCs have an eight-second deadline. If an interrupted RPC leaves the outcome uncertain, the companion blocks new pins until it can verify the CID on the original node or the operator restarts the companion after ending outstanding Kubo work.

Before confirmation, PinHive asks Kubo for an offline DAG measurement with a capped summary and deadline. Missing local blocks or incomplete statistics leave size unknown. The Founding Hive intake limit applies to requests at that publisher. Manual pinning can exceed the personal contribution plan. Cancelling the review avoids submitting the pin. After submission, a browser disconnect or timeout alone cannot confirm that Kubo stopped. Local verification is independent of feed publication, self-reported pin status, and verified network replicas.

An Explore pin carries the selected title and signed requester into the confirmation view. Its capacity estimate uses the connected Peer ID's measured browser history and reports unmeasured records or unknown content sizes. After the result, **Back to Explore** returns to the originating request. Discovering a feed or finding an existing recursive pin does not add a contribution. A confirmed write records the canonical CID against the observed Peer ID.

## Read-only diagnostics

The paired companion uses offline Kubo `repo/stat` for repository size and `pin/ls` for explicit recursive and direct roots. An equivalent CID is counted once, with recursive taking precedence. **Settings → Advanced Tools → Technical details · local storage** shows a 20-root preview. **My Hive → My Pins** automatically loads up to 20 unique direct and recursive roots per page when the node is verified and My Pins is active. It reuses the latest page during ordinary navigation and refreshes on re-entry after a minute, after a known change, or on request. Failed refreshes keep the last same-node page as stale. Pagination starts over when a revision changes, and old responses from a previous connection are discarded. The 256 KiB response cap applies to each offline Kubo listing. Earlier API v5 companions can still provide recursive-only pages, which are labeled accordingly. The inventory only lists explicit roots. Other roots carry no PinHive contribution record for that node. Repository usage includes the whole repository. [Kubo repository statistics](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-repo-stat)

Repository usage, the reported StorageMax setting, and the path of the repository cannot establish physical capacity. Kubo can mount the blockstore separately from the repository directory. A filesystem query against an assumed path could report the wrong volume. PinHive has no verified volume mapping or physical headroom check, so physical disk availability stays unverified and no disk-space admission rule is applied. [Kubo repository statistics](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-repo-stat) · [Kubo datastore configuration](https://github.com/ipfs/kubo/blob/master/docs/datastores.md#mount) · [Node.js filesystem statistics](https://nodejs.org/docs/latest-v22.x/api/fs.html#fspromisesstatfspath-options)

### Node Activity

Planned contribution storage is a browser preference for volunteer decisions. The separate repository target is Kubo's soft cleanup target. Automatic cleanup also depends on the daemon's garbage-collection settings and eligible cached blocks. Neither reading represents a filesystem quota or reserved disk space. Connected peers are an observation at sample time. Kubo's connection manager thresholds govern trimming and allow the count to exceed the thresholds.

Open **Storage → Node Activity** after pairing with IPFS Desktop. The current API v5 companion advertises `nodeActivity: "read-v1"` at `/health`. If it is missing, restart the companion from the current checkout and pair again as prompted. Existing pinning and preview endpoints keep their previous permissions.

| Reading | Measurement |
| --- | --- |
| Connected IPFS peers | Distinct peer IDs from `swarm/peers`. Multiple connections to the same peer count once. The listing and peer addresses stay within the companion. |
| Incoming and outgoing traffic | One `stats/bw` snapshot with Kubo’s byte counters and its reported current rates. Totals can reset on daemon restart. They have no verified billing period and cover the traffic reported by Kubo’s bandwidth reporter. Use the ISP meter for the full billable total. |
| Repository size and target | Offline size-only `repo/stat` reports `RepoSize` and `StorageMax`. The ring compares those two values when the target is positive. The target is a Kubo setting and has no physical disk enforcement in PinHive. |
| Stored objects | **Count stored objects** explicitly runs the full offline repository query. Kubo’s size-only response can contain a placeholder zero. PinHive ignores it and shows a dash until the full scan returns a count. |
| Uptime and physical free space | Shown as unknown. This connection lacks a verified daemon start timestamp and blockstore volume. |

Rates use decimal kB/s. The bandwidth ring shows the incoming share of the sum of both reported byte counters. It has no ratio when both are zero. Peer, repository, and bandwidth readings are local node measurements. They do not establish volunteer participation, community preservation, or independently retained replicas. [Kubo repository statistics](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-repo-stat) · [Kubo bandwidth statistics](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-stats-bw) · [Kubo swarm peers](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-swarm-peers)

The authenticated GET route accepts a network sample, a size-only repository request, or a full repository request. It uses fixed loopback RPCs, a six-second overall deadline, a 512 KiB peer-list cap, and 32 KiB caps on other RPC replies. The server serializes reads through the existing diagnostics guard, rate-limits samples to one per three seconds and full scans to one per 30 seconds, and cancels its requests when the client disconnects. It checks node identity before and after measurement and rechecks the paired session before returning results.

Node Activity and Resource Protection open under **Storage → Personal**. Either can be closed for the current visit. The browser checks live network activity after 15 seconds between completed measurements while Node Activity is open and the page is visible. It requests the lightweight repository measurement at most once a minute during continuous monitoring. Closing Node Activity pauses both live and historical browser reads. Closing Resource Protection pauses the browser's accounting reads in **Live rates**. A selected historical view still needs accounting reads for its chart. Hiding the page or leaving Personal pauses both, and refreshes leave the disclosures where you set them. Only the explicit object scan counts all stored objects. **Live rates** keeps up to 40 samples across the last 10 minutes in tab memory. Missing samples, detected counter decreases, pauses, and node changes create gaps or clear the live series. **Settings → Diagnostics** reports sanitized failure, stale data, disconnection, and recovery events. [Diagnostic data policy](SECURITY.md#diagnostic-data)

### Bandwidth accounting and advisory budgets

Live rates and accounting use Kubo's aggregate bandwidth reporter. A busy interval can contain routing, peer maintenance and content transfer, and the dashboard does not classify the source. The ISP meter measures the billed scope. PinHive's tracking, suggested rate and alerts do not throttle traffic. The [Eco Node experiment](ROADMAP.md#raspberry-pi-400-eco-node-experiment) records version-specific observations separately.

1. Stop the older PinHive connection service in its Git Bash terminal. From this checkout, start `winpty node.exe companion/start.mjs --dev` and open the printed loopback address. Preserve the launch environment used for the optional Founding Hive. Pair using the hidden terminal phrase.
2. Open **Storage → Node Activity → Resource Protection**. Enable **Count traffic while the local service runs** and save. The first successful sample establishes a baseline. An interval appears after the next compatible observation, normally about one minute later. Close the dashboard or browser to check that the running companion continues accounting.
3. Choose **5 minutes**, **1 hour**, **24 hours**, **7 days**, or **30 days** above the graph. Check the exact scope, incoming and outgoing totals, combined bytes, average over the measured intervals, and coverage. Initial readings are unknown until an interval is measured. Measure from **Live rates** to see the separate Kubo session counters.
4. Optionally set your **Monthly data allowance (GB)** and **Monthly reset day**. One GB is 1,000,000,000 bytes. The form accepts values from one byte (`0.000000001` GB) to 1,000,000 GB, with up to nine decimal places. The tracking period resets at midnight UTC. A shorter month uses its last day when the selected day is unavailable. The ring and remaining allowance use measured traffic. Data usage alerts at 50%, 75%, 90%, and 100% are recorded once per threshold per period. Turning off an option preserves accumulated history. The allowance is an advisory tracking preference and applies no bandwidth limit.

If an unexpectedly small amount was saved, the form displays the exact decimal value and explains it in bytes. For example, `0.000000005` GB is five bytes. To correct an intended 5 GB allowance, pair with the local service, enter `5` under **Monthly data allowance (GB)**, and select **Save bandwidth settings**. Refresh or restart the local service and reconnect to confirm the field still shows `5`. The correction changes your allowance and keeps your traffic history. Existing byte amounts retain their original value.

The sampler reads Kubo's fixed loopback `stats/bw` and node identity once per observation, bracketed by two bounded reads of `process_start_time_seconds` from Kubo's loopback Prometheus endpoint. Only that scalar is used from each scrape. A missing or oversized metric makes accounting unavailable. The sampler uses an eight-second combined deadline and a 1 MiB cap per scrape. An accepted interval requires the same verified node and daemon start, stable wall and monotonic time, and a nondecreasing byte counter. The companion takes a new baseline after a restart or a missed observation. It omits intervals longer than two minutes and those crossing UTC midnight, preserving exact totals within a day or billing period. Clock changes leave a gap. Changing the operating-system timezone leaves UTC boundaries unchanged. Companions managing multiple Kubo repositories should keep a separate ledger per node. This release keeps the history bound to the first observed node and leaves it intact if the endpoint changes nodes. [Kubo bandwidth RPC](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-stats-bw)

Accounting retains up to two hours of detailed intervals and up to 32 days of hourly totals. Period views aggregate the measured intervals or bins fully enclosed by the selected window. Partial bins use isolated marks, and partial coverage is labeled. Budget comparisons use only measured bytes in the matching UTC period. Complete coverage here describes accepted IPFS observations through the last observation. Starlink's billing meter can include additional protocols, overhead, and other devices.

Daily and tracking-period estimates require seven elapsed days in the current period, at least 95% coverage, a matching connected node, and a successful observation within two minutes. The daily estimate applies the observed rate to 24 hours. The period estimate uses the actual period length, including shorter months. The rate shown to stay within the allowance divides the measured remaining allowance by the time until reset. Startup spikes, missing traffic and changes in usage can affect these estimates. Check your own provider's usage meter for your data plan.

When Kubo stops, paired users can still read recorded history and edit preferences through the running companion. Earlier readings become stale and estimates disappear. If there are no observations, traffic remains unknown. Consecutive unavailable observations delay further local samples from one minute up to five minutes. A successful observation restores the normal cadence. A stopped daemon or companion starts a fresh baseline on recovery. There is no backfill across the gap, and startup traffic before that baseline is unmeasured. [Manual pause and recovery check](#manual-metered-recovery-check)

The ignored `.pinhive/bandwidth-v1.json` file is capped at 256 KiB, with a prior validated `.backup`, temporary owner-only files and an exclusive write lock. Replacements are atomic and reject changes from another writer. On Windows, keep the containing folder under your private account ACL. With an invalid primary file, the service reads the valid backup. If both are unreadable, it preserves both and reports an error. After a forced crash, a stale lock may need manual recovery. Stop all PinHive companion processes, back up both files, and inspect the lock before clearing only that lock. The static server excludes these files. No recurring work starts before you enable accounting. The companion does not upload records or change Kubo settings.

### Manual metered recovery check

Use this procedure when you choose to run IPFS Desktop. Allow any local write already in progress to finish. Use an existing pin only for status checks. Keep the Kubo administrative endpoint loopback-only throughout.

1. With IPFS Desktop quit, start only the [PinHive companion](#bandwidth-accounting-and-advisory-budgets) and open its printed local URL. Check **Help**, **Storage**, and **Diagnostics**. Pair if needed. IPFS Desktop should show unavailable. A new accounting ledger has unknown readings. An existing ledger shows retained history, with no new intervals.
2. Start IPFS Desktop manually. If it does not reconnect on the next connection check, choose **Connect IPFS Desktop** in Settings. Confirm the green connection dot and check the Kubo version under **Technical details**. On a default Windows installation a read-only reachability check is `curl.exe --noproxy "*" --fail --max-time 3 -X POST http://127.0.0.1:5001/api/v0/version`. A failure can also indicate a custom endpoint or authorization. [Version RPC](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-version)
3. If accounting is already enabled, record the sampled time and budget locally. Wait for two successful observations. Close the browser tab for at least two normal sampling intervals, reopen it, and check that coverage advanced while the companion was running. If accounting was off, use a disposable ledger or leave this observation for a session with accounting enabled.
4. Use **Quit** from the Windows system tray, including hidden icons. Closing the visible window can leave IPFS running. Leave the companion running. Repeat the version check and check that Node Activity becomes unavailable or stale while old history and the budget stay readable. If the daemon was started in a separate terminal, use its normal interrupt or the locally authorized Kubo shutdown command instead. The macOS menu bar and Linux tray or app menu depend on the desktop environment. [IPFS Desktop guide](https://docs.ipfs.tech/how-to/desktop-app/) · [Kubo shutdown RPC](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-shutdown)
5. Relaunch IPFS Desktop manually and reconnect. The daemon-session totals can reset. Wait for accounting to resume, allowing up to five minutes for the next attempt after repeated failures plus a normal interval. Check for a gap across downtime and verify the budget and existing pin status. Restart only the companion in a separate pass, pair again if required, and verify the same history and absence of backfilled data.
6. If internet service drops separately, confirm Help and saved records remain usable in locally served PinHive or an already loaded tab. Opening a fresh remote page still requires access to its host. A remote lookup can fail while the local node is reachable. Retry the same read-only lookup once connectivity returns. A saved verified publication stays available on a failed refresh. This test needs no publication, IPNS change, pin, unpin, or repository cleanup.

### Content size and contribution evidence

The optional **Measure local size** action uses offline `dag/stat` with an eight-second deadline. Primary views use decimal sizes. Technical details retain exact bytes and blocks. Shared blocks and storage overhead can make a content measurement differ from the physical disk change for a pin. [Kubo DAG statistics](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-dag-stat)

The browser records a contribution after the companion verifies its write on the same Kubo node. History deduplicates by Peer ID and canonical CID. Version 1 records remain visible under **Older records · node unknown**. The migration reads them as a separate group and leaves the original key intact. No Peer ID is inferred from a matching current pin. The planner shows one group at a time. A record is historical. A separate timestamped check represents the latest observation in the tab and is cleared when PinHive detects a disconnected or changed node. The history is limited to 500 entries in this browser origin. Shared blocks can count toward multiple DAGs, which makes the sum unsuitable as an exact disk usage measurement.

Gateway HEAD probes run in the browser. They use fixed HTTPS endpoints, omit credentials, and stop at redirects. A visible HTTP 429 is rate limited. HTTP 404 and 410 indicate that the individual gateway did not provide the content at that time. A generic browser network error is inconclusive because CORS, TLS, and other failures can look alike to fetch. A successful HEAD response confirms headers for the CID at that time. Payload retrieval, routing providers, self-reported pins, and independently verified remote replicas each require their own evidence. Local observations and gateway check history stay in tab memory. Operator report labels are stored locally and remain self-reported. [IPFS gateway specification](https://specs.ipfs.tech/http-gateways/path-gateway/)

A future companion-side gateway probe could bypass browser visibility limits for a deliberate check. Reserve it for an authenticated route taking a validated CID and fixed gateway identifier. Limit it to HTTPS HEAD, omit credentials, reject redirects, cap concurrency and deadlines, and enforce public destination addresses at connection time for both address families. A fixed gateway name alone cannot enforce where a connection goes after DNS resolution. The browser probes cover the current use case without giving the companion outbound gateway access.

### Check inventory capability

1. In the existing browser profile, open **Settings → IPFS Desktop → Technical details** and check **Inventory capability**. API v5 without `pinInventory: "explicit"` uses recursive-only compatibility.
2. If the older service is running, stop it in its terminal. From the current PinHive checkout, start `winpty node.exe companion/start.mjs --dev` in Git Bash and open the printed address. Pair again if prompted.
3. Confirm **Direct and recursive pins advertised** in Technical details. Open **My Hive → My Pins** and wait for automatic loading. Use the refresh icon if needed and open **Inventory coverage** to confirm the search scope.
4. Open the details of a root to see its observed pin type. A node with only recursive roots legitimately shows no direct entries. The inventory lists explicit roots only and deduplicates equivalent CIDs with recursive precedence.

### Community evidence pilot on MSI and Raspberry Pi

The operator verified automatic Kubo startup under systemd after a controlled Pi reboot. The node retained its identity and recursive pins. Both operator-controlled nodes passed recursive pin and exact offline readback checks on the same 51-byte fixture. [Pilot evidence and scope](QUALITY_AUDIT.md#operator-verification-and-outstanding-checks)

On the MSI, pair the local PinHive site, open **Storage → Community**, and check the test CID under **Verify Pin**. The companion reads the offline pin status and, for a recursive pin, attempts a bounded offline DAG measurement. The browser checks only the requested root. Repeat the CID to confirm the unique count stays at one in a fresh evidence session. After a minute without a new check, the pin count and measured bytes expire. A retry refreshes the displayed check time. The recorded-contribution count describes browser-local history for the paired node.

For independent operator readback, run the following on each node in Bash or Git Bash. Set `KUBO` to the installed executable. On the Pi, `KUBO=ipfs` typically works. On the MSI with a default per-user IPFS Desktop install, use `KUBO="$(cygpath -u "$LOCALAPPDATA")/Programs/IPFS Desktop/resources/app.asar.unpacked/node_modules/kubo/kubo/ipfs.exe"`. Use the node's existing loopback API address and stop on any failure. [Kubo offline CLI](https://docs.ipfs.tech/reference/kubo/cli/#ipfs) · [Pin record check](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-pin-ls) · [Raw block read](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-block-get)

```bash
(
  set -euo pipefail
  export MSYS2_ARG_CONV_EXCL='--api='
  CID=bafkreidycgro5yeylomleqkt3b7ybsnoyfbrncw443i3s2f3muodcay4mq
  SHA=7811a2eee0985b98b24153d87f80c9aec143168adce6d1b968bb651c31031c64
  rpc=( "$KUBO" --api=/ip4/127.0.0.1/tcp/5001 --offline --timeout=12s )
  date -u +%FT%TZ
  "$KUBO" version --number
  test "$("${rpc[@]}" pin ls --type=recursive --quiet "$CID")" = "$CID"
  observed=$("${rpc[@]}" block get "$CID" | sha256sum)
  test "${observed%% *}" = "$SHA"
  if [ -n "${AUDIT_ALIAS-}" ]; then
    [[ "$AUDIT_ALIAS" =~ ^[0-9a-f]{32}$ ]]
    bytes=$("${rpc[@]}" block stat "$CID" | awk '$1 == "Size:" { print $2 }')
    [[ "$bytes" =~ ^[1-9][0-9]*$ ]]
    test "$("${rpc[@]}" pin ls --type=recursive --quiet "$CID")" = "$CID"
    printf '{"participant":"%s","cid":"%s","bytes":%s,"observedAt":%s}\n' "$AUDIT_ALIAS" "$CID" "$bytes" "$(date +%s)"
  fi
  printf 'Recursive pin and raw block SHA-256 verified\n'
)
```

The reference SHA-256 is the digest embedded in this raw CID. Each passing read confirms the exact fixture in that node's local blockstore at the recorded time. Compare the two node identities privately and record that both nodes are under the pilot operator's control. A second repository provides another local copy. Independent administration, public discoverability, and continued retention require additional evidence. Keep the Pi's existing service and network settings in place.

For a shareable audit, an independent verifier witnesses these checks on each consenting machine through a trusted console or authenticated session. Before running the block, set `AUDIT_ALIAS` to that host's verifier-assigned 32-character lowercase hex alias. Keep the mapping to the actual node and host private. Use a stable distinct alias for each enrolled node. The optional output is one JSON line for the verifier. [Create and verify a pilot audit](COMMUNITY_FEED_PROTOCOL.md#preservation-audit-pilot)

## Read-only MOOP checks

Pair the local site, enter one of the following CIDs, and choose **Pin to my device**. Expect **Already pinned** and a local size when the supplied MOOP roots are already present. If a confirmation is offered during this read-only check, stop and investigate. For block counts, use **Technical details** in the pin result or **Check CID health → Measure local size**. Public gateway results can vary.

| Content | CID | Expected local DAG |
| --- | --- | --- |
| MOOP V10 CIDv0 | `QmZWmkZfpK4XGRwF6NsnMx8CCE1QEndheLK1Aps36d4Yaz` | 6,650,023 bytes · 342 blocks |
| MOOP V10 CIDv1 | `bafybeifgbbj33m3w7s3rto3pss4bpuekkfqt2h4uzlimrfvi43g2eaucm4` | Same root as V10 CIDv0 |
| MOOP V15 | `bafybeidjxholyins3q4xvbny43x7sniplufxhw2za3qmum7lc6zql4d2u4` | 5,614,110 bytes · 188 blocks |

## Live network retrieval result

On Kubo 0.36.0, an offline block check found the fixture absent and an offline pin check found no pin before the operator approved a PinHive pin. PinHive verified the recursive pin. The receiving node then measured **20 bytes across 1 block** and returned `hello world` using offline `cat`. Read-only rechecks for v0.8.2 reproduced the local measurement, pin result and readback.

| CID form | CID | Independent Kubo pin check after the write |
| --- | --- | --- |
| CIDv0 | `QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o` | No pin key for this spelling |
| CIDv1 | `bafybeicg2rebjoofv4kbyovkw7af3rpiitvnl6i7ckcywaq6xjcxnc2mby` | Recursive |

This establishes network retrieval and local preservation on the receiving node. The provider was outside the controlled test setup. Verifying preservation across two independently controlled nodes remains a separate test. [Kubo pin lookup](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-pin-ls) · [Kubo offline commands](https://docs.ipfs.tech/reference/kubo/cli/)

## Independent network retrieval test

Use a second machine or independently configured Kubo node with a separate repository and Peer ID. Use a trusted private network where possible. Keep both RPC APIs on loopback. This is a write test for one new, non-sensitive fixture and requires deliberate approval at the confirmation step. Record the date, node versions, fixture CID, checksums, and pin history counts.

1. **Prepare the independent provider.** On the provider only, create and pin a new plain-text fixture. Save its CID, SHA-256, and a reachable swarm multiaddress from `ipfs id`. Check the provider's recursive pin. Share only the CID, checksum, and swarm address with the receiving test operator. [Kubo add and pin commands](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-add)

   ```bash
   FIXTURE=$(mktemp)
   printf 'PinHive independent retrieval fixture %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(basename "$FIXTURE")" > "$FIXTURE"
   CID=$(ipfs add --cid-version=1 --raw-leaves=false --pin=true -Q "$FIXTURE")
   ipfs --offline pin ls --type=recursive "$CID"
   sha256sum "$FIXTURE"
   ipfs id
   ```

2. **Establish the receiving baseline.** On the machine running PinHive, use the installed Kubo CLI and point it at IPFS Desktop's local RPC. Set `IPFS` to the executable path if it is outside `PATH`. Enter the received `CID` and `PROVIDER_ADDR` in your test shell. Record V10 and V15's pin states and the history count before the test. For the new fixture, require a definite block-not-found result from the offline block check and a definite unpinned result from the offline pin check. Stop if the fixture is already present or either result is ambiguous. Leave gateway links and content previews unopened until after the test. [Kubo offline CLI and block commands](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-block-stat)

   ```bash
   IPFS=$(command -v ipfs)
   ipfs_local() { MSYS2_ARG_CONV_EXCL='*' "$IPFS" --api=/ip4/127.0.0.1/tcp/5001 "$@"; }
   ipfs_local --offline block stat "$CID"
   ipfs_local --offline pin ls --type=all "$CID"
   ```

3. **Connect and approve the one fixture.** Optionally make a direct swarm connection to the verified provider if its address is reachable. In PinHive, pair the receiving node, select **Pin to my device**, review the exact test root, and approve one recursive pin. Wait for PinHive's verified result. An interrupted or timed-out pin calls for a fresh pin-status check before any retry. [Kubo swarm connect](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-swarm-connect)

   ```bash
   ipfs_local swarm connect "$PROVIDER_ADDR"
   ```

4. **Verify independently.** Use the receiving CLI to confirm a recursive pin. Check V10 and V15 against the baseline and verify that exactly one new PinHive history row was created for the receiving Peer ID. If V10 is already assigned to this node, the count goes from one to two. If V10 is unassigned legacy history, expect one older row and one newly assigned row in separate groups. [Kubo pin ls](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-pin-ls)

   ```bash
   ipfs_local --offline pin ls --type=recursive "$CID"
   ```

5. **Prove local readback.** When you control the provider, stop only the provider or disconnect it from the test network. Use an offline read on the receiving node and compare the checksum with the provider's original SHA-256. Leave all pin records in place. [Kubo cat](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-cat)

   ```bash
   RECEIVED=$(mktemp)
   ipfs_local --offline cat "$CID" > "$RECEIVED" && sha256sum "$RECEIVED"
   ```

An offline-missing root followed by a verified recursive pin and matching offline readback establishes retrieval and local preservation in this controlled test. Public gateway availability is separate. Independently verified remote replicas require a separate check of the remote operators and their stored content.

## First controlled test in Git Bash

Use a new, non-sensitive text fixture named **MOOP V15 — PinHive Test**. Keep IPFS Desktop running, and use its default RPC port below or substitute its actual loopback port. Leave the site and companion running in a separate interactive terminal. To keep the test local, disconnect the machine from internet and other networks before seeding the fixture, while leaving loopback available. An online IPFS node can advertise or serve retained content, including when it reconnects later. The test uses a separate CID and keeps existing pins in place.

### 1. Create the file and compute its CID

Run these commands yourself from Git Bash. The first block creates a unique test directory inside the project and computes the CID with `--only-hash`. This step leaves the Kubo blockstore and pin records untouched. If your IPFS Desktop is installed elsewhere, set `IPFS` to its actual `ipfs.exe`. [Kubo add options](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-add)

```bash
cd ~/Desktop/pin_hive_website/pin_hive
IPFS="$(command -v ipfs || true)"
if [ -z "$IPFS" ]; then
  IPFS="$(cygpath -u "$LOCALAPPDATA")/Programs/IPFS Desktop/resources/app.asar.unpacked/node_modules/kubo/kubo/ipfs.exe"
fi
ipfs_local() { MSYS2_ARG_CONV_EXCL='--api=' "$IPFS" --api=/ip4/127.0.0.1/tcp/5001 "$@"; }

CID=""
if TEST_DIR=$(mktemp -d ./pinhive-test.XXXXXX); then
  TEST_FILE="$TEST_DIR/moop-v15-test.txt"
  printf 'MOOP V15 — PinHive Test\nRun: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$TEST_FILE" &&
    CID=$(ipfs_local --offline add --only-hash --pin=false --cid-version=1 --raw-leaves -Q "$TEST_FILE") &&
    [ -n "$CID" ] &&
    printf '%s\n' "$CID" &&
    ipfs_local --offline pin ls --type=all "$CID"
fi
```

Continue when Kubo reports that this exact CID is unpinned. Stop if it reports any pin or fails to return a clear status.

### 2. Deliberately seed the bytes without pinning

`--only-hash` leaves Kubo without the fixture bytes. The next command writes those bytes into the existing local Kubo blockstore with `--pin=false`. Run it only if you approve that repository change. Stay offline for the controlled test. Confirm that the printed CID still matches `$CID`, and check that it remains unpinned.

```bash
if [ -n "$CID" ] && SEEDED_CID=$(ipfs_local --offline add --pin=false --cid-version=1 --raw-leaves -Q "$TEST_FILE"); then
  printf '%s\n' "$SEEDED_CID"
  if [ "$SEEDED_CID" = "$CID" ]; then
    ipfs_local --offline pin ls --type=all "$CID"
  else
    printf 'CID mismatch. Stop before pinning.\n' >&2
  fi
fi
```

### 3. Approve one pin in PinHive

Use the locally served app and paired companion. Paste `$CID` into **Pin** and select **Pin to my device**. After the companion checks local pin status, review the CID and choose **Confirm pin** only if you approve writing the pin. Wait for **Successfully pinned**, then check again in the app and in the same Git Bash session.

```bash
ipfs_local --offline pin ls --type=all "$CID"
```

Kubo should report that CID as `recursive`. Leave the test pin in place. Review the network exposure of retained test bytes before bringing the node back online.
