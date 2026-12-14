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

Use **Storage → Community → Refresh community requests** or the existing Explore controls. The configured public name with a known CID can try `gateway.pinata.cloud` once after a retryable transport failure, eligible HTTP response or primary cooldown. Each name attempt has a 10-second cap within the existing deadline. The same limits, CORS, no redirects and independent cooldowns apply. Invalid publication bytes stop the lookup. No alternate name lookup for arbitrary addresses. Refresh never reauthorizes the local tab.

A gateway response supplies a routing hint and candidate bytes in one request. If the gateway exposes a single canonical raw `X-Ipfs-Roots` value through CORS, PinHive can cancel the body when that CID matches its verified copy. A different canonical raw root must match the response bytes. Missing, multiple or unsuitable roots leave the existing bounded body check in place. In that case PinHive computes a raw CID from the returned bytes. Every candidate must pass the configured publisher signature, request signatures, and exact predecessor and sequence checks. Saved candidate bytes can be reused only by exact CID during continuity verification. [Path gateway root headers](https://specs.ipfs.tech/http-gateways/path-gateway/#x-ipfs-roots-response-header)

This path authenticates publications. Raw IPNS record authenticity, expiry and latest-head freshness have yet to be verified in the browser. A gateway can withhold a new snapshot or return an old hint. A reader retains its own verified high-water mark while the subscription is saved. A fresh or cleared profile can start from the trusted checkpoint and cannot detect a withheld revision on its own. Diagnostics distinguishes resolution transport errors and cooldowns from publication verification. Browser fetch may hide the status when TLS, CORS, redirects, or connection policy block a response. [IPNS resolution and record validity](https://docs.ipfs.tech/concepts/ipns/)

#### Resolver compatibility

The operator's unpaired Edge InPrivate reader retained revision one after a transport-stage `network-error` from `ipfs.io`. That browser category can cover CORS, redirects, TLS and other transport failures. A new bounded HEAD request from the development workstation returned HTTP 429, `Retry-After: 900`, `Cache-Control: public, max-age=900`, and a wildcard CORS origin with `Retry-After` exposed. This describes that throttled response. It cannot identify the earlier browser error or show whether revision two propagated. A separate bounded delegated GET failed during the Windows TLS handshake before producing any HTTP status, CORS headers, or IPNS record. Neither probe verified independent public discovery. [Gateway changes](https://blog.ipfs.tech/2026-08-beyond-sponsored-gateways/) · [Public service stewardship](https://blog.ipfs.tech/2026-10-new-stewards-public-network-services/)

| Method | Evidence and disposition |
| --- | --- |
| `ipfs.io` content gateway | Earlier live requests returned HTTP 429. The current hint path remains subject to gateway limits. |
| `dweb.link` and `trustless-gateway.link` | The former returned HTTP 429 earlier, and a bounded isolated Edge request for a raw record through the latter timed out. These hosts share the IPFS Foundation gateway backend with `ipfs.io`. |
| Pinata public gateway | Earlier immutable checkpoint retrieval succeeded. On 2026-12-13 at 03:57:21 UTC, isolated Edge on packaged build `ba82539d9479de3e` blocked the primary locally and issued one GET to `https://gateway.pinata.cloud/ipns/<configured Founding Hive name>`. HTTP 403 in 220 ms, plain text, declared 18 bytes, no Access-Control-Allow-Origin. Edge reported MissingAllowOriginHeader. No readable publication or resolution confirmed. Revision 1 remained verified and the synthetic grant and expiry survived without reload. No retry. Live fallback remains unqualified. |
| `delegated-ipfs.dev` | The spec defines a small raw-record response and browser CORS behavior. Earlier Windows and Edge checks saw a TLS handshake or opaque transport failure. Someguy's maintainers report a Q3 2026 public-infrastructure transition. Current endpoint support, CORS and record retrieval for this name remain unverified. |
| Filebase and `cid.contact` | Filebase documents its separate public service for immutable CIDs and a 200-request-per-minute limit. `cid.contact` is documented as a content indexer. Public browser-compatible IPNS records for this name remain unverified through either. |
| Local Kubo 0.36.0 | An earlier bounded native `name/resolve` returned the expected version-1 path. The operator also retrieved a 391-byte routing record in a separate session. A later raw routing query reached its deadline. These results establish local observations only. |
| Browser-native peer retrieval | Helia Verified Fetch can validate content from gateways and compatible peers. It introduces a network stack, browser-compatible peer reachability requirements, and more transfer and dependency overhead. Measure it against a fixed small-record resolver before adopting it for metered readers. |

Sources for endpoint capabilities and shared infrastructure. [IPFS public utilities](https://docs.ipfs.tech/concepts/public-utilities/) · [Someguy maintainer status](https://github.com/ipfs/someguy#maintainer-info) · [Filebase public gateway](https://filebase.com/docs/ipfs/concepts/what-is-an-ipfs-gateway) · [Delegated Routing V1 API](https://specs.ipfs.tech/routing/http-routing-v1/#61-get-routingv1ipnsname) · [Helia Verified Fetch](https://github.com/ipfs/helia-verified-fetch)

A candidate browser resolver must demonstrate an explicitly approved fixed HTTPS endpoint, no redirects, browser CORS, bounded operation under timeouts and visible rate limits or a safe cooldown. Request `application/vnd.ipfs.ipns-record` and cap the serialized record at 10 KiB before decoding. Use a reviewed implementation such as `js-ipns` after dependency review. Authenticate `signatureV2` over the signed DAG-CBOR data with a public key bound to the configured IPNS name. The configured Founding Hive identifier embeds an Ed25519 public key. Other supported names can require checking the hash of a separately encoded key. Enforce expiry, supported key and record formats, consistency with any legacy fields, and compare authenticated record sequence and target with previously accepted routing state. Reject unsupported or expired records before fetching their target. Resolve only an exact raw publication CID for this feed workflow, then independently verify the bytes, Ethereum publisher and signed feed chain. Keep routing sequence distinct from feed sequence and retain the last verified publication on failure. A valid record can still be older than the latest record published. [IPNS record specification](https://specs.ipfs.tech/ipns/ipns-record/#53-record-verification) · [js-ipns](https://github.com/ipfs/js-ipns)

In v0.9.24, one bounded delegated GET from the development workstation returned zero bytes and failed during the TLS handshake. A bounded gateway HEAD in v0.9.25 returned HTTP 429 with a 900-second Retry-After. These workstation checks leave independent public resolution unverified. The IPFS project also describes a service-worker gateway for user navigation. Adopting it for unattended discovery would introduce a browser peer stack and need a separate resource and trust review. The documented routing-key validator is a candidate for authenticating compact records. PinHive would still enforce monotonic routing state, accept only a bare `/ipfs/<raw publication CID>` target and advance after successful immutable feed verification. A valid cached record can reduce transfers while leaving freshness uncertain. The current resolver and checkpoint remain in use. [Delegated IPNS API](https://specs.ipfs.tech/routing/http-routing-v1/#61-get-routingv1ipnsname) · [js-ipns](https://github.com/ipfs/js-ipns) · [IPFS service stewardship](https://blog.ipfs.tech/2026-10-new-stewards-public-network-services/)

The preferred next option is to demonstrate a browser-readable raw-record endpoint on an independent network and review `js-ipns` before enabling it. An operator-approved relay may improve reachability but adds hosting, cost, upkeep and visitor metadata exposure. A static mirror can carry signed snapshots with small bandwidth cost, but freshness depends on who updates the mirror. A paired Kubo resolver could add local evidence and would require a reviewed read-only route under the existing Host, Origin and session checks. It would not solve wallet-free public discovery by itself. Keep immutable retrieval and signature checks in every design. [Self-hosted IPFS routing and gateway trade-offs](https://docs.ipfs.tech/how-to/replace-public-gateways-with-self-hosted-ipfs/) · [Kubo name resolution RPC](https://docs.ipfs.tech/reference/kubo/rpc/#api-v0-name-resolve)

A signed request, a snapshot containing it, a Kubo-local publication, a retrieval, and an independently retained remote copy are separate observations. Gateway retrieval alone gives evidence about the returned bytes. Volunteer reports and provider discovery do not establish remote retention.

## Preservation audit pilot

The pilot uses verifier-signed files with either a manually selected verifier or a source approved in the reviewed build. It uses the existing IPNS and immutable IPFS transport and leaves the Pin Request feed schema and Founding Hive trust role intact. A verifier witnesses a recursive pin check and matching offline raw block readback on each consenting node. The verifier checks that the enrolled hosts and repositories really are distinct. Different Peer IDs alone are insufficient. The MSI and Raspberry Pi can establish two separate local copies under one operator. A public audit can count those checked nodes while leaving independent administration unclaimed.

The verifier signs the exact UTF-8 payload with a dedicated P-256 key. The envelope contains the Base64URL-encoded payload, DER SPKI public key and 64-byte P1363 signature. The payload binds `pinhive-preservation-audit-v1`, sequence, Unix issuance time, and up to 64 observations of an enrolled alias, canonical raw SHA-256 CID, byte size and Unix check time. The browser authenticates the key against a separately supplied SHA-256 fingerprint and verifies the signature. The 32 KiB import stays on the device. Signed self-reports do not qualify unless their claimed observations were independently witnessed. The signed audit authenticates the chosen verifier's account of the checks.

| Statistic | Pilot definition |
| --- | --- |
| Contributing nodes | Enrolled aliases with at least one fresh, witnessed copy in the selected audit. |
| Unique content preserved | Distinct CIDs with a fresh copy. The evidence note shows the byte sum once per CID. |
| Verified storage | Logical content bytes across each distinct node and CID pair. It excludes physical disk usage. |
| Redundancy | The fewest fresh verified copies of any CID represented by a fresh observation. |
| Contributions | Unavailable in the audit. An existing pin or a repeat verification is not a contribution event. A public count requires a separate witnessed pin-write event and replay-safe event identity. |

The newest observation for a node and CID takes precedence. Inconsistent sizes for the same CID reject the file. V1 audit and observation lifetimes stay at 15 minutes. V2 uses the signed schema `pinhive-preservation-audit-v2` with `freshnessSeconds: 86400` and a boolean `complete` indicating whether the verifier could check every enrolled node. Each lifetime starts at its own signed timestamp. A newer audit replaces the sample and can withdraw an observation early by omission. A fresh, complete empty audit provides a known zero for its scope. An incomplete empty audit provides no current measurement. Going offline leaves past observations subject to their original deadlines. Current availability remains unknown. Sequences and payload hashes reject older or conflicting snapshots, and a v2 source accepts only its configured policy.

### Run the two-node pilot

1. The verifier privately enrolls both hosts under stable random aliases. With each operator's consent, witness the [offline MSI and Pi readbacks](LOCAL_COMPANION.md#community-evidence-pilot-on-msi-and-raspberry-pi). Use the optional `AUDIT_ALIAS` and copy the two resulting JSON lines into `observations.jsonl` in a private folder. Keep Peer IDs, addresses, actual device names and operator information out of the JSON. Use the existing 51-byte fixture and leave pins and network settings alone.
2. In Git Bash from the project checkout, set `VERIFIER_KEY` to the verifier's dedicated P-256 private key in access-controlled local storage outside Git. For a separate pilot key, the verifier can run this one-time command with a fresh path. It leaves existing keys intact.

   ```bash
   VERIFIER_KEY="$HOME/pinhive-pilot-verifier.pem"
   node -e 'const { generateKeyPairSync } = require("node:crypto"); const { writeFileSync } = require("node:fs"); const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" }); writeFileSync(process.argv[1], privateKey.export({ type: "pkcs8", format: "pem" }), { flag: "wx", mode: 0o600 });' "$VERIFIER_KEY"
   ```

   Keep the key private. Set `AUDIT_DIR` to the private folder from step 1. Use a new output filename for each sequence and sign only personally witnessed and consented observations. Create the draft and sign it while the observations are fresh.

   ```bash
   AUDIT_DIR="$HOME/pinhive-pilot"
   AUDIT_SEQUENCE=1
   node --input-type=module - "$AUDIT_SEQUENCE" "$AUDIT_DIR/observations.jsonl" "$AUDIT_DIR/audit-draft-$AUDIT_SEQUENCE.json" <<'NODE'
   import { readFileSync, writeFileSync } from "node:fs";
   const [sequence, observations, output] = process.argv.slice(2);
   const copies = readFileSync(observations, "utf8").split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
   const payload = { schema: "pinhive-preservation-audit-v1", sequence: Number(sequence), issuedAt: Math.floor(Date.now() / 1000), copies };
   writeFileSync(output, JSON.stringify(payload), { flag: "wx", mode: 0o600 });
   NODE
   node tools/preservation-audit.mjs --witnessed "$AUDIT_DIR/audit-draft-$AUDIT_SEQUENCE.json" "$VERIFIER_KEY" "$AUDIT_DIR/signed-audit-$AUDIT_SEQUENCE.json"
   ```

3. Share the signed file only with consent. Communicate the verifier fingerprint over a separately authenticated channel. In a fresh wallet-free browser on PinHive's HTTPS or loopback site, open **Storage → Community → Import preservation audit**, enter that fingerprint, and import the file. Two fresh successful observations of the fixture should show **2 nodes, 1 CID, 102 replicated bytes, 2 copies** and **51 unique bytes** in the evidence note. Contributions should stay a dash. Reimport the same audit to confirm counts stay fixed. Use **Verify Pin** separately to compare the local node's evidence.
4. After a node's observation expires, confirm its copy disappears. For an early withdrawal, sign a higher sequence without that node and import it. Then reimport the prior audit and confirm it is rejected. An older file opened in a new tab without a prior head is bounded by its signature and observation expiry. No audit import makes a node query, pins content or publishes anything.

### Automatic discovery and trust

`PRESERVATION_AUDIT_SOURCE` in `js/config.js` is unset until the owner approves a dedicated IPNS peer name, that stream's verifier fingerprint, the exact raw CID of an initial signed audit, its sequence, and its schema. Authenticate these values independently and ship them with the reviewed app. Use a dedicated verifier key for this audit stream. Keep the Founding Hive identity and revision-one checkpoint separate. Automatic discovery and configured manual recovery use the same approved fingerprint and checkpoint. Unconfigured builds keep manual import for testing.

Community Storage and Explore share a single verified audit. Discovery runs when either view is open and the browser is visible and online, at most once per hour per tab, including across reloads. PinHive tries the already allowed `ipfs.io` and `gateway.pinata.cloud` paths. Each response is capped at 32 KiB, four seconds per request, with an 18-second overall deadline. Requests use ordinary TLS and CORS, omit credentials and reject redirects. Retries respect the existing per-host `Retry-After` handling. If no name route yields an authenticated audit and there is no retained head, PinHive tries the approved checkpoint by immutable CID. The raw checkpoint bytes must hash to the configured CID.

Gateway IPNS responses are candidate bytes. The application authenticates the signed audit against the configured verifier, requires the approved sequence floor and exact CID at the floor, and rejects a sequence or time rollback against the accepted head. The verifier's dedicated public key binds the stream. The browser does not authenticate the underlying IPNS routing record. It stores at most the exact signed head and a separate last non-empty envelope when needed. Web Locks serialize persistent cache updates across tabs. When durable storage or locking is unavailable, the tab retains its own verified head. The reader re-verifies the signed bytes on load. Stale values stay visible as historical figures while the recent count shows dashes. A fresh browser has the configured checkpoint and time window as its rollback baseline. An intermediary may withhold an update or make it unavailable.

Two routes provide software fallback. Their browser CORS, IPNS resolution, rate limits and availability for the approved audit name require independent live qualification. The bounded public checks did not deliver a verifiable audit, and the production audit source remains unset. The earlier Founding Hive `network-error` is an opaque browser failure. The configured request feed now has two hint routes. Neither guarantees IPNS freshness or public reachability. A persistent signed mirror would add a separate publishing obligation and is outside this pilot. [IPFS gateway behavior](https://docs.ipfs.tech/concepts/ipfs-gateway/) · [Pinata public gateway limits](https://knowledge.pinata.cloud/en/articles/6297294-public-gateways-vs-dedicated-gateways)

### Same-origin audit checkpoint

A reviewed static release can supply exact signed audit bytes in `PRESERVATION_AUDIT_SNAPSHOT` with the approved name, raw CID, verifier fingerprint, schema and sequence. Readers verify the bytes against the CID and trusted signature. A stored newer verified audit takes precedence. Snapshots can be used without activating live IPFS discovery, and expired observations render as historical records with their original timestamps. No extra browser request or publishing service is needed to read a bundled checkpoint. Refreshing it requires operator approval and a new static distribution. Both settings remain unset until approval.

### Website directory preservation evidence

V2 verifies raw blocks. A website root requires a separate, versioned directory evidence policy. For each consenting node, check the enrolled identity and recursive root pin, then read the complete DAG offline. Stream a CAR from a bounded operator process, verify the single declared root and each block against its CID, and traverse only verified links reachable from the root. Reject missing links, unsupported codecs, duplicate paths, inconsistent sizes and extra roots. For the current small release, start with proposed ceilings of 8 MiB of streamed data, 2,048 blocks, 8,192 links, 32 levels of traversal and 30 seconds per node. Test these ceilings in isolation before a live check. Verify the same node and pin after traversal.

For release evidence, decode the supported UnixFS layout and compare normalized paths, per-file sizes and SHA-256 hashes against the approved manifest. Count each exact CID once per enrolled node. Report logical unique file bytes separately from their sum across verified copies, and report blockstore usage only from a separate measurement. This still depends on observed node custody and supplies no evidence of independent administration when one operator controls both enrolled nodes. Keep the raw-block pilot and its enrollment intact until this policy and its limits are separately approved.

### V2 renewal and live activation

Use a private directory outside Git. Keep the roster and journal private. The roster binds one canonical raw CID and byte count to each consented machine's verified Peer ID, stable 32-character random lowercase hex alias, and existing access route. Use `null` for the MSI's `127.0.0.1:5001` RPC, and the Pi's existing, host-key-verified SSH alias or `user@host`. Set up [restricted SSH verification](#restricted-ssh-verification) before the Pi sweep. Do not enroll the same host or identity under multiple aliases. Use the dedicated, separately authenticated P-256 verifier fingerprint.

```json
{
  "fingerprint": "<64 lowercase hex characters from the approved verifier>",
  "cid": "bafkreidycgro5yeylomleqkt3b7ybsnoyfbrncw443i3s2f3muodcay4mq",
  "bytes": 51,
  "nodes": [
    {"participant": "<32 hex characters for MSI>", "peer": "<verified MSI Peer ID>", "ssh": null},
    {"participant": "<32 different hex characters for Pi>", "peer": "<verified Pi Peer ID>", "ssh": "<existing SSH alias or user@host>"}
  ]
}
```

1. Save the filled roster as `roster.json` in the private directory. From the PinHive checkout in Git Bash, initialize a fresh journal and perform the one-shot read-only sweep. If this verifier has already issued an audit for this stream, pass its exact highest-issued signed file as the final argument to `init`. Do not initialize a new journal to recover a missing sequence for an existing stream.

   ```bash
   AUDIT_DIR="$HOME/pinhive-audit-pilot"
   AUDIT_STATE="$AUDIT_DIR/renewal"
   node tools/preservation-renewal.mjs init "$AUDIT_STATE" "$AUDIT_DIR/roster.json"
   node tools/preservation-renewal.mjs check "$AUDIT_STATE"
   node tools/preservation-renewal.mjs status "$AUDIT_STATE"
   ```

   A sweep performs only offline Kubo identity, targeted pin and raw block checks. The Pi check uses one SSH connection with strict host-key validation and a dedicated forced-command key. A confirmed absent or corrupt copy is withdrawn. A timeout, changed identity or unavailable host carries only eligible v2 observations with their original times. A sweep with only transport failures stops without preparing a new draft. A successful renewal advances the 24-hour deadline only for copies checked again.

   After fixing connectivity or SSH authentication for an incomplete sweep, run the following from Git Bash. Use the existing journal. The retry requires five minutes since the last attempt, preserves the regular 12-hour schedule, and replaces only the unsigned draft. A pending signed audit blocks all sweeps. If it is too soon to retry, `nextRetry` gives the next eligible Unix timestamp in seconds.

   ```bash
   AUDIT_STATE="$HOME/pinhive-audit-pilot/renewal"
   node tools/preservation-renewal.mjs retry "$AUDIT_STATE"
   node tools/preservation-renewal.mjs status "$AUDIT_STATE"
   ```

2. The operator configured the Windows read-only task for 08:30 and 20:30 local time. It can start and continue on battery, leaves wake disabled, recovers missed starts, limits execution to five minutes, and ignores overlapping triggers. Its first scheduled run awaits verification. Use the example below only when creating a task on a new setup after qualifying the restricted SSH key as the task user. The tool reads the private journal directory's `ssh_config` and disables the agent. The task runs in the logged-in session and prepares drafts. Signing and publication stay under separate manual approval. The journal enforces the 12-hour interval in UTC. A late start can push the next eligible time past a trigger. A pending signed audit holds further sweeps until publication is confirmed or the expired audit is retired.

   ```powershell
   $repo = (Get-Location).Path
   $state = Join-Path $env:USERPROFILE 'pinhive-audit-pilot\renewal'
   $script = Join-Path $repo 'tools\preservation-renewal.mjs'
   $action = New-ScheduledTaskAction -Execute (Get-Command node.exe).Source -Argument ('"{0}" check "{1}"' -f $script, $state) -WorkingDirectory $repo
   $triggers = @((New-ScheduledTaskTrigger -Daily -At '08:30'), (New-ScheduledTaskTrigger -Daily -At '20:30'))
   $principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive
   $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
   if (Get-ScheduledTask -TaskName 'PinHive read-only audit renewal' -ErrorAction SilentlyContinue) { throw 'Review the existing task first.' }
   Register-ScheduledTask -TaskName 'PinHive read-only audit renewal' -Action $action -Trigger $triggers -Principal $principal -Settings $settings
   ```

3. To sign, run `status` again and review the outcomes, counts, draft digest and timestamps. Set `VERIFIER_KEY` to the approved dedicated key outside Git and `DRAFT_SHA` to the exact reviewed digest. Use a new output name that matches the displayed sequence. Signing records the exact envelope and CID in the durable journal before writing the export. The normal scheduler cannot sign.

   ```bash
   AUDIT="$AUDIT_DIR/signed-audit-1.json"
   node tools/preservation-renewal.mjs sign "$AUDIT_STATE" --approve-sign "$DRAFT_SHA" "$VERIFIER_KEY" "$AUDIT"
   ```

   If signing was interrupted after the state commit or the export already exists, use `node tools/preservation-renewal.mjs export "$AUDIT_STATE" "$AUDIT_DIR/recovered-audit.json"` to obtain the exact pending bytes. Retire an expired unpublished pending envelope with `node tools/preservation-renewal.mjs retire "$AUDIT_STATE" "$CID"`. Its sequence stays used. If a process left `audit.lock`, stop the scheduler, confirm its recorded process and all journal writers have exited, and remove only that lock before using `status`. An interrupted verification sweep can use `retry` after the cooldown. If state is missing, corrupted, or restored from a backup, reconcile the highest issued exact signed envelope before proceeding.

4. Only after publication approval, set `IPFS` to the MSI's existing Kubo executable, `CID` to the signed CID from step 3, and `VERIFIER_FINGERPRINT` to the approved roster fingerprint. Use the separately approved audit-only IPNS key alias and its canonical base36 public name in `AUDIT_KEY` and `AUDIT_NAME`. The following verifies the pending audit bytes and dedicated key mapping before storing the audit block, checking its offline readback and moving that name. [Kubo commands](https://docs.ipfs.tech/reference/kubo/cli/)

   ```bash
   (
     set -euo pipefail
     ipfs_local() { MSYS2_ARG_CONV_EXCL='*' "$IPFS" --api=/ip4/127.0.0.1/tcp/5001 "$@"; }
     test "$AUDIT_KEY" != self
     test "$AUDIT_KEY" != pinhive-founding-hive-pin-requests
     key_name=$(ipfs_local --timeout=12s key list -l | awk -v alias="$AUDIT_KEY" '$2 == alias { print $1 }')
     resolved_key=$(node --input-type=module -e '
       import { parseIpnsName } from "./js/gateway.js";
       console.log(parseIpnsName(process.argv[1]));
     ' "$key_name")
     test "$resolved_key" = "$AUDIT_NAME"
     pending=$(node tools/preservation-renewal.mjs status "$AUDIT_STATE" | node --input-type=module -e '
       import { readFileSync } from "node:fs";
       const {head} = JSON.parse(readFileSync(0, "utf8"));
       if (head?.status !== "pending") throw new Error("Expected a pending signed audit.");
       console.log(head.cid);
     ')
     test "$pending" = "$CID"
     calculated=$(node --input-type=module -e '
       import { readFileSync } from "node:fs";
       import { verifyPreservationAudit, RENEWED_AUDIT_SCHEMA, RENEWED_AUDIT_LIFETIME } from "./js/community-store.js";
       import { feedBlockCid } from "./js/gateway.js";
       const bytes = readFileSync(process.argv[1]);
       const audit = await verifyPreservationAudit(bytes.toString("utf8"), process.argv[2]);
       if (audit.schema !== RENEWED_AUDIT_SCHEMA ||
           audit.copies.some(copy => copy.observedAt + RENEWED_AUDIT_LIFETIME <= Date.now() / 1000)) {
         throw new Error("Expected fresh v2 observations.");
       }
       console.log(await feedBlockCid(bytes));
     ' "$AUDIT" "$VERIFIER_FINGERPRINT")
     test "$calculated" = "$CID"
     test "$(ipfs_local --timeout=12s block put --cid-codec=raw --mhtype=sha2-256 --pin < "$AUDIT")" = "$CID"
     test "$(ipfs_local --offline --timeout=12s pin ls --type=recursive --quiet "$CID")" = "$CID"
     actual=$(ipfs_local --offline --timeout=12s block get "$CID" | sha256sum)
     expected=$(sha256sum "$AUDIT")
     test "${actual%% *}" = "${expected%% *}"
     ipfs_local --timeout=30s name publish --key="$AUDIT_KEY" "/ipfs/$CID"
     test "$(ipfs_local --timeout=15s name resolve --nocache "$AUDIT_NAME")" = "/ipfs/$CID"
     node tools/preservation-renewal.mjs confirm-published "$AUDIT_STATE" "$CID"
   )
   ```

   If publishing is interrupted, reconcile the name before confirming. Retry using the same signed envelope and CID. Renewing the IPNS record alone cannot extend evidence timestamps.

5. Set `PINHIVE_DEV_AUDIT_SOURCE` to the reviewed JSON object with `name`, `fingerprint`, `checkpoint`, `sequence` and `schema`, then start the local site with `PINHIVE_FOUNDING_HIVE=0 npm run dev`. The override is served only by the loopback development server and leaves `js/config.js` unset. Use the first approved signed audit CID as `checkpoint` and `pinhive-preservation-audit-v2` as `schema`. Open **Storage → Community** and **Explore → The Living Hive** in a fresh wallet-free browser with IPFS Desktop disconnected from the browser. With both copies freshly observed, expect 2 nodes, 2 copies and 102 logical replicated bytes across one 51-byte CID. In DevTools Network, verify a readable `/ipns/<audit-name>` response and compare its returned audit to the journal head. A successful `/ipfs/<checkpoint>` response tests recovery by CID. To qualify fallback, use DevTools request blocking for just the primary audit IPNS URL in a fresh browser session and repeat once, leaving TLS, CORS and the expected verifier in place. Respect any reported cooldown. Return the browser to normal and use the same tab after a successful lookup to verify offline reload and eventual expiry. Keep the public source unset if a trusted verifier, audit name, or required route remains unqualified.

The journal and browser do not prove physical or administrative independence. Existing SSH credentials and the approved verifier remain trust boundaries. A compromised host can forge a claimed local check. Protect the verifier key and the journal with operator-only filesystem permissions. Keep the verifier key outside the scheduled task and expose no Kubo RPC ports. A recent observation describes the state at its recorded check, so a node may now be offline or have removed the pin.

For a local two-node pilot, also set `PINHIVE_DEV_AUDIT_LOCAL_GATEWAY=1`. This sends audit lookups to the existing Kubo HTTP gateway at `http://127.0.0.1:8080` from the browser. The loopback development server allows only the configured IPNS and checkpoint paths at that gateway. The normal audit verification and expiry rules still apply. Use a fresh guest window to avoid a saved gateway cooldown. The live signed audit populated both local dashboards without a wallet or file import. Public routes and automatic advancement remain unverified. The static release excludes the local gateway override and loopback access. [Operator verification](QUALITY_AUDIT.md#operator-verification-and-outstanding-checks)

#### Restricted SSH verification

The operator verified that the dedicated key can run the enrolled check and that arbitrary commands, shell access and the tested forwarding attempt are rejected. The following is the setup and rollback reference for an approved installation.

1. Keep your existing admin SSH key and session. In Git Bash on the MSI, set `PI_TARGET` to the existing journal's Pi `ssh` value. Generate the dedicated key only when approved. The unattended verification key has an empty passphrase and must be kept in an operator-only Windows account. The upload uses existing admin access and copies just the helper and public key.

   ```bash
   (
     set -euo pipefail
     mkdir -p "$HOME/.ssh"
     test ! -e "$HOME/.ssh/pinhive-audit-renewal"
     test ! -e "$HOME/.ssh/pinhive-audit-renewal.pub"
     ssh-keygen -t ed25519 -N "" -f "$HOME/.ssh/pinhive-audit-renewal" -C pinhive-audit-renewal
     ssh "$PI_TARGET" 'umask 077; mkdir "$HOME/.pinhive-ssh-setup"'
     scp tools/pinhive-verify-audit.sh "$HOME/.ssh/pinhive-audit-renewal.pub" "$PI_TARGET:.pinhive-ssh-setup/"
   )
   ```

   In PowerShell as the task user, apply and inspect the private key ACL. Any other explicit access needs review before using the key.

   ```powershell
   $key = Join-Path $env:USERPROFILE '.ssh\pinhive-audit-renewal'
   $owner = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
   icacls.exe $key /inheritance:r /grant:r "${owner}:(F)"
   if ($LASTEXITCODE) { throw 'Fix the private key ACL before continuing.' }
   icacls.exe $key
   ```

2. On the Pi in the existing admin session, set `CID` to the enrolled **preservation fixture** CID and `PI_PEER` to the Pi Peer ID already in the journal. Confirm the installed `ipfs` under `/usr/local/bin` or `/usr/bin` is administrator-owned. Run this Bash block as the existing non-root SSH user with sudo access. It leaves other authorized keys intact. Do not add the dedicated key to any other account or install it without its restrictions. [OpenSSH authorized key restrictions](https://man.openbsd.org/sshd#AUTHORIZED_KEYS_FILE_FORMAT)

   ```bash
   (
     set -euo pipefail
     umask 077
     stage="$HOME/.pinhive-ssh-setup"
     test "$(ipfs --offline --timeout=4s id -f='<id>')" = "$PI_PEER"
     [[ $CID =~ ^bafkrei[a-z2-7]{52}$ ]]
     IFS=' ' read -r type blob _ < "$stage/pinhive-audit-renewal.pub"
     [[ $type == ssh-ed25519 && $blob =~ ^[A-Za-z0-9+/]+={0,2}$ ]]
     mkdir -p "$HOME/.ssh"
     auth="$HOME/.ssh/authorized_keys"
     test ! -L "$auth"
     touch "$auth"
     chmod 700 "$HOME/.ssh"
     chmod 600 "$auth"
     if grep -Fq -- "$blob" "$auth"; then exit 1; fi
     sudo test ! -e /etc/pinhive-renewal/enrollment
     sudo test ! -e /usr/local/libexec/pinhive-verify-audit
     sed 's/\r$//' "$stage/pinhive-verify-audit.sh" > "$stage/helper"
     printf '%s\n' "$CID" "$PI_PEER" > "$stage/enrollment"
     sh -n "$stage/helper"
     sudo install -d -o root -g root -m 0755 /etc/pinhive-renewal
     sudo install -o root -g root -m 0644 "$stage/enrollment" /etc/pinhive-renewal/enrollment
     sudo install -D -o root -g root -m 0755 "$stage/helper" /usr/local/libexec/pinhive-verify-audit
     printf '\nrestrict,command="/usr/local/libexec/pinhive-verify-audit" %s %s pinhive-audit-renewal\n' "$type" "$blob" >> "$auth"
   )
   ```

3. On the MSI, create `ssh_config` beside the current journal's `state.json`. Substitute the host part of the enrolled SSH target, its verified hostname or IP, and the existing Pi account. Use the same already verified host-key entry as before. If your existing setup needs a specific `HostKeyAlias` or `UserKnownHostsFile`, carry the verified value into this file. Keep this file and the journal private. The renewal process uses only this SSH config, with agent and implicit identity files disabled.

   ```sshconfig
   Host <host-part-of-PI_TARGET>
       HostName <existing-verified-hostname-or-IP>
       User <existing-Pi-account>
       IdentityFile ~/.ssh/pinhive-audit-renewal
       IdentitiesOnly yes
       IdentityAgent none
       BatchMode yes
       StrictHostKeyChecking yes
   ```

   Run the following from Git Bash with the same `CID` and `PI_PEER` used for enrollment. For the existing 51-byte fixture a successful frame is 59 bytes including its header. Verify that the client lists only the dedicated identity file and no agent. The three negative tests must fail, including the remote forwarding test with an otherwise valid request.

   ```bash
   (
     set -euo pipefail
     AUDIT_STATE="$HOME/pinhive-audit-pilot/renewal"
     ssh_win="$(cygpath -u "$WINDIR")/System32/OpenSSH/ssh.exe"
     cfg="$(cygpath -w "$AUDIT_STATE/ssh_config")"
     audit_ssh() { "$ssh_win" -F "$cfg" -n -T -o IdentityFile=none "$@"; }
     request="pinhive-audit-v1 $CID $PI_PEER"
     audit_ssh -G "$PI_TARGET" | grep -E '^(identityfile|identityagent|identitiesonly|stricthostkeychecking) '
     test "$(audit_ssh "$PI_TARGET" "$request" | wc -c)" -eq 59
     if audit_ssh "$PI_TARGET" 'id'; then exit 1; fi
     if audit_ssh "$PI_TARGET"; then exit 1; fi
     if audit_ssh -o ExitOnForwardFailure=yes -R 127.0.0.1:0:127.0.0.1:9 "$PI_TARGET" "$request"; then exit 1; fi
     node tools/preservation-renewal.mjs check "$AUDIT_STATE"
     node tools/preservation-renewal.mjs status "$AUDIT_STATE"
   )
   ```

   The next eligible sweep should report `verified` for the Pi. The original 12-hour schedule and explicit retry rules still apply. The helper checks the enrolled node before and after the offline reads. The MSI verifies the exact block length and CID. This credential restricts SSH requests. It does not provide an RPC access-control layer or protect against a compromised Pi or administrator. Anyone holding the dedicated key can repeat this one check while the key and network policy allow it.

4. To roll back, disable the MSI schedule in PowerShell and revoke just the dedicated entry on the Pi through the existing admin session. Preserve the journal, regular SSH access and signed audits.

   ```powershell
   Disable-ScheduledTask -TaskName 'PinHive read-only audit renewal'
   ```

   ```bash
   sed -i '\|^restrict,command="/usr/local/libexec/pinhive-verify-audit" ssh-ed25519 [^ ]* pinhive-audit-renewal$|d' "$HOME/.ssh/authorized_keys"
   sudo rm -- /usr/local/libexec/pinhive-verify-audit /etc/pinhive-renewal/enrollment
   ```

### Operator manual-audit discovery check

1. Use the two-node readback and signing steps above to issue the first fresh audit. From the checkout, calculate its public CID and sequence without importing anything into Kubo. Set `AUDIT` and `VERIFIER_FINGERPRINT` to the signed file and separately authenticated verifier fingerprint.

   ```bash
   node --input-type=module -e '
   import { readFileSync } from "node:fs";
   import { verifyPreservationAudit } from "./js/community-store.js";
   import { feedBlockCid } from "./js/gateway.js";
   const [file, fingerprint] = process.argv.slice(1);
   const bytes = readFileSync(file);
   const audit = await verifyPreservationAudit(bytes.toString("utf8"), fingerprint);
   console.log(JSON.stringify({ checkpoint: await feedBlockCid(bytes), sequence: audit.sequence, fingerprint }));
   ' "$AUDIT" "$VERIFIER_FINGERPRINT"
   ```

2. After separate approval, the operator makes those exact bytes available at the chosen dedicated audit IPNS name and configures `{ name, fingerprint, checkpoint, sequence }` for the local trial. Keep the dedicated name and checkpoint distinct from the request publication. Use a wallet-free browser with IPFS Desktop disconnected. Open Community Storage or Explore and compare the pilot sample in both views. No file import should be needed.
3. In a fresh browser on an independent network, block one audit gateway at a time in DevTools and load the Storage workspace. Record whether the other name route supplies a fresh audit. Respect any `Retry-After`. After a successful check, block both audit hosts and reload the same tab. Verify that the cache is reauthenticated and that expiry clears the current counts. For a next-sequence withdrawal, verify that both views update and that the previous audit cannot replace it. Automatic issuance and renewal of fresh audits remain an operator responsibility.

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
