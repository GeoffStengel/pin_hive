# Community Feed Protocol

A snapshot packages existing [Pin Request Protocol v1](PIN_REQUEST_PROTOCOL.md) envelopes. Files are UTF-8 JSON with 1–100 request records and a maximum size of 256 KiB. Publishers share immutable CIDs directly. Each reader chooses which snapshots and publisher wallets to follow. The protocol requires neither a shared registry nor an Ethereum transaction.

| Field | Value |
| --- | --- |
| `formatVersion` | `1` for an unsigned snapshot or `2` for a publisher-signed snapshot |
| `createdAt` | Positive integer Unix seconds in the JavaScript date range. This is the publisher's asserted snapshot creation time. Local publication has separate Kubo evidence. |
| `feedId` | `sha256:` followed by 64 lowercase hex digits |
| `publisher` | In v1, an optional object with one field, `name`. In v2, an object with a required checksummed Ethereum `address` and optional `name`. Display names are self-declared, trimmed, single-line text of up to 80 UTF-16 code units. |
| `previousFeedId` | Optional `sha256:` identifier of a previous snapshot |
| `sequence` | v2 only. Required positive safe integer chosen by the publisher. |
| `previousSnapshotCid` | v2 only. Optional canonical base32 CIDv1 with the raw codec and SHA-256. Requires `sequence` of at least 2. |
| `publisherSignature` | v2 only. Required 65-byte hexadecimal Ethereum EIP-712 signature. |
| `requests` | Ordered list of records with `requestId` and `envelope`. The request ID must equal the ID in `envelope.request`. |

## Feed identity

Remove the top-level `feedId` before hashing. For v2, also remove `publisherSignature`. Serialize the remaining parsed JSON recursively with object keys sorted in ascending UTF-16 code-unit order and array order preserved. Use ECMAScript `JSON.stringify` formatting for property names, strings, finite numbers, booleans, and `null`. Use commas and colons as separators with no extra whitespace. Hash the UTF-8 bytes with SHA-256 and prefix the lowercase hex digest with `sha256:`. The app rejects nesting deeper than 16 levels, nonfinite numbers, and duplicate member names in the same object, including names that decode to the same string. Accepted snapshots retain their exact UTF-8 bytes.

Changing array order, metadata, or an envelope changes the feed ID. Formatting differences and object key order have no effect on the feed ID. The IPFS CID separately hashes the exact exported bytes, including the publisher signature and formatting. An unsigned manifest supplies no publisher authentication. The version, sequence and previous references describe a snapshot, and the current importer validates the individual reference fields without fetching or verifying a chain of predecessors.

For v2, sign the EIP-712 domain `{ name: "PinHive Feed Snapshot", version: "1", chainId: 1 }` and the primary type `FeedSnapshot` with one field, `bytes32 digest`. The value is `0x` followed by the feed ID's hex digest. Recover the signer and compare it with `publisher.address`. A malformed or mismatched publisher signature rejects the manifest. The publisher signature authenticates who signed that snapshot. A reader establishes trust separately by choosing an expected wallet address out of band. A publisher can include requests signed by other wallets. [EIP-712](https://eips.ethereum.org/EIPS/eip-712)

## Verification and import

The importer validates the manifest and any publisher signature before processing entries. Each signed request uses the original EIP-712 domain and payload unchanged. The report keeps valid requests available alongside errors for invalid, expired, duplicate, or conflicting entries. Expired requests remain browsable and ineligible for import into My Requests. Duplicate messages are identified by the EIP-712 message digest across snapshots. Different verified messages with the same signed ID are flagged as a conflict and cannot be added from Explore. The local catalog independently rejects a reused ID and preserves the saved request. Explore groups equivalent CIDv0 and CIDv1 roots for display while retaining each distinct request and signer.

PinHive checks the selected account, Ethereum mainnet, and the 1 MOOP minimum at request review and rechecks eligibility before requesting a signature. The request binds the chain and MOOP contract, and the signing browser can retain its own timestamped balance observation in local request history. The existing envelope carries no independently verifiable token-balance attestation. Import verifies the signed chain and token fields, signature and expiry. Current or historical on-chain balance requires its own check. Publisher signing checks the wallet and chain and can aggregate signed requests without a MOOP balance. Reading feeds and volunteering require no wallet.

A third-party publication can contain genuine signatures from requesters below the MOOP minimum. Even a trusted publisher signature authenticates publication bytes and publisher identity only. The browser labels requester eligibility and Founding Hive acceptance as unverified by the publication. A future portable admission proof would need an explicitly reviewed attestation format, trusted issuer, freshness rules and a binding to the exact signed request. [Founding Hive policy](FOUNDING_HIVE.md#request-and-reservation-policies)

Feed import, browsing, and personal pin tracking work on an already loaded page or from a locally served copy without internet access. Each profile and origin has its own catalog. `pinhive-feeds-v1` keeps the existing collection format and limits of 12 feeds and 1.5 MiB. Source metadata adds optional subscription time, expected publisher and last successful gateway-check time. Existing raw CID feeds can be refreshed, and legacy records with no recorded check show **Unavailable**. Existing request, contribution, and preference keys remain compatible. Web Locks serialize local changes where supported. Browser quota errors preserve previously saved records.

## Network discovery and trust

An immutable lookup checks a verified local copy or the authenticated offline node when available, then tries `ipfs.io` and `gateway.pinata.cloud` in order. Manual immutable rechecks use the configured node or gateways. Each attempt runs once. Deadlines are 5, 10, and 24 seconds, with a 40-second outer retrieval deadline. Publisher checks share a cancellable 55-second budget across the checkpoint and any continuity lookups. A visible HTTP 429 starts a per-gateway cooldown, using `Retry-After` where readable or 60 seconds otherwise. The deadline survives reloads in that tab when session storage is available. The application never waits and retries a rate-limited gateway automatically. IPFS's public hostnames share infrastructure and rate limits. [IPFS public utilities](https://docs.ipfs.tech/concepts/public-utilities/)

Only one lookup runs per tab. Paste a raw SHA-256 CIDv1, an `ipfs://` link, or a gateway link to that root. The browser extracts the CID, discards the pasted host, query and fragment, omits credentials and referrers, rejects redirects, and enforces the 256 KiB cap while streaming. PinHive hashes immutable results before parsing and verifies the publisher signature when present and every request signature. Invalid network publications are rejected. Expired signatures retain their historical status. **Settings → Advanced Tools → Import Pin Request Feed JSON** verifies exact file bytes against an expected CID offline. The CID can differ from the UnixFS file CID. [IPFS Trustless Gateway Specification](https://specs.ipfs.tech/http-gateways/trustless-gateway/)

For automatic Founding Hive discovery, the site operator sets `FOUNDING_PUBLICATION_SOURCE` in `js/config.js` to the public, out-of-band verified `{ name, wallet, checkpoint }`. The app lazily loads a 1,409-byte copy of the original public snapshot and only uses it if its CID matches the configured checkpoint. It hashes and verifies the copy before saving. Other configured checkpoints follow normal immutable retrieval. Unconfigured checkouts can set the source to `null`. Explore attempts one automatic check per tab. Leaving Explore or hiding the tab cancels an in-flight automatic lookup. The manual button remains available. Only a completed name check with a verified snapshot starts the 15-minute automatic cooldown across reloads. Recovering the checkpoint alone leaves that timestamp unset. PinHive checks signed succession and retains the last verified snapshot if refresh fails. [IPNS gateway resolution](https://docs.ipfs.tech/concepts/ipns/)

**Check for New Pin Requests** checks the same immutable CID and preserves the saved bytes and previous successful check on failure. When a publisher releases a new version, subscribe to its new CID. Copy the native link to share the immutable address. Exchange any trusted publisher wallet separately over a channel you already trust. Publisher names, titles, and other imported metadata render as text. Feed discovery and refresh cannot pin request content or run it.

Ordinary IPNS discovery is still a one-time gateway lookup marked **Network source unverified**. To follow future revisions, open **Explore → Manage Sources → Follow a Pin Request Publisher**. Get its IPNS name, publisher wallet, and raw checkpoint CID together from a channel you already trust. PinHive retrieves the checkpoint by CID, verifies its exact bytes and v2 publisher signature, then saves the subscription in this browser. Each publisher uses its own entry within the existing local feed limit. Reading and refreshing a subscription require no wallet.

On **Check for New Pin Requests**, PinHive asks the primary gateway for the IPNS name and validates the returned snapshot against the saved publisher wallet and last snapshot. It rejects lower sequences, a different CID at the same sequence, invalid or conflicting request records, and newer snapshots that cannot link back to the saved CID. Missing predecessors are retrieved by their raw CIDs. Each step must link to the previous CID and increment the publisher sequence by one. When the signed snapshot supplies a previous feed ID, that ID must match the verified predecessor too. Older snapshots can omit it. Up to four revisions are checked per refresh within the shared lookup deadline. If the chain is longer, ask the publisher for a closer trusted checkpoint. A failed refresh keeps the last valid snapshot. Use an independently shared raw CID for recovery.

The `ipfs.io` response supplies a routing hint and candidate bytes in one request. If the gateway exposes a single canonical raw `X-Ipfs-Roots` value through CORS, PinHive can cancel the body when that CID matches its verified copy. A different canonical raw root must match the response bytes. Missing, multiple or unsuitable roots leave the existing bounded body check in place. In that case PinHive computes a raw CID from the returned bytes. Every candidate must pass the configured publisher signature, request signatures, and exact predecessor and sequence checks. Saved candidate bytes can be reused only by exact CID during continuity verification. [Path gateway root headers](https://specs.ipfs.tech/http-gateways/path-gateway/#x-ipfs-roots-response-header)

This path authenticates publications. Raw IPNS record authenticity, expiry and latest-head freshness have yet to be verified in the browser. A gateway can withhold a new snapshot or return an old hint. A reader retains its own verified high-water mark while the subscription is saved. A fresh or cleared profile can start from the trusted checkpoint and cannot detect a withheld revision on its own. Diagnostics distinguishes resolution transport errors and cooldowns from publication verification. Browser fetch may hide the status when TLS, CORS, redirects, or connection policy block a response. [IPNS resolution and record validity](https://docs.ipfs.tech/concepts/ipns/)

#### Resolver compatibility

The operator's unpaired Edge InPrivate reader retained revision one after a transport-stage `network-error` from `ipfs.io`. That browser category can cover CORS, redirects, TLS and other transport failures. A new bounded HEAD request from the development workstation returned HTTP 429, `Retry-After: 900`, `Cache-Control: public, max-age=900`, and a wildcard CORS origin with `Retry-After` exposed. This describes that throttled response. It cannot identify the earlier browser error or show whether revision two propagated. A separate bounded delegated GET failed during the Windows TLS handshake before producing any HTTP status, CORS headers, or IPNS record. Neither probe verified independent public discovery. [Gateway changes](https://blog.ipfs.tech/2026-08-beyond-sponsored-gateways/) · [Public service stewardship](https://blog.ipfs.tech/2026-10-new-stewards-public-network-services/)

| Method | Evidence and disposition |
| --- | --- |
| `ipfs.io` content gateway | Earlier live requests returned HTTP 429. The current hint path remains subject to gateway limits. |
| `dweb.link` and `trustless-gateway.link` | The former returned HTTP 429 earlier, and a bounded isolated Edge request for a raw record through the latter timed out. These hosts share the IPFS Foundation gateway backend with `ipfs.io`. |
| Pinata public gateway | Earlier live mutable requests returned HTTP 403. The same service successfully returned the exact immutable checkpoint by CID. It stays an immutable fallback. |
| `delegated-ipfs.dev` | The spec defines a small raw-record response and browser CORS behavior. Earlier Windows and Edge checks saw a TLS handshake or opaque transport failure. Someguy's maintainers report a Q3 2026 public-infrastructure transition. Current endpoint support, CORS and record retrieval for this name remain unverified. |
| Filebase and `cid.contact` | Filebase documents its separate public service for immutable CIDs and a 200-request-per-minute limit. `cid.contact` is documented as a content indexer. Public browser-compatible IPNS records for this name remain unverified through either. |
| Local Kubo 0.36.0 | An earlier bounded native `name/resolve` returned the expected version-1 path. The operator also retrieved a 391-byte routing record in a separate session. A later raw routing query reached its deadline. These results establish local observations only. |
| Browser-native peer retrieval | Helia Verified Fetch can validate content from gateways and compatible peers. It introduces a network stack, browser-compatible peer reachability requirements, and more transfer and dependency overhead. Measure it against a fixed small-record resolver before adopting it for metered readers. |

Sources for endpoint capabilities and shared infrastructure. [IPFS public utilities](https://docs.ipfs.tech/concepts/public-utilities/) · [Someguy maintainer status](https://github.com/ipfs/someguy#maintainer-info) · [Filebase public gateway](https://filebase.com/docs/ipfs/concepts/what-is-an-ipfs-gateway) · [Delegated Routing V1 API](https://specs.ipfs.tech/routing/http-routing-v1/#61-get-routingv1ipnsname) · [Helia Verified Fetch](https://github.com/ipfs/helia-verified-fetch)

A candidate browser resolver must demonstrate an explicitly approved fixed HTTPS endpoint, no redirects, browser CORS, bounded operation under timeouts and visible rate limits or a safe cooldown. Request `application/vnd.ipfs.ipns-record` and cap the serialized record at 10 KiB before decoding. Use a reviewed implementation such as `js-ipns` after dependency review. Authenticate `signatureV2` over the signed DAG-CBOR data with a public key bound to the configured IPNS name. The configured Founding Hive identifier embeds an Ed25519 public key. Other supported names can require checking the hash of a separately encoded key. Enforce expiry, supported key and record formats, consistency with any legacy fields, and compare authenticated record sequence and target with previously accepted routing state. Reject unsupported or expired records before fetching their target. Resolve only an exact raw publication CID for this feed workflow, then independently verify the bytes, Ethereum publisher and signed feed chain. Keep routing sequence distinct from feed sequence and retain the last verified publication on failure. A valid record can still be older than the latest record published. [IPNS record specification](https://specs.ipfs.tech/ipns/ipns-record/#53-record-verification) · [js-ipns](https://github.com/ipfs/js-ipns)

In v0.9.24, one bounded delegated GET from the development workstation returned zero bytes and failed during the TLS handshake. A bounded gateway HEAD in v0.9.25 returned HTTP 429 with a 900-second Retry-After. These workstation checks leave independent public resolution unverified. The IPFS project also describes a service-worker gateway for user navigation. Adopting it for unattended discovery would introduce a browser peer stack and need a separate resource and trust review. The documented routing-key validator is a candidate for authenticating compact records. PinHive would still enforce monotonic routing state, accept only a bare `/ipfs/<raw publication CID>` target and advance after successful immutable feed verification. A valid cached record can reduce transfers while leaving freshness uncertain. The current resolver and checkpoint remain in use. [Delegated IPNS API](https://specs.ipfs.tech/routing/http-routing-v1/#61-get-routingv1ipnsname) · [js-ipns](https://github.com/ipfs/js-ipns) · [IPFS service stewardship](https://blog.ipfs.tech/2026-10-new-stewards-public-network-services/)

The preferred next option is to demonstrate a browser-readable raw-record endpoint on an independent network and review `js-ipns` before enabling it. An operator-approved relay may improve reachability but adds hosting, cost, upkeep and visitor metadata exposure. A static mirror can carry signed snapshots with small bandwidth cost, but freshness depends on who updates the mirror. A paired Kubo resolver could add local evidence and would require a reviewed read-only route under the existing Host, Origin and session checks. It would not solve wallet-free public discovery by itself. Keep immutable retrieval and signature checks in every design. [Self-hosted IPFS routing and gateway trade-offs](https://docs.ipfs.tech/how-to/replace-public-gateways-with-self-hosted-ipfs/) · [Kubo name resolution RPC](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-name-resolve)

A signed request, a snapshot containing it, a Kubo-local publication, a retrieval, and an independently retained remote copy are separate observations. Gateway retrieval alone gives evidence about the returned bytes. Volunteer reports and provider discovery do not establish remote retention.

## Publication and sharing

From **My Hive → My Requests**, select **Publish Pin Requests**, review the snapshot, and choose **Publish Pin Requests to IPFS**. The compatible paired companion validates the exact UTF-8 JSON and rejects invalid, conflicting, or duplicate request records. Valid historical signatures remain eligible for publication in a personal collection and display their expiry. The Founding Hive selection includes only active requests. For format v2, the whole manifest also needs a valid publisher signature.

In **My Hive → Publications → New Publication**, choose your signed requests or the Founding Hive's accepted requests, then continue through publisher identification and review. The selected count reflects the source. Size totals include distinct CID roots with a known measurement. Unmeasured roots remain unknown. Founding Hive acceptance and local IPFS publication are separate observations.

### Publication versions

**Sign as Pin Request Publisher** requests a separate wallet signature with no token transfer. Under the hood, **Publication Version**, **Previous Publication CID**, and **Previous Pin Request Feed ID** still use the v2 fields `sequence`, `previousSnapshotCid`, and `previousFeedId`. Version 1 starts a history with both previous identifiers blank. The automatic suggestion follows the single verified local head for the active wallet. When continuing a history it fills both identifiers from that exact predecessor. Prepared, saved-only, and failed attempts do not advance it.

More than one verified head, unreadable saved history, or a potentially conflicting imported publication requires an explicit choice in **Settings → Advanced Tools → Advanced Publishing Details**. If you previously published manually or from another profile or device, verify the exact predecessor and enter its next version and raw CID there. Enter the preceding feed ID when known. To start a separate history, explicitly set version 1 with blank previous identifiers. Reusing a wallet for independent histories does not merge them.

Before preparing and confirming an automatic publication, PinHive rechecks the suggested predecessor. Browser Web Locks serialize guarded approval for that wallet across tabs where supported. Separate devices, old clients, and manual publication have independent state. Preserve earlier exact exports and coordinate a single publishing writer for each stable name.

Review the public-sharing warning and the raw CID before approving. The browser independently calculates the CID and the companion binds the exact bytes to a one-use approval, the bearer session, and the observed local Kubo node. A verified result means Kubo returned the matching CID, the node holds a recursive pin, and the node's offline block readback hashes to that CID. Already-retained snapshots are verified without a second write. A timeout leaves publication uncertain. Retry the exact snapshot to check local retention. [Companion security and pairing](LOCAL_COMPANION.md#community-snapshots) · [Kubo block RPC](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-block-put)

Cancel, Escape, and backdrop dismissal close an unapproved review and keep the preview in the workspace. After approval the browser shows progress while Kubo works. Leaving the workspace does not stop that work. Save or export an unsigned or publisher-signed snapshot before closing the tab if you need to keep the preview.

The result provides **Share**, **Copy CID**, **Copy link**, **Details**, **JSON**, and **Return to Publications**. Open **JSON** for exact bytes and manual recovery. Saved previews and retained feeds appear under **My Hive → Publications**. A saved verification receipt records the CID, node, and time of the local observation. Independent retention requires evidence from another node, and public reachability stays unverified in the local result. Reader subscriptions are managed under **Explore → Manage Sources**. If the same record is both retained and subscribed, removing either association preserves the other.

Expand a saved card and use **Verify publication** to check the exact browser copy, its CID and all applicable signatures. When paired with a compatible IPFS Desktop connection, this also makes one authenticated offline raw block read. Matching bytes establish local block availability at the time of the check. The status keeps public availability unverified and the historical recursive-pin receipt separate. **Republish** uses the original bytes and opens a separate confirmation. It may verify an already-retained snapshot without a duplicate write. It leaves IPNS updates to the operator.

### Manual fallback

Open **JSON** on the selected item to open Settings. Use **Export Pin Request Feed** or **Copy exact JSON**. For a byte-for-byte file, prefer the download. Some editors or clipboard tools may change encoding, whitespace, or trailing newlines. Compare the resulting raw CID before sharing. If the companion is unavailable and you choose to publish manually, the following Git Bash commands write only the selected feed snapshot. Set `FEED` to the downloaded filename and `IPFS` to your local Kubo binary if needed.

```bash
IPFS="$(cygpath -u "$LOCALAPPDATA")/Programs/IPFS Desktop/resources/app.asar.unpacked/node_modules/kubo/kubo/ipfs.exe"
ipfs_local() { MSYS2_ARG_CONV_EXCL='--api=' "$IPFS" --api=/ip4/127.0.0.1/tcp/5001 "$@"; }
FEED="/c/Users/your-user/Downloads/community-feed-<feed-id>.json"
CID="$(ipfs_local block put --cid-codec=raw --mhtype=sha2-256 --pin -- "$FEED")"
printf '%s\n' "$CID"
ipfs_local --offline pin ls --type=recursive "$CID"
```

If you choose to announce that public snapshot immediately on Kubo 0.36.0, run `ipfs_local routing provide "$CID"`. Gateway retrieval still depends on network reachability. [Kubo block commands](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-block-put) · [Kubo provider announcements](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-routing-provide)

### Stable publisher names

Choose **Sign as Pin Request Publisher** and start at version 1 for a new v2 history. For each revision, use the same wallet and check that the suggested next version and predecessor match that history. Use **Advanced Publishing Details** for a manually maintained chain. Keep older exact publications available so readers can verify links from their checkpoints. Independent publishers can use their own wallets, IPNS keys, and schedules. The optional local admission ledger is separate from publisher identity. [Founding Hive operation](FOUNDING_HIVE.md)

For an approved public snapshot, use Kubo to publish the already-retained raw CID with a dedicated publisher key. Kubo signs the name record with its IPNS key. The Founding Hive pilot already has a dedicated key and its first name reference. Use the pilot runbook for the approved next revision. Independent publishers should set the alias to their own dedicated key. The `MSYS2_ARG_CONV_EXCL` assignment prevents Git Bash from treating the `/ipfs/…` argument as a Windows path. [Founding Hive operator checklist](FOUNDING_HIVE.md#operator-checklist-for-the-two-revision-milestone)

```bash
PUBLISHER_KEY='REPLACE_WITH_YOUR_APPROVED_DEDICATED_KEY_ALIAS'
CID='REPLACE_WITH_THE_VERIFIED_RAW_SNAPSHOT_CID'
MSYS2_ARG_CONV_EXCL='*' "$IPFS" --api=/ip4/127.0.0.1/tcp/5001 \
  name publish --key="$PUBLISHER_KEY" "/ipfs/$CID"
```

Share the resulting IPNS name, publisher wallet, and a recent raw checkpoint CID through a trusted channel. Keep the dedicated key private. Decide how to republish the IPNS record before it expires using your Kubo deployment. No PinHive browser action moves the name or accesses the IPNS private key. [Kubo name publish reference](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-name-publish)

#### Moving a publisher to a new computer

1. Stop the old publisher before activating its replacement. Back up the optional admission ledger, exact historical snapshots, and the last accepted feed sequence and raw CID. Separately record the current signed IPNS record sequence and retain the publishing repository state. The feed and IPNS record sequences are independent.
2. Transfer the dedicated IPNS key through encrypted storage with restricted permissions using Kubo `key export` and `key import`. Use the operator's normal wallet recovery to retain the same Ethereum publisher address. Verify that the destination's dedicated IPNS key has the same identifier before publishing. Never put either secret in PinHive or the ledger.
3. Preserve or explicitly advance the IPNS record sequence. Use `name publish --sequence` only when the destination's Kubo lists that option. If the version cannot set it, preserve the publishing repository's IPNS state or validate that the destination can obtain the current signed name record and advance it correctly before switching. Test this on a dedicated name before moving a production identity.
4. Make the exact snapshots needed by readers available from the new node. Publish the next signed feed sequence with the old raw CID as its previous link. Check an existing subscriber from another browser after the switch. A lost IPNS key requires a new name. A changed Ethereum signing wallet needs a new trusted checkpoint and a new subscription. [Kubo key export](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-key-export) · [Kubo key import](https://docs.ipfs.tech/reference/kubo/cli/#ipfs-key-import)

## Live community discovery tests

The automated suites use controlled signed fixtures and mocked wallets, gateways, and Kubo. Earlier read-only checks with Kubo 0.36.0 verified the existing 20-byte fixture's recursive pin and offline block hash. The live publication procedures require operator approval and an API v5 companion for in-app publication.

### Two-revision publisher subscription

For the automatic **Founding Hive** pilot, use the [operator checklist](FOUNDING_HIVE.md#operator-checklist-for-the-two-revision-milestone). The steps below exercise manually followed publishers in **Manage Sources**.

1. Start the optional local Founding Hive and run its submission and receipt checks with a benign fixture already present on the publisher node. Keep the requester unpaired. Review the accepted requests while leaving the original content untouched. [Local pilot procedure](FOUNDING_HIVE.md#local-pilot-and-next-infrastructure)
2. With a dedicated test IPNS key, sign a first snapshot with sequence `1`, explicitly approve publication of the feed, and record its verified raw CID. Publish the test name to that CID using Kubo. Public routing and gateways can take time to resolve the new address.
3. In a fresh wallet-free browser profile, follow the test name using the publisher's wallet and the first CID. Check that the requests appear as signed and that independent copies are unverified.
4. Sign a second snapshot with sequence `2` and the first CID in **Previous Publication CID**. Explicitly publish the new feed and move the test name to it. In the reader, choose **Check for New Pin Requests** and verify sequence `2`, the updated request list, and persistence after a page reload. Simulate an unavailable gateway after the refresh and confirm that the reader retains sequence `2` and reports the error.
5. If testing voluntary preservation, use a wallet-free reader and an existing test pin to confirm the **Already pinned** path. Cancel any new content pin review unless a separate content write has been approved. Check that receiving or refreshing the feed never initiates a content pin.

### Single-node live test

1. **Connect.** Open IPFS Desktop and stop any older companion from its own terminal. Start PinHive with `winpty node.exe companion/start.mjs --dev` and open `http://127.0.0.1:8000`. Confirm the header detects the service before starting a pin. Pair through the header, refresh the same tab, and confirm it reconnects. Record the Peer ID and choose a benign already-pinned CID, such as the existing 20-byte fixture.
2. **Prepare and publish.** In **Pin → Request Pin to Hive**, sign and save the request with an eligible mainnet wallet. In **My Hive → Publications → New Publication**, select the request and prepare a preview. Publisher signing is optional. Select **Publish Pin Requests to IPFS** and dismiss the first confirmation to verify the snapshot remains available. When you approve public sharing, reopen the confirmation and select **Confirm publication**. Record the verified CID and copy the share link. Optionally check the feed's recursive pin through Kubo with `pin ls --type=recursive`.
3. **Discover.** Open a fresh browser profile without a wallet and load the same PinHive URL. Under **Explore → Manage Sources → Discover from IPFS or IPNS**, fetch the share link. If the gateway cannot retrieve it, use `ipfs_local --offline block get "$CID" > fetched-feed.json` with the helper above. Under **Settings → Advanced Tools → Import Pin Request Feed JSON**, upload that file and enter the expected CID. For a signed snapshot, optionally enter the publisher wallet you verified in the first profile.
4. **Verify.** Check the expected requester, request ID, and one active discovered request. To check with a separate verifier, copy the request JSON to `verified-request.json` in the PinHive folder and run the following from Git Bash with Node.js and the project dependencies available.

   ```bash
   node.exe --input-type=module -e '
     import { readFileSync } from "node:fs";
     import { verifyTypedData } from "ethers";
     import { REQUEST_DOMAIN, REQUEST_TYPES } from "./js/requests.js";
     const { request, signature } = JSON.parse(readFileSync("verified-request.json", "utf8"));
     console.log(verifyTypedData(REQUEST_DOMAIN, REQUEST_TYPES, request, signature));
   '
   ```

   Compare the recovered wallet with the first profile's requester. Explore reports expiry separately.
5. **Check without a content write.** Pair the isolated tab and note its contribution count. Pairing it replaces the first profile's companion session. Select **Review and Pin** for the existing content. Expect **Already pinned**, the same Node ID, and no new contribution. If a confirmation appears, cancel and check the CID and node. Both profiles share one Kubo node and have separate browser histories.

### Separate two-node test

1. Use two independently configured Kubo repositories with distinct Peer IDs and local RPCs. Prefer separate machines. On node A, prepare a new benign content fixture and record its exact checksum. Publish a signed preservation request in an immutable feed snapshot from node A.
2. On node B, use offline checks to establish that the fixture is absent and has no recursive pin. In a wallet-free browser on B, discover the snapshot by CID, verify its publisher and request separately, then select **Review and Pin**. Approve exactly one content pin once the correct CID and node are shown.
3. Confirm B's recursive `pin ls` and read the entire fixture back on B with Kubo offline. Compare the checksum and record both Peer IDs, the time, each node's pin evidence and the contribution count in B's browser. Confirm an Explore retry shows **Already pinned** without a second contribution.
4. Repeat the offline check after restarting B, and record whether B can serve the fixture while A is unavailable. This establishes retention and independent operation for the test interval. Ongoing replica verification requires its own infrastructure. [Controlled independent Kubo test](LOCAL_COMPANION.md#independent-network-retrieval-test)
