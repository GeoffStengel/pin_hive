# Pin Request Protocol v1

The site uses [EIP-712](https://eips.ethereum.org/EIPS/eip-712) and requests signatures with `eth_signTypedData_v4`. A request includes a public wallet address, CID, and title, so sharing the JSON shares that association. The signed envelope is portable between browsers.

## Domain and message

The domain is fixed to `{"name":"PinHive Pin Request","version":"1","chainId":1}`. The domain name stays fixed if the website is renamed. There is no domain verifying contract because the protocol is for off-chain requests. The token contract belongs to the message. The primary type is `PinRequest` and fields appear in the order below.

| Field | EIP-712 type | Rule |
| --- | --- | --- |
| `requester` | `address` | Ethereum address that must match the recovered signer |
| `cid` | `string` | Valid CIDv0 in unprefixed base58btc or CIDv1 in lowercase base32, up to 512 characters |
| `title` | `string` | Trimmed single-line title, up to 80 UTF-16 code units |
| `chainId` | `uint256` | JSON number `1` |
| `tokenContract` | `address` | MOOP at `0x75965be2a4c8ba0e9003a512c1914b71e4101ef0` |
| `requestId` | `bytes32` | Lowercase `0x` followed by 64 hex digits, generated with browser cryptographic randomness |
| `createdAt` | `uint64` | Unix seconds as a JSON number, with up to five minutes of clock skew allowed ahead of the verifier |
| `expiresAt` | `uint64` | Unix seconds as a JSON number, after creation and at most seven days later |
| `protocolVersion` | `string` | `"1"` |

The app creates seven-day requests. For a new request it normalizes an accepted CIDv1 multibase before review and records the original input CID locally when useful.

## JSON exchange and verification

The JSON envelope has four keys, `domain`, `primaryType`, `request`, and `signature`. `request` holds exactly the message fields above. The application checks the fixed domain and types from source. `signature` is a `0x`-prefixed, 65-byte Ethereum ECDSA signature. Verification recovers the signing address locally using ethers and rejects expired imports, malformed or changed payloads, and unsupported domains. The dashboard can still display a verified signature on a previously saved request after its expiration. Contract-wallet verification such as ERC-1271 is outside v1.

Imports are limited to 8 KB. Uploaded files must decode as valid UTF-8. Each object must have unique member names after decoding JSON escapes. The local store rejects duplicate signed request IDs. A CID may appear in multiple distinct requests. Future registries need their own durable replay checks because each browser controls its local catalog.

Before review, the wallet-enabled app requires [MOOP Access](SECURITY.md#moop-access). The short-lived ownership challenge uses a separate typed message and never travels with a Pin Request. Before prompting for the request signature, the app rechecks the selected Ethereum mainnet wallet's balance against 1 MOOP. After the prompt returns, it rechecks the same grant, account, network, balance and request lifetime before accepting the signature for local storage. Submission separately requires the original requester and another eligibility check. A locally prepared record can show this as a preparation-time observation. That observation and the optional ENS name are local metadata and are excluded from signed JSON exports. The Founding Hive verifies the requester and eligibility independently at acceptance. ENS uses the connected provider and falls back to the address when ENS is missing or requires an off-chain gateway.

**Disconnect wallet** ends the wallet session in the current tab and invalidates any pending review. The extension still controls its own connection permission. A signed envelope already awaiting local save can still be saved or exported.

Drafts, signed requests, and preferences are scoped to the browser profile and origin. Legacy data under `pinhive-catalog-v1` remains intact after migration to `pinhive-requests-v2`. Web Locks serialize updates across tabs in browsers that support them. Draft JSON exports are for local backup and the signed-only importer expects the envelope above.

The request workflow makes no IPFS content requests. The 100 MB target refers to the full recursive DAG. A future acceptance service will need to measure it. Public registry acceptance and actual pinning are separate steps described in the roadmap.

## Run locally

Follow the [local setup in the README](../README.md) to serve the static files. Use the same browser profile and origin to reopen its local catalog. The normal site uses the included browser bundle.

For automated checks, use Node 22 or later and run `npm ci`, `npm test`, and `npm run test:browser`. The browser suite opens headless Microsoft Edge by default. To use another Chromium executable, set the `PINHIVE_BROWSER` environment variable to its path. Run `npm run build:vendor` when changing the pinned dependencies.
