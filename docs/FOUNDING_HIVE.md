# Founding Hive

The optional Founding Hive accepts existing [EIP-712 preservation requests](PIN_REQUEST_PROTOCOL.md), checks them independently, and makes accepted records available for a publisher to review. The browser site also works without the service. Readers and volunteers can browse and pin without a wallet. A requester needs an eligible wallet but can sign, submit, and check status without pairing or installing IPFS Desktop. The first implementation is a private loopback pilot on the publisher's machine.

## Start the local service

Start IPFS Desktop on the publisher's computer and leave the Kubo administrative API bound to loopback. Use Node.js 22 or later. From the PinHive directory in Git Bash, set a trusted Ethereum mainnet RPC URL. The hidden prompt keeps a provider key in the URL out of the command history.

```bash
export PINHIVE_FOUNDING_HIVE=1
read -r -s -p 'Ethereum mainnet RPC URL: ' PINHIVE_ETHEREUM_RPC
printf '\n'
export PINHIVE_ETHEREUM_RPC
npm run dev
```

Open `http://127.0.0.1:8000`. For optional confirmed feed publication or manual content pinning from PinHive, use `winpty node.exe companion/start.mjs --dev` in place of `npm run dev`, or start the existing connection service separately. Keep the same browser profile, local origin, and port to keep using saved browser data. [IPFS Desktop connection setup](LOCAL_COMPANION.md)

| Setting | Default and purpose |
| --- | --- |
| `PINHIVE_FOUNDING_HIVE` | Off by default. Set to `1` to enable the loopback endpoints. |
| `PINHIVE_ETHEREUM_RPC` | Required when enabled. An operator-configured HTTPS Ethereum mainnet endpoint, or HTTP on `127.0.0.1`. It receives the wallet address during balance checks. |
| `PINHIVE_KUBO_RPC` | `http://127.0.0.1:5001`. Private loopback connection for offline content measurement. |
| `PINHIVE_HIVE_LEDGER` | `.pinhive/founding-ledger.json` relative to the launch directory. Use a private, backed-up local directory under the operator's account. |
| `PINHIVE_HIVE_INDIVIDUAL_BYTES` | `100000000` (100 MB) per accepted request. |
| `PINHIVE_HIVE_WALLET_BYTES` | `100000000` (100 MB) across active accepted requests per wallet. |
| `PINHIVE_HIVE_DONATION_BYTES` | `1000000000` (1 GB) for separate storage reservations. |
| `PINHIVE_HIVE_METADATA_BYTES` | `2000000` for request ledger metadata. Reservations have a separate 400,000-byte bound. The existing feed limit remains 100 entries and 256 KiB per snapshot. |
| `PINHIVE_HIVE_OPERATOR_TOKEN` | Optional local management credential. If unset, cancellation and reservation management are disabled. Set a random 32-byte value encoded as 64 lowercase hex characters. |

Keep one active writer and retain private backups of the ledger. Files use temporary writes, an exclusive lock, and replacement on success. If a hard interruption leaves a `.lock` file, confirm every writer has stopped and check the saved ledger before removing that lock. Existing browser records and Kubo pins live separately from this ledger.

## Configure automatic publication discovery

The local pilot checkout already contains the operator-verified public IPNS name, signing wallet and raw version-1 Publication CID in `FOUNDING_PUBLICATION_SOURCE` in `js/config.js`. Serve the site and open **Explore** in a fresh profile. Visitors can browse the verified publication without a wallet or IPFS Desktop. The admission ledger and acceptance totals stay separate from the publication. [Checkpoint rules and discovery](COMMUNITY_FEED_PROTOCOL.md#network-discovery-and-trust)

### Operator checklist for the two-revision milestone

#### Read-only preparation

1. Start IPFS Desktop and use the established [local startup](#start-the-local-service). For integrated publishing, start the site with `winpty node.exe companion/start.mjs --dev` in the operator's Git Bash terminal. Use its printed loopback URL and existing operator browser profile. In a second Git Bash terminal in the project directory, check the health endpoints and local Kubo version. Use your actual IPFS Desktop executable path and the printed site port if different. The key list shows public names and identifiers only.

   ```bash
   SITE='http://127.0.0.1:8000'
   IPFS="$(cygpath -u "$LOCALAPPDATA")/Programs/IPFS Desktop/resources/app.asar.unpacked/node_modules/kubo/kubo/ipfs.exe"
   ipfs_local() { MSYS2_ARG_CONV_EXCL='*' "$IPFS" --api=/ip4/127.0.0.1/tcp/5001 "$@"; }
   curl --fail --silent --show-error --max-time 5 -H "Origin: $SITE" http://127.0.0.1:8787/health
   curl --fail --silent --show-error --max-time 5 "$SITE/api/hive"
   ipfs_local version
   ipfs_local key list -l
   git --no-pager diff -- js/config.js
   ```

   Expect API version 5, a Founding Hive overview of `available`, and the dedicated alias `pinhive-founding-hive-pin-requests` paired with the public IPNS name in step 4. The first name reference has already been published. Use the existing dedicated key and version-1 checkpoint configuration.

2. Verify the exact version-1 checkpoint against the configured public Ethereum wallet. The display name **test-pin-request_01** is self-reported. The signed request **test request pin**, for `bafybeicg2rebjoofv4kbyovkw7af3rpiitvnl6i7ckcywaq6xjcxnc2mby`, expires December 2, 2026 at 6:14:22 PM Pacific. After expiration, version 1 remains a valid historical checkpoint and the request appears as expired. Use an active benign request for version 2.

   ```bash
   PUBLISHER_WALLET='0xd406056470a454513946B05980E330AA3822C0cf'
   CHECKPOINT_FILE="$HOME/Desktop/pinhive-test-publication.json"
   CHECKPOINT_CID='bafkreidkdeygq4velv6gdd6h2tktuhdwflrwitbwgkp3obtxt5kb633wia'
   wc -c < "$CHECKPOINT_FILE"
   sha256sum -- "$CHECKPOINT_FILE"
   ```

   Expect 1,409 bytes and SHA-256 `6a19306872a45d7c618fc7d4d53a1c762ae3644c36329fb706779f541f6f7640` for the historical file. Define this verifier once in the same terminal, with Node.js and the installed PinHive dependencies available. For version 1, pass empty predecessor arguments. Save the printed **feedId** for the next version.

   ```bash
   verify_snapshot() {
     local snapshot_path
     snapshot_path="$(cygpath -aw "$1")" || return
     node.exe --input-type=module - "$snapshot_path" "$2" "$PUBLISHER_WALLET" "$3" "$4" "$5" <<'NODE'
   import { readFile } from "node:fs/promises";
   import { feedBlockCid } from "./js/gateway.js";
   import { decodeFeedBytes, normalizePublisherAddress } from "./js/feeds.js";
   import { verifyPublisherSnapshot } from "./js/followed-feed.js";

   const [file, cid, wallet, version, previousCid, previousId] = process.argv.slice(2);
   const bytes = await readFile(file);
   if (await feedBlockCid(bytes) !== cid) throw new Error("Publication CID mismatch");
   const { feed, publisherAddress, entries } = await verifyPublisherSnapshot(
     decodeFeedBytes(bytes), normalizePublisherAddress(wallet));
   if (feed.sequence !== Number(version) || (feed.previousSnapshotCid ?? "") !== previousCid ||
       (feed.previousFeedId ?? "") !== previousId) throw new Error("Unexpected version or predecessor");
   console.log(JSON.stringify({ cid, publisherAddress, sequence: feed.sequence, feedId: feed.feedId,
     requests: entries.map(({ status, envelope }) => ({ status, expiresAt: new Date(envelope.request.expiresAt * 1000).toISOString() }))
   }, null, 2));
   if (version === "2" && !entries.some(({ status }) => status === "verified")) {
     throw new Error("Use a version-2 snapshot with an active request for the pilot");
   }
   NODE
   }
   verify_snapshot "$CHECKPOINT_FILE" "$CHECKPOINT_CID" 1 '' ''
   ```

3. Check the historical pin and compare its complete local bytes without fetching from the network. The existing recursive pin and byte match are sufficient.

   ```bash
   ipfs_local --offline pin ls --type=recursive "$CHECKPOINT_CID"
   set -o pipefail
   ipfs_local --offline block get "$CHECKPOINT_CID" | cmp -- "$CHECKPOINT_FILE" -
   ```

4. Resolve the existing name through local Kubo. Expect `/ipfs/` followed by the version-1 checkpoint. This checks the operator's view of the name. [Kubo name commands](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-name)

   ```bash
   IPNS_NAME='k51qzi5uqu5dhpaqiy0izc2qf8auukucmq16x1r5a1yjfth2g9amq3yv3utyey'
   ipfs_local name resolve --nocache --dht-timeout=10s "$IPNS_NAME"
   ```

5. Open the pilot site's printed address in a fresh browser profile with no wallet extension and no IPFS Desktop pairing. Open **Explore** without entering a CID or importing anything. Check the **Publisher wallet**, **Publication Version** and **Publication CID** under **Manage Sources → Saved publications and subscriptions**. Checkpoint recovery by immutable CID is sufficient to verify version 1. Record the public name-lookup outcome separately, including any cooldown, from **Settings → Diagnostics**. Save the reader profile for steps 8 and 9.

#### Separately approved publication and IPNS operations

6. In the operator browser, use **My Hive → My Publications → Publish Pin Requests** and **Sign as Pin Request Publisher**. Sign version 2 with the same wallet and a visibly different active request. Use **Previous Publication CID** and **Previous Pin Request Feed ID** from version 1. Run the verifier and check the hash before separately approving **Publish Pin Requests to IPFS**. After publication, compare the returned CID and run the offline pin and byte checks. Keep the exact bytes and both publication pins available.

   ```bash
   CHECKPOINT_FEED_ID='REPLACE_WITH_THE_VERIFIED_VERSION_1_FEED_ID'
   SECOND_FILE="$HOME/Downloads/REPLACE_WITH_THE_EXACT_VERSION_2_EXPORT.json"
   SECOND_CID='REPLACE_WITH_THE_REVIEWED_VERSION_2_RAW_CID'
   verify_snapshot "$SECOND_FILE" "$SECOND_CID" 2 "$CHECKPOINT_CID" "$CHECKPOINT_FEED_ID"
   sha256sum -- "$SECOND_FILE"
   ```

   ```bash
   ipfs_local --offline pin ls --type=recursive "$SECOND_CID"
   ipfs_local --offline block get "$SECOND_CID" | cmp -- "$SECOND_FILE" -
   ```

7. After the separate name-update approval, update the existing name and verify that local Kubo resolves it to version 2. Treat the one-minute TTL as a cache hint. Keep the configured checkpoint at version 1 to test continuity.

   ```bash
   ipfs_local name publish --key=pinhive-founding-hive-pin-requests --ttl=1m "/ipfs/$SECOND_CID"
   ipfs_local name resolve --nocache --dht-timeout=10s "$IPNS_NAME"
   ```

#### Read-only verification after the update

8. In the same wallet-free reader profile, select **Check Founding Hive publications**. If the gateway still serves version 1 or rate limits requests, wait for propagation or the reported cooldown before trying again. Verify the new request, version 2, exact CID, and unchanged publisher wallet. Repeat in a second fresh profile, preferably from another network, to observe bootstrap from the original checkpoint to version 2. An expired signed request can remain visible under **All requests** or **Expired**, outside the active count. If the reader stays on version 1, record the public IPNS pilot as incomplete. Importing the exact version-2 bytes separately by CID is a recovery option and supplies evidence for immutable retrieval only.
9. After public discovery reaches version 2, use the reader's DevTools **Network request blocking** to block `https://ipfs.io/ipns/*` in that profile. Select **Check Founding Hive publications** and verify the error and retained version-2 requests and CID. Remove the block and check again. Inspect **Settings → Diagnostics** for resolution, retention and recovery. Simulate rollback in fixtures to keep the live name at version 2.

#### Publisher key recovery

Secure backup and a rehearsed migration remain outstanding operational milestones. Back up the IPNS key and publishing repository state using restricted, encrypted offline storage. Keep Ethereum wallet recovery separately. Record the latest feed CID, snapshot sequence and IPNS record sequence, and retain the full history used by readers. Restore into a controlled standby and check the public identifier before activating it. Keep one writer for the name. Key loss requires a new name and a new trust setup. [Publisher migration procedure](COMMUNITY_FEED_PROTOCOL.md#moving-a-publisher-to-a-new-computer)

## Request and reservation policies

1. In **Pin → Request Pin to Hive**, review the CID, title and wallet and choose **Sign and save**. The saved result offers **Submit to Founding Hive** and **Refresh Request Status**. Submitting uses the existing signature. **My Hive → My Pin Requests** offers the same actions on each signed request card and a fresh receipt lookup after reload. An unchanged response gets a check timestamp. A failed refresh keeps the prior verified receipt within the current tab.
2. The publisher verifies the signature, request domain, expiry, and current balance through its own configured Ethereum mainnet RPC. It independently measures the complete DAG using an offline read from its local IPFS node. Missing blocks, unsupported content, or timeouts leave size unverified. Those requests stay pending, use no allowance, and are excluded from the accepted feed. A requester can retry the same signed request when measurement is possible. The service does not fetch remote content for admission.
3. Only accepted requests count toward a wallet's allowance. For example, 40 MB and 35 MB leave 25 MB. A further 30 MB is rejected. The same signed request is idempotent. A new request for the same root by that wallet is rejected while another is active or pending, even under an equivalent CID spelling. Other wallets can have their own accepted records for the same root. The overview counts that root once. The allowance is scoped to this publisher and wallet address.
4. Expiry or operator cancellation frees wallet allowance. An expired signature cannot be reused. A cancelled signed ID remains cancelled through its original expiry. A renewal needs a fresh signed ID. The policy removes expired records on a subsequent successful submission. Published immutable snapshots cannot be edited. Omit cancelled requests from the next snapshot. The existing snapshot format requires at least one request, so an empty accepted set cannot produce a replacement snapshot. Older snapshots remain valid historical artifacts and display individual expiry.
5. A publisher can reserve measured content once per unique accepted root. Releasing a reservation changes only this ledger. A reservation persists after request expiry or cancellation until the operator releases it. The 1 GB default caps the recorded reservations, and a full reservation list does not stop intake or feed publication. Reservations do not establish a pin or enforce physical disk use. The volunteer uses **Pin to my device** and explicitly confirms any content pin. Logical sizes can include blocks shared between different roots.

**Explore → The Hive** distinguishes the saved-feed and current node checks from timestamped Founding Hive statistics. An accepted request, a reservation, a local pin, and an independent remote copy are separate states. Current local pin evidence applies to the connected node. Independent copies and community-wide storage totals remain unverified.

## Remote measurement boundary

Admission uses Kubo's offline DAG statistics on local blocks. The default measurement deadline is eight seconds and the summarized RPC response is capped at 32 KiB. The service processes one submission at a time. A matching root, a valid logical byte count, and a positive block count are required. The 100 MB per-request and cumulative per-wallet limits apply to complete measured sizes. Equivalent CID representations are deduplicated before measuring. [Kubo DAG statistics](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-dag-stat)

Online DAG traversal lacks enforceable byte and block budgets in this interface. A bounded JSON response or an aborted HTTP request cannot cap how many blocks Kubo fetches or caches in its blockstore. Remote-only and incomplete measurements stay pending. The active node receives no admission retrieval or pin write.

The next milestone is an isolated verifier using a disposable staging store and hard filesystem headroom, disk, and memory controls. Verify a bounded block stream against the requested CID, allow only supported codecs, check every block and its links, deduplicate blocks, and enforce per-block, total-byte, block-count, wall-clock, and concurrency limits. Reject incomplete, oversized, and malformed DAGs. Keep the active Kubo repository out of the measurement path. Offer a separate explicitly approved import or pin if that workflow is added later.

## Local operator endpoints

The development server accepts the exact loopback Host and checks the Origin on writes. When disabled, its overview responds with HTTP 200 and the explicit status below. The browser still recognizes the older HTTP 404 disablement marker. Frontend-only hosts and genuine service failures have separate feedback. Earlier verified figures remain visible with their original check time. There is no CORS allowance. Signed submission bodies, rates, concurrent operations, and upstream calls are bounded. Browser input cannot choose either RPC destination. These routes share no pairing token or pin permissions with the existing IPFS Desktop connection.

```json
{"enabled":false,"status":"disabled","code":"founding-hive-disabled"}
```

Invalid routes and unauthorized operations still return HTTP errors. Invalid or failed overview responses can be inspected in Settings → Diagnostics.

| Method and path | Purpose |
| --- | --- |
| `GET /api/hive` | Publisher overview with a check time, logical sizes, and reservations. |
| `GET /api/hive/requests?wallet=ADDRESS` | Current allowance for an address. PinHive adds `&id=REQUEST_ID&fingerprint=SIGNED_DIGEST` for an exact signed-request receipt. Older ID-only queries remain available for compatibility. |
| `POST /api/hive/requests` | Submit the original signed JSON envelope. |
| `GET /api/hive/feed` | Accepted and active signed requests as an unsigned snapshot for review. An empty result returns HTTP 204. |
| `POST /api/hive/manage` | Optional bearer-authenticated operator action. Send `{"action":"cancel","value":"REQUEST_ID"}`, `{"action":"reserve","value":"CID"}`, or `{"action":"release","value":"CID"}`. |

To enable management for a local session, generate a token in the same Git Bash shell before starting the service. Keep it in the shell environment rather than typing it into the browser. In a shell with the same token and site origin, the following command uses the token without displaying it or placing it in the command arguments. Replace the example CID and select the desired verb. `reserve` and `release` operate on records only.

```bash
export PINHIVE_HIVE_OPERATOR_TOKEN="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
node.exe -e '
  const [action, value] = process.argv.slice(1);
  const origin = "http://127.0.0.1:8000";
  fetch(`${origin}/api/hive/manage`, {
    method: "POST",
    headers: { origin, "content-type": "application/json", authorization: `Bearer ${process.env.PINHIVE_HIVE_OPERATOR_TOKEN}` },
    body: JSON.stringify({ action, value })
  }).then(async (response) => {
    console.log(response.status, await response.text());
    if (!response.ok) process.exitCode = 1;
  }).catch((error) => { console.error(error.message); process.exitCode = 1; });
' reserve 'REPLACE_WITH_AN_ACCEPTED_CID'
```

In **My Hive → My Publications → Publish Pin Requests**, choose **Founding Hive accepted Pin Requests**. Select the requests and continue to the publisher step. Enter a publisher name and optionally sign and preview. A preview has no effect on the ledger or content. Use **Publish Pin Requests to IPFS** and **Confirm publication** to verify retention of the feed. [Stable names, publication, and publisher migration](COMMUNITY_FEED_PROTOCOL.md#stable-publisher-names)

## Local pilot and next infrastructure

1. Use a benign fixture already fully available on the publisher's local node. Open a requester profile with an eligible wallet and leave IPFS Desktop disconnected in PinHive. Review its allowance, sign, and submit. Check its receipt and the publisher overview.
2. Submit a valid CID that is missing locally, such as a controlled fixture on a separate test node. Its receipt should be pending and its size should not count against the allowance. Refresh **The Hive** and confirm that the accepted snapshot omits it.
3. Review the accepted-record list without publishing. Use a wallet-free reader profile for the feed and volunteer controls. Continue to the separate [live discovery procedure](COMMUNITY_FEED_PROTOCOL.md#two-revision-publisher-subscription) only when ready to publish public test snapshots and change a dedicated test name.

Public intake needs a separately reviewed service with HTTPS, abuse and moderation controls, an allowance and storage policy per publisher, and bounded verified retrieval for remote-only DAG measurements. An independent replica protocol needs its own evidence and verification service. The local pilot establishes neither public availability nor hard filesystem quotas.

The future Raspberry Pi 400 pilot covers visual management, storage, backups, and independent readback. [Raspberry Pi 400 milestone](ROADMAP.md#future-raspberry-pi-400-pilot)
