# Local IPFS Desktop companion

PinHive is still served as static files. The optional Node.js process listens at `http://127.0.0.1:8787` and talks only to a configured HTTP RPC origin on `127.0.0.1`. The defaults are the site at `http://127.0.0.1:8000` and Kubo at `http://127.0.0.1:5001`. The companion uses the existing node and expects the standard locally accessible Desktop RPC. Custom Kubo RPC authentication is outside this release.

## Startup and pairing

PinHive checks `/health` for API v5 at startup. A paired tab uses bounded recovery on return or during the visible, idle 30-second check. An unpaired tab can recheck explicitly through **Connect IPFS Desktop**. **Connect IPFS Desktop** checks the connection or submits the connection phrase when prompted. **Technical details** offers a manual connection check and shows companion pairing, Kubo availability, version, and Node ID (Kubo Peer ID). The browser checks Kubo through the authenticated `/node` endpoint when it has a token. The header shows **IPFS Desktop connected** only after Kubo responds with a valid Peer ID. A stopped service, rejected origin, or browser policy block can surface as the same browser network error.

Use the exact configured `http://127.0.0.1:<port>` site address. A website opened via `localhost`, a LAN IP, a hosted domain, or `file:` can still use the manual tools where the page is served correctly. Keeping both services on IPv4 loopback avoids the public-to-local address-space boundary in typical Chromium setups. Managed browser policies can still restrict loopback access. [Chrome local network access](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access) · [Edge local network access](https://learn.microsoft.com/en-us/deployedge/ms-edge-local-network-access)

The startup script requires an interactive Node TTY to hide input. In Windows Git Bash, use `winpty node.exe companion/start.mjs`, optionally with `--dev` to serve the site in the same process. In a terminal where `node -p "Boolean(process.stdin.isTTY)"` returns true, use `npm run companion` or `npm run companion -- --dev`. On Windows, npm runs scripts through `cmd.exe` by default even when invoked from Git Bash. The direct `winpty` command gives Node an interactive terminal when MinTTY needs the bridge. [Git for Windows terminal FAQ](https://gitforwindows.org/faq#some-native-console-programs-dont-work-when-run-from-git-bash) · [Node.js TTY documentation](https://nodejs.org/api/tty.html) · [npm scripts](https://docs.npmjs.com/cli/v10/commands/npm-run-script/)

With `--dev`, wait for the companion listening message and open the exact URL printed below it. A frontend-only preview or plain `npm run dev` without Founding Hive configuration may show the app while the submission API is unavailable. The companion is a separate connection even when both processes start together. If the browser already had a session before the companion restarted, use the connection controls to pair again when prompted. [Founding Hive startup](FOUNDING_HIVE.md#start-the-local-service)

Manual commands are under **Settings → Advanced Tools → Manual pinning**. The field there is separate from the Pin workspace's CID and preserves its own unfinished input when Settings closes.

## Authorization and boundaries

- The listener binds to IPv4 loopback and checks the exact `Host` and configured browser `Origin`. CORS is scoped to that origin, including preflight. The static UI attempts companion calls only from a local `127.0.0.1` site.
- The operator enters a long, unique phrase at the hidden prompt. The server retains its digest in memory and issues a random eight-hour bearer on explicit pairing. A successful pairing replaces the previous server session, including sessions in other browser profiles. Failed attempts are limited to five per minute. The bearer stays in the page's origin-scoped session storage so it can survive a refresh. Some browsers carry session storage over to a duplicate or restored tab. Such a tab inherits the same token, expiry, and server checks. The phrase stays out of storage. A companion restart clears its server session. A rejected token or **Disconnect IPFS Desktop** clears the tab's copy. A temporary disconnect preserves the copy for a recheck. Re-enter a private phrase after restarting and rotate it if exposed.
- Protected routes need the bearer token. Pinning and publication need separate, one-use confirmations bound to the CID, session, and observed Kubo Peer ID. Confirmations expire after two minutes. Keep the local origin under your control. Scripts on that origin can access the tab's bearer.
- RPC redirects are rejected. JSON requests have a 2 KiB limit, with a 256 KiB limit for the exact feed bytes on the publication preparation route. Kubo responses have a 32 KiB limit, with 256 KiB caps for a full pin-root listing and feed readback. Logs omit pairing credentials and RPC payloads.

## Community snapshots

API v5 adds two fixed routes for feed publication. Preparation validates UTF-8 JSON, the v1 or v2 manifest, every request signature, and any publisher signature. It calculates the raw CID and keeps at most one bounded prepared snapshot in the paired session. Approval submits only its CID and one-use confirmation. The companion checks the session and node again before sending the original bytes to Kubo's fixed `block/put` RPC as a pinned raw SHA-256 block. It checks the returned CID, the local recursive pin, and the hash of the offline block readback on the same Peer ID. A duplicate checks the existing block and pin without another write. A timeout can leave publication uncertain. Retry the same snapshot for verification. Feed publication records remain separate from contribution history for volunteering. [Publication and live test](COMMUNITY_FEED_PROTOCOL.md#publication-and-sharing)

## Pin semantics

Each status check is a targeted, offline `pin/ls` with `type=all`. It distinguishes an absent pin, a direct pin, an indirect pin under another root, and a recursive pin. Kubo can retain separate CIDv0 and CIDv1 pin keys for the same DAG-PB root. PinHive checks both spellings when the CID supports them. **Already pinned** requires a positive recursive observation. If neither spelling is recursive and a lookup was inconclusive, PinHive stops before the write. The companion checks again just before `pin/add`. [Kubo pin RPC](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-pin-ls)

After Kubo accepts a recursive pin, the companion checks the targeted pin record again. A positive result confirms the record at that moment. A complete on-disk DAG audit and network reachability are separate checks.

The companion accepts one pin at a time. The Pin workspace replaces the entry form with a view for checking, pairing when needed, confirmation, progress, or the result. While a write is active, the status endpoint serves the retrieval and verification phases from memory. The phase carries no download percentage. Kubo receives a two-minute pin deadline, and individual status RPCs have an eight-second deadline. If an interrupted RPC leaves the outcome uncertain, the companion blocks new pins until it can verify the CID on the original node or the operator restarts the companion after ending outstanding Kubo work.

Before confirmation, PinHive asks Kubo for a bounded, offline DAG measurement. A missing local block leaves the size unknown. The proposed 100 MB policy and planner allowance are unenforced. Cancelling the review avoids submitting the pin. After submission, a browser disconnect or timeout alone cannot confirm that Kubo stopped. Local verification is independent of feed publication, self-reported pin status, and verified network replicas.

An Explore pin carries the selected title and signed requester into the confirmation view. Its capacity estimate uses the connected Peer ID's measured browser history and reports unmeasured records or unknown content sizes. After the result, **Back to Explore** returns to the originating request. Discovering a feed or finding an existing recursive pin does not add a contribution. A confirmed write records the canonical CID against the observed Peer ID.

## Read-only diagnostics

The paired companion uses offline Kubo `repo/stat` for repository size and `pin/ls` for explicit recursive and direct roots. An equivalent CID is counted once, with recursive taking precedence. **Settings → Advanced Tools → Technical details · local storage** shows a 20-root preview. **My Hive → My Pins** can load 20 recursive roots at a time from Kubo's bounded list. PinHive restarts pagination if the node or root set changes. The 256 KiB RPC response limit still applies. Visible inventory rows have no matching node-specific history record, so their origin is unknown. Repository usage includes the whole repository. [Kubo repository statistics](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-repo-stat)

The optional **Measure local size** action uses offline `dag/stat` with an eight-second deadline. Primary views use decimal sizes. Technical details retain exact bytes and blocks. Shared blocks and storage overhead can make a content measurement differ from the physical disk change for a pin. [Kubo DAG statistics](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-dag-stat)

The browser records a contribution after the companion verifies its write on the same Kubo node. History deduplicates by Peer ID and canonical CID. Version 1 records remain visible under **Older records · node unknown**. The migration reads them as a separate group and leaves the original key intact. No Peer ID is inferred from a matching current pin. The planner shows one group at a time. A record is historical. A separate timestamped check represents the latest observation in the tab and is cleared when PinHive detects a disconnected or changed node. The history is limited to 500 entries in this browser origin. Shared blocks can count toward multiple DAGs, which makes the sum unsuitable as an exact disk usage measurement.

Gateway HEAD probes run in the browser. They use fixed HTTPS endpoints, omit credentials, and stop at redirects. A visible HTTP 429 is rate limited. A generic browser network error is inconclusive because CORS, TLS, and other failures can look alike to fetch. A successful HEAD response confirms headers for the CID at that time. Payload retrieval, routing providers, self-reported pins, and independently verified remote replicas each require their own evidence. Local observations and gateway check history stay in tab memory. Operator report labels are stored locally and remain self-reported. [IPFS gateway specification](https://specs.ipfs.tech/http-gateways/path-gateway/)

A future companion-side gateway probe could bypass browser visibility limits for a deliberate check. Reserve it for an authenticated route taking a validated CID and fixed gateway identifier. Limit it to HTTPS HEAD, omit credentials, reject redirects, cap concurrency and deadlines, and enforce public destination addresses at connection time for both address families. A fixed gateway name alone cannot enforce where a connection goes after DNS resolution. The browser probes cover the current use case without giving the companion outbound gateway access.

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
