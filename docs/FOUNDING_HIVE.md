# Founding Hive

The optional Founding Hive accepts existing [EIP-712 preservation requests](PIN_REQUEST_PROTOCOL.md), checks them independently, and makes accepted records available for a publisher to review. The browser site also works without the service. Browsing and voluntary contributions remain wallet-free. Personal pinning through PinHive follows [MOOP Access](SECURITY.md#moop-access). A requester needs an eligible wallet but can sign, submit, and check status without pairing or installing IPFS Desktop. The first implementation is a private loopback pilot on the publisher's machine.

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

### Interrupted ledger writes

Run one publisher against a private local directory with one host and one process ID namespace. Do not share the directory between machines or containers. Keep independent private backups. Stop older publishers before upgrading. The ledger format and startup command are unchanged.

Each write claims an exclusive `.lock` directory. Its unique child identifies the host fingerprint, process ID and a random ownership generation. The writer checks the committed bytes under the lock, flushes a new private temporary file, checks ownership again and renames the file into place. The next write may reclaim only the exact generation whose local process is confirmed absent by a [zero-signal process probe](https://nodejs.org/docs/latest-v22.x/api/process.html#processkillpid-signal). A second contender must still win an exclusive claim. Age never authorizes removal.

If the service reports a busy ledger, stop and identify every publisher before intervening. An active or reused process ID, uncertain process access, foreign host, malformed or empty directory, or an old empty lock file blocks automatic recovery. An interruption while establishing or removing the marker can leave an ambiguous directory. Preserve the ledger, lock and temporary files privately. Compare the committed ledger against trusted backups and reconcile the last request or reservation. Only the operator should retire an unresolved lock after independently confirming all writers have stopped and verifying the committed data. Never promote partial temporary bytes or reset the ledger to recover availability. Restart a stale publisher and check the previous decision before resubmitting. This protocol assumes cooperative local writers and does not protect against same-account tampering, disk rollback or all power failures.

### Local admission under load

At 100 active requests the publisher returns HTTP 507 before performing another eligibility lookup or size measurement. This also defers checks for pending submissions while full. Existing accepted or cancelled submissions still report their prior decisions. A busy request endpoint returns HTTP 429 with a bounded Retry-After hint. Status lookup remains available. Do not automatically resend a submission after a timeout. Check the exact wallet, request ID and fingerprint first.

The local snapshot endpoint may reuse one verified result within the same creation second. Ledger changes discard it. An expiry or ledger change during generation requires a fresh check. No cached result supplies wallet eligibility or preservation evidence.

## Configure automatic publication discovery

The pilot checkout contains the operator-verified public IPNS name, signing wallet and raw version-1 Publication CID in `FOUNDING_PUBLICATION_SOURCE` in `js/config.js`. Explore can recover the exact original bytes from a bundled public copy before checking the name. A fresh profile can browse without a wallet or IPFS Desktop. Recovery establishes the checkpoint. Independent discovery of a subsequent live revision is still outstanding. The admission ledger and acceptance totals stay separate from the publication. [Checkpoint rules and discovery](COMMUNITY_FEED_PROTOCOL.md#network-discovery-and-trust)

### Operator checklist for the two-revision milestone

#### Recorded live progress

The operator reports nine of twelve checks complete. A wallet-free reader recovered the original checkpoint. The operator signed a fresh MOOP-eligible request, the Founding Hive admitted its verified 20-byte content, and the exact signed version-two snapshot passed CID, SHA-256, signature, sequence and predecessor checks. The operator recursively pinned its 1,611 bytes, updated the existing name and resolved version two through local Kubo.

| Evidence | Value |
| --- | --- |
| Original checkpoint | `bafkreidkdeygq4velv6gdd6h2tktuhdwflrwitbwgkp3obtxt5kb633wia` |
| Revision two | `bafkreifnr3f4fvbqmbot5gpaycxx5rjtvjw75bbf67is2vpmgaa2dxngd4` |
| Revision two SHA-256 | `ad8ecbc2d430605d3e99e0c0af7ec533aa6dfe8425f7d12d55ec3001a1dda61f` |
| Request title | PinHive Community Discovery Test 02 |

A prior missing-block read happened before confirmed publication. The later local verification passed. The independent public name lookup, automatic advancement and live retention of version two during a reader outage remain pending. The existing public name, publisher wallet and bundled version-one checkpoint are still used. Resume at step 9 for the remaining reader checks. Earlier write steps are retained as the pilot record and for separately authorized use.

#### Read-only preparation

1. Start IPFS Desktop and use the established [local startup](#start-the-local-service). For integrated publishing, start the site with `winpty node.exe companion/start.mjs --dev` in the operator's Git Bash terminal. Use its printed loopback URL and existing operator browser profile. In a second Git Bash terminal in the project directory, check the health endpoints and local Kubo version. Use your actual IPFS Desktop executable path and the printed site port if different. The key list shows public names and identifiers only.

   ```bash
   SITE='http://127.0.0.1:8000'
   IPFS="$(cygpath -u "$LOCALAPPDATA")/Programs/IPFS Desktop/resources/app.asar.unpacked/node_modules/kubo/kubo/ipfs.exe"
   ipfs_local() { MSYS2_ARG_CONV_EXCL='*' "$IPFS" --api=/ip4/127.0.0.1/tcp/5001 "$@"; }
   curl --noproxy '*' --fail --silent --show-error --max-time 5 -H "Origin: $SITE" http://127.0.0.1:8787/health
   curl --noproxy '*' --fail --silent --show-error --max-time 5 "$SITE/api/hive"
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

4. Resolve the existing name through local Kubo. The initial pilot expected version 1. At the recorded current state, expect `/ipfs/` followed by the revision-two CID. This checks the operator's view of the name. [Kubo name commands](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-name)

   ```bash
   IPNS_NAME='k51qzi5uqu5dhpaqiy0izc2qf8auukucmq16x1r5a1yjfth2g9amq3yv3utyey'
   ipfs_local --timeout=15s name resolve --nocache --dht-timeout=10s "$IPNS_NAME"
   ```

5. Open the pilot site's printed address in a fresh browser profile with no wallet extension and no IPFS Desktop pairing. Open **Explore** without entering a CID or importing anything. Check the **Publisher wallet**, **Publication Version** and **Publication CID** under **Manage Sources → Saved publications and subscriptions**. The bundled checkpoint or an exact immutable retrieval can verify version 1. Record the public name-lookup outcome separately, including any cooldown, from **Settings → Diagnostics**. Keep this reader profile for the post-update check.

#### Separately approved publication and IPNS operations

6. With explicit approval to create a live signed request, use **Pin → Request Pin to Hive** with a benign CID whose complete blocks are already on the operator node. Use an eligible wallet with at least 1 MOOP. Review the new request ID and expiry before **Sign and save**. With separate approval to write to the live ledger, choose **Submit to Founding Hive** and verify its **Accepted** receipt. A pending size check is insufficient.
7. In the operator browser, open **My Hive → Publications → New Publication** and choose **Founding Hive accepted Pin Requests** as the source. Select the new accepted request. Use **Sign as Pin Request Publisher** with the trusted wallet, version 2, **Previous Publication CID** and **Previous Pin Request Feed ID** from version 1. With operator authorization, sign and export the exact snapshot for independent review. Run the verifier and match the hash and CID before the separate snapshot publication approval. Only after that approval choose **Publish Pin Requests to IPFS** and confirm the reviewed CID. Compare the returned CID and run the offline checks. Keep the exact bytes and both publication pins available.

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

8. After the separate name-update approval, update the existing name and verify that local Kubo resolves it to version 2. Treat the one-minute TTL as a cache hint. Keep the configured checkpoint at version 1 to test continuity.

   ```bash
   ipfs_local name publish --key=pinhive-founding-hive-pin-requests --ttl=1m "/ipfs/$SECOND_CID"
   ipfs_local --timeout=15s name resolve --nocache --dht-timeout=10s "$IPNS_NAME"
   ```

#### Read-only verification after the update

9. In the original wallet-free reader profile, select **Check Founding Hive publications**. Verify the new request, version 2, exact CID, and trusted publisher. On a genuinely independent network, open the same build in a fresh unpaired profile and navigate to **Explore**. To test without deploying, use `npm run dev` on that reader's copy and open its printed loopback URL with the Founding Hive service disabled. Let the automatic check run without entering a CID or importing a file. Record whether the reader advances from version 1 to the exact version 2, the name lookup result, and the time. An expired signed request can remain visible under **All requests** or **Expired**, outside the active count. If version 2 cannot be discovered publicly, record the pilot as incomplete. Immutable recovery of version 2 is separate evidence.
10. After discovery reaches version 2, use that reader's DevTools **Network request blocking** to block `https://ipfs.io/ipns/*`. Select **Check Founding Hive publications** and verify the retained version and exact CID. Remove the block after any applicable cooldown and check again. Inspect **Settings → Diagnostics** for resolution, retention and recovery. Use isolated fixtures to replay version 1 and confirm that the verified version 2 stays selected. Leave the live name at version 2.

   On the independent network, a single bounded Git Bash header check can record HTTP status and visible cache or rate-limit headers. Inspect browser Diagnostics separately for browser access and verification. Honor any Retry-After value before retrying. If testing the documented delegated endpoint, request the raw-record media type, cap the body at 10 KiB and require a reviewed record validator before trusting the response. Successful transport alone leaves name resolution unverified. [Resolver requirements](COMMUNITY_FEED_PROTOCOL.md#resolver-compatibility)

   ```bash
   IPNS_NAME='k51qzi5uqu5dhpaqiy0izc2qf8auukucmq16x1r5a1yjfth2g9amq3yv3utyey'
   curl --silent --show-error --connect-timeout 4 --max-time 12 --head "https://ipfs.io/ipns/$IPNS_NAME"
   ```

#### Publisher key recovery

The operator completed and verified the encrypted Founding Hive publisher backup and an isolated recovery rehearsal. Recovery state and ledger snapshots were also encrypted and verified. A separate physical backup and end-to-end service recovery remain pending. The Kubo libp2p protobuf export is cleartext until it is protected by an encrypted volume or container. Future backup runs, migration, and live IPNS updates remain operator-controlled. [Kubo CLI](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-key-export) · [Recorded recovery evidence](QUALITY_AUDIT.md#operator-verification-and-outstanding-checks)

**Prepare privately.** Use an operator-controlled encrypted removable volume or encrypted container with restricted Windows permissions. Confirm it is unlocked and the destination actually resides on it. Keep the unlock secret or recovery key separately. Open a private Git Bash terminal and stop IPFS Desktop after writes are complete. Use its established repository path. Avoid exporting to Downloads, Windows Temp, network or cloud-synced locations, the project tree, and Git. Keep the Ethereum wallet backup separate.

**Export only after approval.** Replace both path placeholders. The backup and its checksum stay inside the encrypted volume. The commands check the public identity before exporting, refuse existing files, and print no key bytes.

```bash
(
  set +x
  set -eu
  kubo="$(cygpath -u "$LOCALAPPDATA")/Programs/IPFS Desktop/resources/app.asar.unpacked/node_modules/kubo/kubo/ipfs.exe"
  live_repo='/c/path/to/the/verified-existing-ipfs-repository'
  backup_dir='/e/path/to/the/unlocked-encrypted-backup-folder'
  alias='pinhive-founding-hive-pin-requests'
  expected='k51qzi5uqu5dhpaqiy0izc2qf8auukucmq16x1r5a1yjfth2g9amq3yv3utyey'
  file="$backup_dir/$alias.key"
  test "$("$kubo" version --number)" = '0.36.0'
  test -f "$live_repo/config"
  test ! -e "$live_repo/api"
  test -d "$backup_dir"
  [[ ! -e "$file" && ! -L "$file" ]]
  [[ ! -e "$file.sha256" && ! -L "$file.sha256" ]]
  export IPFS_PATH="$(cygpath -aw "$live_repo")"
  export MSYS2_ARG_CONV_EXCL='*'
  actual=$("$kubo" --offline key list -l --ipns-base=base36 | awk -v name="$alias" '$2 == name { print $1 }')
  test "$actual" = "$expected"
  "$kubo" --offline key export --format=libp2p-protobuf-cleartext --output="$(cygpath -aw "$file")" "$alias"
  (cd "$backup_dir" && sha256sum -- "$alias.key" > "$alias.key.sha256")
)
```

Lock or eject the backup volume after the copy. Save the public identity, signed record sequence if available, exact publication bytes and CIDs, and the existing publishing-state backup separately from the recovery secret. Keep additional copies inside independently protected encrypted media.

**Rehearse recovery offline after approval.** Use a controlled offline machine with the same Kubo version, no running IPFS daemon, and a verified encrypted workspace. Replace the paths below. The command creates an empty disposable repository with a fresh local-only default key and imports the recovered publisher under a rehearsal alias. A checksum detects file damage. The public identifier comparison proves the key matches the existing identity.

```bash
(
  set +x
  set -eu
  kubo="$(cygpath -u "$LOCALAPPDATA")/Programs/IPFS Desktop/resources/app.asar.unpacked/node_modules/kubo/kubo/ipfs.exe"
  backup_dir='/e/path/to/the/unlocked-encrypted-backup-folder'
  rehearsal_root='/f/path/to/an/unlocked-encrypted-rehearsal-folder'
  file='pinhive-founding-hive-pin-requests.key'
  expected='k51qzi5uqu5dhpaqiy0izc2qf8auukucmq16x1r5a1yjfth2g9amq3yv3utyey'
  test "$("$kubo" version --number)" = '0.36.0'
  test -d "$rehearsal_root"
  (cd "$backup_dir" && sha256sum --check "$file.sha256")
  rehearsal_repo="$(mktemp -d "$rehearsal_root/pinhive-rehearsal.XXXXXXXX")"
  export IPFS_PATH="$(cygpath -aw "$rehearsal_repo")"
  export MSYS2_ARG_CONV_EXCL='*'
  "$kubo" --offline init --empty-repo=true >/dev/null
  "$kubo" --offline key import --format=libp2p-protobuf-cleartext --ipns-base=base36 \
    pinhive-rehearsal "$(cygpath -aw "$backup_dir/$file")" >/dev/null
  actual=$("$kubo" --offline key list -l --ipns-base=base36 | awk '$2 == "pinhive-rehearsal" { print $1 }')
  test "$actual" = "$expected"
  printf 'Recovered public name matches: %s\nRehearsal repository: %s\n' "$actual" "$rehearsal_repo"
)
```

**Close out the rehearsal.** Keep the daemon stopped. Verify the printed disposable path and retire only that repository according to the encrypted volume's disposal procedure. Windows ACLs and volume encryption provide the protection. Git Bash permissions and ordinary removal cannot guarantee erasure on NTFS or SSDs. Never display the key, copy its bytes to the clipboard, or include them in logs, screenshots or documentation. The rehearsal verifies identity offline. A future migration also must preserve publishing state or prove it can advance the last signed IPNS sequence with one active writer. [Windows volume encryption](https://learn.microsoft.com/en-us/windows/security/operating-system-security/data-protection/bitlocker/operations-guide) · [Windows file deletion limitations](https://learn.microsoft.com/en-us/sysinternals/downloads/sdelete) · [Publisher migration](COMMUNITY_FEED_PROTOCOL.md#moving-a-publisher-to-a-new-computer)

## Request and reservation policies

1. In **Pin → Request Pin to Hive**, review the CID, title and wallet and choose **Sign and save**. The saved result offers **Submit to Founding Hive** and **Refresh status**. Submitting uses the existing signature. **My Hive → My Requests** offers the same actions on each signed request card and a fresh receipt lookup after reload. An unchanged response gets a check timestamp. A failed refresh keeps the prior verified receipt within the current tab.
2. The publisher verifies the signature, request domain, expiry, and current balance through its own configured Ethereum mainnet RPC. It independently measures the complete DAG using an offline read from its local IPFS node. Missing blocks, unsupported content, or timeouts leave size unverified. Those requests stay pending, use no allowance, and are excluded from the accepted feed. A requester can retry the same signed request when measurement is possible. The service does not fetch remote content for admission.
3. Only accepted requests count toward a wallet's allowance. For example, 40 MB and 35 MB leave 25 MB. A further 30 MB is rejected. The same signed request is idempotent. A new request for the same root by that wallet is rejected while another is active or pending, even under an equivalent CID spelling. Other wallets can have their own accepted records for the same root. The overview counts that root once. The allowance is scoped to this publisher and wallet address.
4. Expiry or operator cancellation frees wallet allowance. An expired signature cannot be reused. A cancelled signed ID remains cancelled through its original expiry. A renewal needs a fresh signed ID. The policy removes expired records on a subsequent successful submission. Published immutable snapshots cannot be edited. Omit cancelled requests from the next snapshot. The existing snapshot format requires at least one request, so an empty accepted set cannot produce a replacement snapshot. Older snapshots remain valid historical artifacts and display individual expiry.
5. A publisher can reserve measured content once per unique accepted root. Releasing a reservation changes only this ledger. A reservation persists after request expiry or cancellation until the operator releases it. The voluntary allocation remains 1 GB and caps the recorded reservations. A full reservation list does not stop intake or feed publication. Kubo's repository storage threshold applies separately to repository management. Reservations do not establish a pin or enforce physical disk use. The volunteer uses **Pin to my device** and explicitly confirms any content pin. Logical sizes can include blocks shared between different roots.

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

In **My Hive → Publications → New Publication**, choose **Founding Hive accepted Pin Requests**. Select the requests and continue to the publisher step. Enter a publisher name and optionally sign and preview. A preview has no effect on the ledger or content. Use **Publish Pin Requests to IPFS** and **Confirm publication** to verify retention of the feed. [Stable names, publication, and publisher migration](COMMUNITY_FEED_PROTOCOL.md#stable-publisher-names)

## Local pilot and next infrastructure

1. Use a benign fixture already fully available on the publisher's local node. Open a requester profile with an eligible wallet and leave IPFS Desktop disconnected in PinHive. Review its allowance, sign, and submit. Check its receipt and the publisher overview.
2. Submit a valid CID that is missing locally, such as a controlled fixture on a separate test node. Its receipt should be pending and its size should not count against the allowance. Refresh **The Hive** and confirm that the accepted snapshot omits it.
3. Review the accepted-record list without publishing. Use a wallet-free reader profile for the feed and volunteer controls. Continue to the separate [live discovery procedure](COMMUNITY_FEED_PROTOCOL.md#two-revision-publisher-subscription) only when ready to publish public test snapshots and change a dedicated test name.

Public intake needs a separately reviewed service with HTTPS, abuse and moderation controls, an allowance and storage policy per publisher, and bounded verified retrieval for remote-only DAG measurements. An independent replica protocol needs its own evidence and verification service. The local pilot establishes neither public availability nor hard filesystem quotas.

The future Raspberry Pi 400 pilot covers visual management, storage, backups, and independent readback. [Raspberry Pi 400 milestone](ROADMAP.md#future-raspberry-pi-400-pilot)
