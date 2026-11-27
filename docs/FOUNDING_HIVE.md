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

## Request and reservation policies

1. In **Pin → Request Pin to Hive**, review the CID, title and wallet and choose **Sign and save**. The saved result offers **Submit to Founding Hive** and **Refresh Request Status**. Submitting uses the existing signature. **My Hive → My Pin Requests** offers the same actions on each signed request card and a fresh receipt lookup after reload. An unchanged response gets a check timestamp. A failed refresh keeps the prior verified receipt within the current tab.
2. The publisher verifies the signature, request domain, expiry, and current balance through its own configured Ethereum mainnet RPC. It independently measures the complete DAG using an offline read from its local IPFS node. Missing blocks, unsupported content, or timeouts leave size unverified. Those requests stay pending, use no allowance, and are excluded from the accepted feed. A requester can retry the same signed request when measurement is possible. The service does not fetch remote content for admission.
3. Only accepted requests count toward a wallet's allowance. For example, 40 MB and 35 MB leave 25 MB. A further 30 MB is rejected. The same signed request is idempotent. A new request for the same root by that wallet is rejected while another is active or pending, even under an equivalent CID spelling. Other wallets can have their own accepted records for the same root. The overview counts that root once. The allowance is scoped to this publisher and wallet address.
4. Expiry or operator cancellation frees wallet allowance. An expired signature cannot be reused. A cancelled signed ID remains cancelled through its original expiry. A renewal needs a fresh signed ID. The policy removes expired records on a subsequent successful submission. Published immutable snapshots cannot be edited. Omit cancelled requests from the next snapshot. The existing snapshot format requires at least one request, so an empty accepted set cannot produce a replacement snapshot. Older snapshots remain valid historical artifacts and display individual expiry.
5. A publisher can reserve measured content once per unique accepted root. Releasing a reservation changes only this ledger. A reservation persists after request expiry or cancellation until the operator releases it. The 1 GB default caps the recorded reservations, and a full reservation list does not stop intake or feed publication. Reservations do not establish a pin or enforce physical disk use. The volunteer uses **Pin to my device** and explicitly confirms any content pin. Logical sizes can include blocks shared between different roots.

**Explore → The Hive** distinguishes the saved-feed and current node checks from timestamped Founding Hive statistics. An accepted request, a reservation, a local pin, and an independent remote copy are separate states. Current local pin evidence applies to the connected node. Independent copies and community-wide storage totals remain unverified.

## Local operator endpoints

The development server accepts the exact loopback Host and checks the Origin on writes. There is no CORS allowance. Signed submission bodies, rates, concurrent operations, and upstream calls are bounded. Browser input cannot choose either RPC destination. These routes share no pairing token or pin permissions with the existing IPFS Desktop connection.

| Method and path | Purpose |
| --- | --- |
| `GET /api/hive` | Publisher overview with a check time, logical sizes, and reservations. |
| `GET /api/hive/requests?wallet=ADDRESS` | Current allowance for an address. Add `&id=REQUEST_ID` to look up the receipt for that wallet and request. |
| `POST /api/hive/requests` | Submit the original signed JSON envelope. |
| `GET /api/hive/feed` | Accepted and active signed requests as an unsigned snapshot for review. An empty result returns HTTP 204. |
| `POST /api/hive/manage` | Optional bearer-authenticated operator action. Send `{"action":"cancel","value":"REQUEST_ID"}`, `{"action":"reserve","value":"CID"}`, or `{"action":"release","value":"CID"}`. |

To enable management for a local session, generate a token in the same Git Bash shell before starting the service. Keep it in the shell environment rather than typing it into the browser. In a shell with the same token and site origin, the following command uses the token without displaying it or placing it in the command arguments. Replace the example CID and select the desired verb. `reserve` and `release` operate on records only.

```bash
export PINHIVE_HIVE_OPERATOR_TOKEN="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
node -e '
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
