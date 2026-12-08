# PinHive release and rollback

The v0.9.28 candidate is a static website. The public artifact has no Kubo, companion, operator, ledger, or public Founding Hive submission service. Browser-local actions such as verifying an import, preparing an off-chain signature, saving browser data, and explicitly exporting JSON still work. Serving an artifact and approving a live deployment are separate operations.

## Build and verify locally

From the PinHive project directory, use the pinned Node-compatible lockfile and a clean, reviewed source copy. Node 22.15.0 and npm 10.9.2 were used for this candidate.

```sh
npm ci
npm ls ws --all
npm audit --json
npm run build:vendor
npm test
npm run test:browser
npm run release:build
npm run release:verify
```

Supply the original public publication JSON fixture through `PINHIVE_PUBLICATION_FILE` to run its exact-byte import/export regression without a skip. Use the independently verified revision-one bytes. Keep live keys, service credentials, and Kubo outside the test environment. Compare the regenerated vendor files with the reviewed release sources.

`release:build` reads the explicit paths in `tools/release.mjs`, rejects file links, and creates `release/pinhive-v0.9.28/`. It refuses to overwrite an existing output. Use a separate reviewed checkout with the same checkout line endings to reproduce it. `release:verify` checks exact paths, byte counts, SHA-256 hashes, and the expected policies. The ordered JSON has no path-dependent or time-dependent fields. Record the manifest digest from a trusted workstation before approving distribution. To check the retained v0.9.27 artifact using its original allowlist, run `npm run release:verify -- 0.9.27`.

```powershell
Get-FileHash -Algorithm SHA256 release/pinhive-v0.9.28/manifest.json
```

Publish **only** the contents of `site/`. It contains the entry HTML, CSS, referenced logo, frontend modules, trusted checkpoint module, checked-in browser bundle and attribution notices. The sibling `manifest.json` is release evidence and `headers.json` is an operator input. They stay outside the web root. Git exclusions protect developer files from staging. Packaging uses a separate positive allowlist and never copies a directory from the source tree wholesale. Review the approved frontend files for accidental secrets and verify the artifact from a separate copy before publishing. The manifest compares a set of bytes with a record. Record or distribute its digest through an authenticated channel separately from the artifact.

The 128 × 128 transparent PNG is a checked-in derivative for the header and favicon. The release copies its bytes and needs no image encoder. The original 1,254 × 1,254 PNG retains its embedded provenance chunk in source. Only the derivative is on the current public allowlist. The retained v0.9.27 artifact retains its original image and manifest.

## Canonical IPFS release importer

Use this approved specification to calculate the immutable directory CID of a verified release. Set `SITE` to that release's `site/` directory only. Keep `manifest.json` and `headers.json` outside the directory. Run the appropriate version of `release:verify` and check its manifest digest before hashing. Use a verified Kubo executable with its own version-matched disposable repository, an explicit `IPFS_PATH`, offline mode, and no daemon or API endpoint.

```bash
ipfs --offline --timeout=45s --cid-base=base32 add \
  --only-hash --pin=false --recursive --quieter \
  --cid-version=1 --hash=sha2-256 --raw-leaves=true \
  --chunker=size-262144 --trickle=false --wrap-with-directory=false \
  --inline=false --preserve-mode=false --preserve-mtime=false \
  --max-file-links=174 --max-directory-links=1024 --max-hamt-fanout=256 \
  -- "$SITE"
```

| Kubo | Verified encoding configuration |
| --- | --- |
| v0.36.0 | Set `Import.UnixFSHAMTDirectorySizeThreshold=256KiB`. The version uses legacy link-size estimation and links-first DAG-PB field order. The command selects balanced layout with `--trickle=false`. |
| v0.43.1 | Set `Import.UnixFSHAMTDirectorySizeThreshold=256KiB`, `Import.UnixFSHAMTDirectorySizeEstimation=links`, `Import.UnixFSPBNodeFieldOrder=links-first`, and `Import.UnixFSDAGLayout=balanced`. The command also selects balanced layout. |

Require a known release to reproduce its recorded root before using a different Kubo version or importer configuration. Verify the artifact again after hashing. Keep the manifest digest and directory CID together in the release record. The former identifies the verification manifest, and the latter identifies the UnixFS directory. [Kubo v0.36.0 importer settings](https://github.com/ipfs/kubo/blob/v0.36.0/docs/config.md#import) · [Kubo v0.43.1 field ordering](https://github.com/ipfs/kubo/blob/v0.43.1/docs/config.md#importunixfspbnodefieldorder)

| Release | Verified manifest SHA-256 | Reproduced UnixFS directory CID |
| --- | --- | --- |
| v0.9.27 | `2ae7850a711be348ca02f34c818b87198ced1145505ce87f1f23af271afb24ee` | `bafybeigrhedwezntzzdq23iitp5mu253ljlw6js3nxlx2hv5wm3z426wou` |
| v0.9.28 | `902d31d6ab8ca7c5b1c27d276185cdc0fed0c7e9a457dcc73cb31a927eb07572` | `bafybeiayat3atn7fox4a57auhgglerpq2pfdtxbrcxee2zht3ptjbohpiq` |

Both Windows AMD64 versions reproduced both CIDs on repeat runs. Hash-only calculation writes no release blocks or pins. Independent preservation still requires a separately approved recursive pin, complete offline readback, and manifest verification on a separate node. Public availability needs independent retrieval evidence. [Eight-run verification record](QUALITY_AUDIT.md#v0929-research-milestones)

## Host policy and origin

Use a dedicated HTTPS origin for the initial read-only release. Serve only the manifest paths, serve the proper MIME type for each path, allow GET and HEAD, and return 404 for unknown paths including `/api/hive`. Do not proxy or fall back to another application for those paths. Configure the headers from `headers.json` on the real HTTPS service and use revalidation for stable URLs. Switch whole versions atomically to avoid mixing HTML and module versions. HTTP should redirect to HTTPS. Confirm the final certificate, hostname and chain, and configure HSTS for the dedicated host after verifying HTTPS. The supplied policy has no subdomain inheritance or preload directive.

| Control | Where it is enforced |
| --- | --- |
| Same-origin scripts, styles and images; restricted gateway connections; blocked native form submissions and unreviewed destinations | CSP in the document and in the HTTPS response policy |
| No framing | HTTP CSP frame-ancestors and X-Frame-Options |
| No referrer | Document meta policy and HTTP Referrer-Policy |
| Restricted camera, microphone, geolocation, payment, USB and Local Network Access where supported | HTTP Permissions-Policy |
| No MIME sniffing and HTTPS transport policy | HTTP X-Content-Type-Options and HTTPS Strict-Transport-Security |

The public build changes only the HTML policy relative to source assets. The public policy omits loopback and denies native form submissions. PinHive handles trusted import, export and off-chain signing in its own code. It keeps untrusted content inert. Public host transport and frame protection must be measured at the final response. The browser source application's CSP permits the fixed companion address for the supported local-site workflow.

An IPFS CID subdomain or a dedicated DNSLink/IPNS hostname can give the site an isolated origin. Different CID subdomains also have separate browser storage and wallet permissions, so a new CID origin will not inherit an earlier origin's preferences. The gateway operator controls HTTP response headers, MIME types and TLS. Verify those before using a gateway for this beta. Shared path gateways put unrelated content on the same browser origin and are unsuitable for a wallet-capable PinHive deployment. Continue to distinguish external gateway navigation from the controlled offline Content Viewer. [IPFS gateway resolution styles](https://docs.ipfs.tech/concepts/ipfs-gateway/#resolution-styles) · [CSP specification](https://www.w3.org/TR/CSP3/)

## Verify the intended deployment after approval

1. Retain the previous immutable artifact, manifest, exact origin and header configuration. Confirm you can switch back without changing browser origins, publisher names or local node settings. Record the approved manifest's digest and release scope.
2. Deploy the selected artifact to the approved origin, then inspect its HTTPS response and redirects with normal certificate validation. In PowerShell, set `$origin` to the approved HTTPS origin without a trailing slash. Run the following and compare the headers with the candidate's `headers.json`. Verify that the stylesheet, entry module and checkpoint module also return their correct MIME types.

   ```powershell
   curl.exe --silent --show-error --head "$origin/"
   curl.exe --silent --show-error --head "$origin/js/script.js"
   curl.exe --silent --show-error --head "$origin/js/founding-checkpoint.js"
   curl.exe --silent --show-error --head "$origin/api/hive"
   ```

3. In a fresh browser profile without a wallet or pairing, open **Explore**, check the bundled checkpoint and import known publication JSON with its expected CID. Export the verified copy and compare its hash. Inspect the compact mobile, tablet and desktop layouts. Confirm that no loopback requests originate from the hosted app and that the private API path returns 404. Repeat with a disposable wallet in supported browsers for any wallet features in beta scope. Verify the correct origin, MOOP gating and typed-data approval, and cancel on any unexpected provider or network prompt.
4. In an existing disposable profile, retain a followed publisher, signed request and storage preference, switch the HTTPS origin back to the retained build, and reload. Verify the HTTPS policy, displayed version, and previously recorded state. Reapply the approved version and repeat. Keep host rollback separate from immutable IPFS content and the publisher's mutable IPNS pointer. Changing the web release does not require publishing a feed or moving IPNS.
5. Suspend an affected public release by switching the isolated web host to the verified previous artifact or a static maintenance response. Keep private services unreachable at the public edge. Preserve approved evidence and local state. Public intake must stay disabled through the Stage D gate.

## Independent reader and beta stages

Independent public discovery is **9 of 12**. Do the following once from a separate network using a fresh profile without a wallet or pairing. Keep the built-in revision-one checkpoint at `bafkreidkdeygq4velv6gdd6h2tktuhdwflrwitbwgkp3obtxt5kb633wia`.

1. Verify that the original IPNS identity resolves publicly to revision two, `bafkreifnr3f4fvbqmbot5gpaycxx5rjtvjw75bbf67is2vpmgaa2dxngd4`. Record the resolver, time and outcome. If a gateway responds with rate limiting, wait at least its Retry-After interval before the next permitted attempt. Avoid retries during failures.
2. Open **Explore** and let it advance automatically. Verify version two, the exact CID, and the trusted publisher without importing a snapshot or changing the built-in checkpoint. Record discovery separately from request expiration.
3. Only after successful advancement, open **DevTools → Network request blocking** and block `https://ipfs.io/ipns/*`, the configured name lookup path. Choose **Check Founding Hive publications** and verify that the app retains the exact revision-two publication and reports the failed refresh. Remove the block after the observation and honor any cooldown. [Founding Hive read-only verification](FOUNDING_HIVE.md#read-only-verification-after-the-update)

| Stage | Capability boundary and exit gate |
| --- | --- |
| A · Read-only hosted beta | Static artifact and exact origin/header gates, verified publication browsing, metadata and import. No local privileged access or public intake. Complete the independent reader checks before advertising automatic public advancement. Browser-local drafts and exports do not submit or publish anything. |
| B · Personal IPFS workspace | Start the verified local PinHive launcher, which serves the exact loopback origin. Pilot install, pairing, timeout, revocation, explicit pin approval, offline previews, inventory, storage and advisory bandwidth behavior. The hosted artifact continues to exclude local privileges. Test real node disk limits and recovery under separate approval before promising them. |
| C · Community volunteers | Require Stage B and independent retrieval and offline readback of a benign fixture on an unrelated node. Record voluntary confirmation, actual local preservation, and independent evidence separately. Use reporting and operator review before expanding participation. |
| D · Public Founding Hive intake | No public route before separate authorization and isolated intake infrastructure. Independently verify the signer and MOOP. Enforce queue, retrieval, rate, capacity and abuse limits at the service, with content review, legal readiness, approved live key backup and rehearsed ledger recovery. Keep Kubo and operator endpoints private. |

The disposable publisher recovery rehearsal is recorded separately. Live key backup, independent node testing, dedicated infrastructure, production deployment and public intake activation remain operator approvals. [Roadmap and gates](ROADMAP.md#public-beta-security-gates)
