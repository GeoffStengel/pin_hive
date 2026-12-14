# Windows distribution rehearsal

## Connect 0.9.37.41 · December 14, 2026

**Source only. No build, package, installation or launch is approved.** [Current plan](../../docs/BETA_REVIEW.md#current-windows-inputs-and-remaining-work). Gate B remains deferred and unpassed. Preserve the protected 67307f9192097c41 copy, account, offline notes, antivirus settings and quarantine. Keep both previous detection holds in force. Never reuse the retired harness. Stop on a security alert.

### Privilege and enrollment

The privileged host is the existing foreground Windows application running with the signed-in user's rights. Its private privileges are the ability to check the socket owner, consult named Windows credentials, check free space, issue narrow Ethereum reads and open protected application state. There is no administrator token, service, new port or separately installed Node requirement. A full-trust desktop MSIX still requires Windows publisher trust. The browser never gets a Kubo key, provider URI, filesystem path or generic host call.

The intended user installs IPFS Desktop separately, installs a trusted Connect package, opens it, checks the public Peer ID and authorizes a matching tab. MOOP proof is requested inside PinHive for protected operations. A private acceptance host has a separate **pre-enrollment dependency**. Windows Credential Manager targets use `PinHive.Connect/v1/<lowercase SHA-256 of public Peer ID>/<scope>` and generic UTF-16 values with local-machine or session persistence under this user. No wildcard enumeration or automatic daemon configuration. Do not use real credentials for offline qualification.

| Scope | Contract |
| --- | --- |
| read | Version, offline identity, traffic, pin listings and repository size. If Desktop requests access, use Settings → Kubo key, confirm the enrolled read key and verify again. |
| cache | DAG export with mandatory non-retrieval. Required alongside read for the private host. |
| volume | Independently confirmed fixed repository drive root such as `D:\`. Verify its physical mapping again after relocation. |
| retrieve | Separate bounded retrieving DAG export, only with the volume grant. |
| pin | A distinct cached recursive pin grant, only with retrieval and separate write consent. |
| ethereum | Optional reviewed HTTPS origin at port 443, root path, no login, query or fragment. The owner constructs chain ID, token precision and approved-account balance calls only. |

Each Kubo credential is a different 64-character lowercase hexadecimal bearer value. The owner checks the reviewed Desktop image, process start and server end of the established IPv4 socket for every release. Different values alone cannot establish the daemon's actual permissions. Prove each allowed path and prohibited cross-use, no ambient unrestricted access, and no network fetch on cache miss or cached pin. If Desktop cannot enforce that split, retain the hold and revise the integration. Never copy a general key or rely on the offline query parameter alone. A missing optional capability omits dependent actions. Wallet-free contribution needs no Ethereum endpoint.

**Outstanding engineering.** Give ordinary users a reviewed, consent-based way to obtain the independently scoped Desktop grants and trusted volume/provider bindings without manual vault setup. The application consumes existing grants only. No vendor credentials, RPC service, installation scripts or default network endpoints ship in the payload.

### Reproducible private package after separate approvals

Use the reviewed x64 PowerShell 7.4+ environment, project root, pinned SDK and logo inputs, authenticated Node 26.15.0 files from the retained project build, approved esbuild and Roslyn hashes. Recheck the 185-file inventory, 86 build/control inputs, 34-worker-input manifest and 49 embedded asset digests. Compare the retained upstream checksum/signature and four notices with the inputs. The runtime path below is the project copy. Keep the Gate B copy untouched.

Only after **build clearance**, run the following command in two independent clean build locations with identical reviewed inputs. Omit `-OperationalAcceptance` for the ordinary observer profile. That profile cannot activate the operational worker.

```powershell
$build = ./connect/build.ps1 -RuntimeDirectory ./connect/.build/67307f9192097c41 -VerifyReproducibility -OperationalAcceptance
$build | Format-List
```

Compare the nine files byte-for-byte. Require the same launcher, observer.cjs, website.cjs, operations.cjs, runtime/node.exe and Node, vendor, project and attribution notices. The launcher binds all worker and runtime hashes. Reject extra files, a differing graph or different bytes. Inspect the build metadata and hold for independent digest approval. Never promote a private launcher to distribution.

Only after **private packaging clearance**, use the four separately reviewed SHA-256 digests. These prompts accept public digests only. The package uses the private Operations.Lab identity. The tool normalizes two unsigned packs, compares the bytes, checks membership, block map, notices, tamper rejection and unsigned state. The first digest is a proposal.

```powershell
$pins = @{
  OperationalCandidate = $true
  CandidateLauncherSha256 = Read-Host 'Reviewed private launcher SHA-256'
  CandidateObserverSha256 = Read-Host 'Reviewed observer SHA-256'
  CandidateWebsiteSha256 = Read-Host 'Reviewed website SHA-256'
  CandidateOperationsSha256 = Read-Host 'Reviewed operations SHA-256'
}
./connect/packaging/private-msix.ps1 @pins -PrepareReview -Repeat
```

Repeat independently, compare all 13 mapped entries plus the two MSIX metadata entries, then perform the separate check below. Use the explicit `connect41` staging layout in reviewPayloadInputs. A missing worker or an extra legacy-profile worker must fail. Never install the unsigned laboratory package.

```powershell
$package = Read-Host 'Reviewed unsigned MSIX path'
$container = Read-Host 'Independently reviewed container SHA-256'
./connect/packaging/private-msix.ps1 @pins -VerifyOnly $package -CandidateContainerSha256 $container
```

## Integrated acceptance sequence

1. Require separate clearance for a specific digest, test identity, authorized disposable resources and independent isolation. Release the native execution hold only through the operator. Never treat source checks as permission.
2. Demonstrate standard-user install and onboarding with separately installed Desktop and no separate Node. Deny bad credentials, wrong process, port reuse, stale snapshot, wrong origin, replay, rejected comparison and expired grants. Prove the ordinary profile has no operational route.
3. Confirm exact volume and Kubo headroom, isolated provider and node identity. Confirm that unavailable grants remove actions, and deny cache-only reads with any external traffic. Check protected ACLs, no links, DPAPI user separation and retention through restart, update, rollback and uninstall. Exercise power cuts at each protected write and force mismatched, missing and rolled-back witnesses.
4. Use approved disposable fixtures for operational acceptance. Check guest, insufficient and verified states, account changes and revocation during consent. Retrieve uncached content once, verify a separate cached CAR, browse safely and prove zero automatic pins and zero external rendering requests. Deny a cache miss without network fallback. Exercise both pin decisions, contribution without wallet, exact recursive acknowledgment, both pin lists, third export and witnessed receipt. Interrupt before and after dispatch, reopen and verify no redispatch or inferred credit. Check signed publication lineage, capacity refusal, advisory accounting, pause, cancellation and cleanup.
5. Require independent security review, current browser and live wallet/IPFS qualification, long-running resource measurements, trusted signing, clean install, update, rollback, uninstall, host header checks and explicit release approval. No production authority derives from disposable tests.

Use the [signing draft and installation plan](../../docs/LAUNCH.md#windows-signing-submission-draft) for the next candidate. The historical unsigned MSIX 0.9.32.40 and the Gate A payload are distinct retained inputs. Neither includes all current functionality. No current production package has been built.

After authenticated release record and package inspection, compareDownloadChannels checks the exact versioned pinhive.xyz and GitHub locations and, when signed into the record, the IPFS mirror. It requires matching bytes in separate buffers and repeats expiry and withdrawal checks. An operator must still independently verify acquisition, redirects, CID traversal, Windows trust and release authority. The comparison does no retrieval and grants no installation or distribution authority.

## Historical read-only rehearsals

**Private, unsigned x64 lab only.** Never install or share the placeholder package. Never bypass Windows trust checks. The current Stage 40 payload bundles Node, has no native pin writer and does not include IPFS Desktop. Users install and start Desktop independently. Guest browsing must work without it.

## Reproduce and inspect

### Current local inputs and rights inventory

**Current retained build, December 13, 2026.** [Gate A 67307f9192097c41](../DEVELOPMENT.md#gate-a-result-67307f9192097c41), 0.9.32.40, 101,271,731 bytes, eight files. Fresh static length and digest comparison passed. No new MSIX, signer check or launch. The 7e64fac7c7ddabb9 payload below is historical.

**Branding decision.** The operator explicitly confirmed permission on December 13 to adapt and distribute the PinHive logo for the Windows launcher, installer tiles and download channels, including commercial use. The 128 px file and all three retained Stage 13 tile digests matched the pins below and in the private inspector. This permission covers the logo and these adaptations. Preserve the branding distinction from MIT and confirm the actual artwork in any final signed payload. It does not authorize enrollment, signing, publication or other third-party artwork.

**Staging comparison.** [reviewPayloadInputs](release-record.mjs) consumes twelve independently prepared staging path and lowercase digest pairs, the exact Node 26.15.0 SHASUMS256.txt bytes and an independently authenticated digest of that list. Require a single exact win-x64/node.exe match, four pinned notices and the complete case-sensitive inventory. The bounded parser expects canonical two-space, LF-terminated lines. Compare its manifest, payload and license digests to the independent inspection below. The checker has no downloader, signature verifier for the upstream list or installation authority. Synthetic list tests exercised substitutions, duplicate names, wrong platform, omitted notices and altered digests. Authenticating the upstream file with a trusted release key, confirming support and revocation, and inspecting a genuine signed package remain open.

Earlier read-only application `7e64fac7c7ddabb9`, 0.9.32.40, 101,267,600 bytes. Historical build command `./connect/build.ps1 -RuntimeDirectory ./connect/.build/609747984d01e709 -VerifyReproducibility`. Retain the pinned .NET Framework System.Security reference for Windows user protection. Both compiler passes matched. Launcher SHA-256 `7e64fac7c7ddabb995db807b7865677b596be8372b36c1efffc3293ff6f747b8`, observer `d268b20d1c59bbde946c7c7657631c07f2ab8dbf103ed5909db3c6ba4da74d78`, website `b9a78d51c0adc1e2e83240fe689ff13d16157c8cc2428bc1136e9a84d215664e`. No current MSIX. The older private package cannot stand in for this build.

The current source is newer. The executable hold covers builds, sign checks that run tools, installation and launch. Static release checks compare the builder and inspector pins for Node and its license, the original MIT license and installed dependency notices. These checks do not establish upstream provenance or redistribution authority. The two antivirus cases and signing prerequisites remain open.

For the next lifecycle run record whether Windows redirects LocalApplicationData under the selected package identity. With disposable samples only, verify encrypted history before and after update and forward rollback, refusal of another account or a damaged file, saving disabled on restart, and the actual retention and cleanup outcome after removal. Do not promise retention through uninstall. History is advisory and separate from the write journal.

Include a session-only read test in the clean-machine matrix. Exercise denial, explicit key entry, verification, clearing, expiry, restart and a changed daemon. Check that no credential is restored after relaunch, update, forward rollback or uninstall. Supply throwaway keys only on an approved disposable Desktop. Inspect logs and package data without recording values. A credential must never enter release materials.

#### Previous development payload

The preceding private read-only payload `609747984d01e709` (0.9.32.40, 101,259,410 bytes) used launcher SHA-256 `609747984d01e70908a6de71789b5a55c78b8b175f96cf4aaef95f248156c1d0`, observer `1aba0be5d9636d5950626ea2613645fec8512f507e571be427aed6a4a45541c7` and the same website. It had no bearer support.

Use `./connect/build.ps1 -RuntimeDirectory ./connect/.build/43c3fd6662f9ccc2 -VerifyReproducibility`. The updated, read-only development payload `58b84582dae71587` retained version 0.9.32.40. Eight files, 101,244,735 bytes. The two launcher and worker outputs matched. Launcher SHA-256 `58b84582dae71587832f4fbe8b67564350330300d284ce65406978caf5910a5f`, unchanged observer `ce45e5bb5175cfb1e03e8b8f8a4848e8b417f92071354a2e6925a74ac4c60a4b`, website `fb17aeb4f52b5b3221238e853339b6b0e180fe33e28b3dc31bdb274de680e65d`. No MSIX for this payload. Allocate a fresh, higher signed version for distribution. Never treat these two private builds as an update pair.

| Input | Local evidence | Still required |
| --- | --- | --- |
| Node 26.15.0 Windows x64 | Stage 11, Stage 13 and retained runtime bytes match `0f5adbd4ce3862a1e2105a32f0eeef8343ce57292547ca2e41b2f82ffb86dc73`. Builder checks this digest, Node notice, product version and embedded OpenJS Foundation leaf SHA-256 `4113cc520353b408827d9a28063cfe8d53bbce47a35c88e24c752f99a0b2e578`. | Authenticate upstream SHASUMS256.txt with a separately trusted Node release key, compare the exact win-x64/node.exe entry, confirm support and recheck signature, timestamp and revocation on the final runtime. Local copies and the embedded leaf cannot provide independent upstream evidence. |
| Vendor code | Ten locked packages. The multiformats 14.0.7 base-x source also credits 2018 base-x contributors and 2014–2018 The Bitcoin Core developers. The new notices preserve all previous bytes and add both credits, their source reference and complete MIT terms. Run `node tools/build-vendor.mjs --notices-only` to regenerate. The build, embedded website and future signed inspection use `6d24eeb4feec1d676bc65bb8ec1acb7368ee5b8dd9db516f592b36df90b72a1d`. | MIT selected for multiformats 14.0.7. Check the full MIT text, original package links and base-x notices in the final package. Do not infer a copyright holder from author metadata. Retained MSIX lacks the supplemental attribution. |
| Current public and local branding | Website, favicon and launcher use images/pin_hive_logo_128.png, identical to Stage 11 public/logo.png, SHA-256 `12a0966585f33a501b368b0583c08e38c7dba4a83a5daac9769ab0114aa9e532`. Stage 12 prepare-payload.ps1 scales this source onto RGB 17/32/35. Stage 13 retains StoreLogo (50), Square44x44Logo and Square150x150Logo. All three prior image hashes matched the private inspector pins. | Website, launcher, installer tiles and download channels confirmed above. Retain the source record and recheck final derivatives. Retain a separate record for any earlier site using pin_hive_logo_transparent_BKGD.png. No artwork rights are inferred from the source license. |

### Historical licensed 0.9.32.40 rehearsal

Earlier read-only build `43c3fd6662f9ccc2` contains eight files and 101,242,032 bytes. Native version resources report PinHive Connect, product and file version 0.9.32.40 and the approved copyright. Packaging uses `./connect/packaging/private-msix.ps1 -LicensedCandidate -Repeat` with that retained payload only. Never select this experimental identity for signing.

Two normalized packs matched at 40,573,829 bytes and SHA-256 `de948d23d2a8b50a730f58ddf30c493c73ecaed22f7afd195ed8f9104c44d564`. The initial run stopped on the unreviewed digest before receipt creation. The independently pinned follow-up checked twelve files, 101,272,211 payload bytes, 1,554 blocks and a negative tamper probe. Independent whole-entry hashing matched the block walk at `8b60f28a8d35cdffab6209ce576d8b3d3cd41a699a7ff3eb3527712d96576f8d`. SignTool accepted the retained Node binary and rejected the unsigned MSIX. Only the normalized private package remains in the new pack directory. Verify without rebuilding or installing with

```powershell
./connect/packaging/private-msix.ps1 -LicensedCandidate -VerifyOnly 'connect/.build/msix-434da8e0dd304e16932c4deb84095f61/PinHive-Connect-0.9.32.40-private-unsigned-x64.msix'
```

### Earlier private profiles

The default rehearsal still selects the original Stage 39B package. Add `-ResourceCandidate` to select the read-only Stage 40 layout `3aa12dc12e1b3118` for packing or verification only. This private selection is refused in signed inspection mode. It uses the same placeholder identity and version, so these artifacts cannot qualify an upgrade.

```powershell
./connect/packaging/private-msix.ps1 -ResourceCandidate -VerifyOnly 'connect/.build/msix-28f1cee6256244e99af39b6fae698f42/PinHive-Connect-0.9.31.40-private-unsigned-x64.msix'
```

Two normalized packs matched, 40,570,542 bytes and SHA-256 `05e310bfbfe59078e700b00cb539c355f2fd582c64cc60c9b3094f758016412b`. The initial digest review stopped before receipt issuance. Subsequent pinned verification passed ten payload files, 101,265,338 payload bytes, 1,552 mapped blocks and the negative tamper probe. The earlier profile refused this candidate. The bundled runtime signature passed. Signed inspection rejected expired metadata, incorrect length and the unsigned candidate. Never install, sign or distribute the placeholder artifact. A release requires a distinct approved identity and policy, verified licensing, positive publisher and timestamp tests, genuine clean-machine lifecycle evidence and separate owner authorization.

Use PowerShell 7.4+ at the application root. The script expects the retained six-file ba82539d9479de3e layout, Stage 12 Microsoft SDK tools and Stage 13 artwork in their original private directories. A checkout alone is insufficient. Verify the script and inputs against the reviewed record before execution.

```powershell
./connect/packaging/private-msix.ps1 -VerifyOnly 'connect/.build/<run>/<candidate>.msix'
# Only for a new reproducibility check
./connect/packaging/private-msix.ps1 -Repeat
```

[MakeAppx](https://learn.microsoft.com/en-us/windows/msix/package/create-app-package-with-makeappx-tool) packs the mapped files. Only unsigned ZIP date fields are normalized. Keep the two-build comparison, independent unpack, block and payload checks, rejected tamper probe, negative signature result and receipt. The local receipt is unauthenticated. Reproducibility here covers packaging fixed inputs on one toolchain. Require independent source builds and byte comparison before signing. Never normalize after signing.

## Signing decision and license evidence

The owner approved [MIT](../../LICENSE) for original PinHive and Connect source, Copyright (c) 2026 Geoff Stengel. The [MIT terms](https://opensource.org/license/mit) allow commercial use with the required notices. Keep third-party licenses, branding, logos, names, official identities and trademark questions separate. No trademark claim. Propose a short license and branding-scope link in README and a qualification status note in ROADMAP only after owner approval.

The retained private payload uses Node 26.15.0 x64. The executable and exact Node and vendor notices matched their earlier pins. Retain the full upstream [Node license and component notices](https://github.com/nodejs/node/blob/v26.15.0/LICENSE). Independently authenticate the matching upstream signed checksums, binary, security support and license before release. The prior Windows runtime signature and local hashes alone do not establish that full chain. Do not include Kubo, Desktop, Roslyn, SDK tools, esbuild or Playwright in the installer.

The release tests reconstruct all ten non-development dependency notices from the locked versions and installed license files. [Component inventory](ATTRIBUTION.txt) includes eight MIT packages, one 0BSD package and dual-licensed multiformats. Its installed LICENSE contains links only. The operator chose MIT for multiformats 14.0.7. See [website terms and artwork evidence](../../docs/PUBLIC_WEBSITE_CANDIDATE.md#rights-record). Verify preservation of the same notice, attribution and full MIT terms in the final signed payload. The separate tslib copyright file repeats the included Microsoft text. See the separate branding confirmation above. Verify any other icons or artwork individually.

The licensed layout includes the root LICENSE verbatim as notices/PinHive-LICENSE.txt and packaging/ATTRIBUTION.txt as notices/ATTRIBUTION.txt. It keeps the Node and vendor notices intact. The inspector requires all four and checks their exact digests plus the runtime. The new public asset set includes LICENSE and js/vendor/LICENSES.txt. Keep these in mirrors. Before distribution review asset provenance, confirm the upstream Node release checksums against trusted keys and check that the final payload preserves the reviewed multiformats MIT and supplemental base-x notices. Never publish the lab.

| Option | Expected signing cost and requirements | PinHive assessment |
| --- | --- | --- |
| [SignPath Foundation](https://signpath.org/terms) | Free upon acceptance. Already released, actively maintained OSS, acceptable dependencies, no commercial dual licensing, source-controlled automated build, MFA, defined roles and manual approvals, public signing and privacy policy. The Foundation is the publisher. | No released Connect MSIX or approved public build pipeline. Confirm full-trust packaging, redistribution and publisher continuity before applying. Do not release an unqualified package to meet eligibility. |
| [Microsoft Artifact Signing](https://azure.microsoft.com/en-us/products/artifact-signing/) | Basic USD 9.99/month for 5,000 signatures, USD 0.005 per additional signature. Azure account, billing, role separation, [public identity verification](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) for a supported organization or US/Canadian individual and a public-trust certificate profile. | Fallback only, subject to separate cost approval. Confirm public legal name, renewal, timestamping and rotation. Re-provision each approved leaf pin independently. |
| [Microsoft Store MSIX](https://learn.microsoft.com/windows/apps/package-and-deploy/code-signing-options) | Store-managed signing at no signing fee after certification. Developer registration, identity, certification and distribution terms apply. | Separate channel decision. Does not establish direct-download signing. |

Check prices and eligibility again before any commitment. No enrollment or submission. A different publisher can change package family and break update continuity. Verify subject, family and renewal strategy before the first signed release. Keep the Ed25519 release key independent from the Windows key. Require manual approval and a fresh digest for every signed build.

## SignPath Foundation enrollment checklist

First choice for direct downloads. Status is **not eligible on available evidence**. The [published conditions](https://signpath.org/terms) are labeled draft. Check them again before applying. Neither MIT nor a local reproducible package establishes admission.

1. Resolve the existing-release requirement with the Foundation after operator approval. Prepare the project home, repository, documented download format, release history and maintainer evidence. A private unsigned rehearsal is insufficient. Do not distribute an unqualified build to manufacture eligibility.
2. Establish rights for all distributed components including artwork. Record the original code license, dependency inventory, upstream Node signature, license grants and unresolved antivirus history. Confirm eligibility of the bundled runtime, logos and full-trust capability. Do not re-sign upstream Node or include private repositories, tools or drivers in the package.
3. Approve the Foundation as visible publisher. Obtain the exact subject independently before setting a production manifest. Confirm family continuity, rotation and exit plan. Microsoft Store distribution is optional. Ethereum release signing is deferred.
4. After separate repository approval, require MFA for the repository and signing account. Document authors, reviewers, manual signing approvers and incident contacts. Protect release refs, scripts and workflow changes. Document the application, privacy, actual network behavior, setup and removal choices. Prepare the required Code signing policy link, roles and exact attribution from the terms for the homepage and download pages. Never claim sponsorship before acceptance.
5. Replace machine-local build prerequisites with an independently reproducible pinned Windows build recipe. Authenticate runtime, SDK, compiler, lockfile and art inputs. Build only reviewed commits. Compare outputs and retain provenance. Stage a [GitHub trusted build](https://docs.signpath.io/trusted-build-systems/github) with a specific upload artifact ID and narrowly scoped submitter identity. Pin actions to reviewed revisions. Separate untrusted PR jobs from approval and signing. No workflow, app installation, secrets or permission changes have been made.
6. Enforce project name and exact product version metadata. Configure the [MSIX signing policy](https://docs.signpath.io/artifact-configuration/reference) for the reviewed path and publisher subject with SHA-256 matching the block map. Sign original executables only under the approved policy, then pack and sign the final MSIX. Verify actual signer, timestamp, revocation, payload and withdrawal state independently. Require manual approval for every release.
7. Present the above evidence and outstanding questions to the operator before the [application](https://signpath.org/apply), any submission or account setup. Confirm acceptance before provisioning the publisher. Qualify clean install, forward update, forward rollback, retained records and removal separately. Distribute identical verified signed bytes only after final release approval.

## Before a release

December 13 follow-up. The retained Stage 40 unsigned candidate again matched the package hash, 10 files, 1,552 blocks and payload digest `d99f05725d944766d10c8ba137ea15220267f51b9e3435ed2ac28ab28d72b67a`. Inspection refused expired metadata, incorrect length, a missing payload digest and a placeholder publisher before signature acceptance. The offline metadata verifier now stops waiting on a stalled iterator at cancellation or expiry. It requests cleanup without waiting indefinitely. Any real downloader must also abort the transport and enforce independent time and transfer limits. No signer, timestamp, installed family or clean Windows lifecycle was qualified.

Keep a separate evidence record per lifecycle case below. Capture the independently trusted publisher subject and signer fingerprint, family, before and after version and sequence, manifest and payload pins, installed package digest, Windows trust result, runtime launch result, retained journal count and head, consent reset and final recovery outcome. Keep private state outside release files. A missing pre-update floor or an unexplained change in journal head blocks acceptance. The disposable journal restart check covers only local data integrity.

1. Obtain owner approval for licensing, redistribution, third-party notices, name, publisher, package family, architectures, OS support and full-trust scope. Review runtime support, source, dependency locks, inventory, secrets and previous security detections. Exclude lab fixtures, private paths and unqualified writes. Use a separate production identity.
2. Obtain separate approval for enrollment. Keep signing keys in controlled signing infrastructure outside the workspace. Match the exact certificate subject to the manifest publisher. Verify payload signatures, sign the final MSIX with SHA-256 and trusted RFC 3161 timestamp, then independently [verify with SignTool](https://learn.microsoft.com/en-us/windows/msix/package/sign-app-package-using-signtool) using /pa /all /v. Check expected signer, timestamp, chain, revocation, identity, architecture, version, capabilities and payload hashes. Block unknown trust. Record the final signed length and SHA-256 separately.
3. Sign the canonical release record with an independent offline Ed25519 key. Provision its public fingerprint, publisher, identity, repository, trusted time, signed withdrawal policy and minimum sequence/version independently of downloads. Protect these across uninstall and restore. Treat missing or stale state as a stop. Rehearse rotation and revocation before launch. The offline verifier in release-record.mjs checks metadata and streamed bytes only. Enrollment, trusted persistent state, secure fetching and Windows validation are still required.
4. With publication approval, stage the signed package, record, detached signature, checksums and notices together. Verify the complete draft before publishing a versioned [immutable GitHub release](https://docs.github.com/en/code-security/supply-chain-security/understanding-your-software-supply-chain/immutable-releases). The HTTPS website should link the exact versioned asset from the signed record. No mutable latest link or silent update. Optional IPFS mirrors must resolve the recorded CID and yield identical signed bytes. Independently verify every channel. Fail closed on expiry, redirects outside approved hosts, truncation, replay, withdrawal or failed signature. Renew short-lived metadata through an authenticated channel before expiry, preserving immutable package bytes.
5. Keep download hosting separate from bridge authorization. Complete the [controlled HTTPS trial](../DEVELOPMENT.md#controlled-trial-on-pinhivexyz) with owner approval, deployed headers and clean browsers before trusting any public origin. Do not ship launch tokens or local node details in links.

## Signing preflight

Record the protected starting version and release sequence before package verification. Any observed change to either during transfer or before matching the Windows inspection invalidates the review, including a rollback that would still leave the candidate newer. Stop, establish the current installed state independently and start a fresh review. This check cannot detect rollback of the entire local installation and trust state before review begins.

Pass the same cancellation signal to verifyReleaseRecord and the underlying stream. Metadata expiry, withdrawal, policy changes, backward clock movement and cancellation are checked during consumption and at completion. The caller remains responsible for bounding the transport, stopping stalled reads and enforcing a trusted time source. No download or installation is performed by these checks.

Use the frozen result of verifyReleaseRecord for the exact version, digest and expected length. Compare its identity, publisher and architecture to the separately provisioned Windows policy. Recheck expiry and withdrawal before inspection and installation. Discard results on trust changes. A verified release record does not authorize a Windows installation.

After authenticating the release record, use the retained pinned SDK on a controlled verification machine. Obtain the expected signing certificate SHA-256 (DER), exact subject, reviewed manifest digest and identity independently. Never derive the trust pins from the file under review. The private script defaults to packaging, so use the explicit inspection switch.

```powershell
$inspection = @{
  InspectSigned = $candidatePath
  PackageSha256 = $authenticatedPackageDigest
  PackageBytes = $authenticatedPackageLength
  RecordExpiresMs = $authenticatedExpiryUnixMilliseconds
  ManifestSha256 = $reviewedManifestDigest
  PayloadSha256 = $reviewedPayloadDigest
  ProjectLicenseSha256 = $approvedProjectLicenseDigest
  SignerSha256 = $approvedSignerDigest
  Identity = $approvedIdentity
  Publisher = $approvedSubject
  Version = $authenticatedVersion
}
./connect/packaging/private-msix.ps1 @inspection
```

The script pins the existing SDK tools and takes a read lock through verification. It checks file integrity, SignTool exit status including timestamp warnings, Windows signature status, signer certificate, exact x64 manifest identity, payload inventory and block hashes. It performs no installation. The private unsigned candidate failed at SignTool in the previous rehearsal. No positive signed sample has been qualified. Verify timestamp policy, current revocation evidence and operating system support separately. Repeat all checks immediately before installation against the same bytes. Stop on any discrepancy or unknown state.

Compute the independent payload pin from the reviewed staging files, including the final manifest, notices, artwork, launcher, workers and bundled runtime. For each of the twelve signed payload paths in ordinal order, concatenate lowercase SHA-256 of the file bytes, two spaces, the exact case-sensitive slash-separated path and LF. Hash the resulting UTF-8 bytes without BOM with SHA-256. Compare against a separate review of the final locked archive. Never take the expected value from the candidate under test. A version or publisher change alters the manifest and therefore this digest. Review a new pin for every manual update and forward rollback. The signed profile requires AppxSignature.p7x and the two pack metadata entries outside the payload. Unexpected entries require separate review before changing that profile.

The retained unsigned resource candidate yielded payload digest `d99f05725d944766d10c8ba137ea15220267f51b9e3435ed2ac28ab28d72b67a` from both the block walk and independent whole-entry hashing. This digest is private test evidence only. Rehearse retaining the original installation floor and any trusted journal prefix outside the replaceable package through update and uninstall. Verify the previous prefix before enabling writes after restart. Missing protected state must block an upgrade or reinstall from silently becoming a new installation. Persistent independent storage and that lifecycle remain unqualified.

## Clean-machine evidence matrix

For installations retaining an advisory resource profile, use `reviewStoppedUpdate` in observer/history.mjs. Supply the node-bound profile and independently approved settings, the paths and Kubo version below and the phase. Keep the returned evidence separately. On reopening compare the exact profile digest as well as the journal evidence. A fresh-process rehearsal detected an older valid profile and retained an unresolved intent. No monitoring, removal, update or write is authorized by this check. The isolated test used two Node processes and temporary protected directories. The operating system package manager was never invoked.

For a planned update, rollback or reinstall, stop all journal writers. Have the trusted host call `reviewRetainedState` in `connect/pinning/journal.mjs` with the journal directory, node hash, Kubo version 0.43.1, separate protected retention directory and phase `before`. Keep the returned evidence independently protected outside the package and affected trees. Before resuming, use the same identity and directories with phase `after` and supply that evidence as `prior`. Require an exact match on schema, head, entry count, unresolved count and recorded bytes. Stop on missing evidence or mismatch. A matching unresolved record still needs independent reconciliation. The comparison grants neither writes nor removal. Synthetic tests cover the comparison only. Clean-machine retention, loss of all copies and abrupt power failure remain open.

Use a dedicated spare physical Windows PC with an already-clean supported installation, current trust roots and an ordinary user account, separate from the development host. Obtain owner approval for that machine, signed build and any external trust or retrieval checks. Record OS build, policy, publisher, signature, package family, initial state and each outcome. Do not import a test root, disable antivirus or bypass warnings. Begin without Node or Desktop, then test an independently installed Desktop against disposable data only under separate authorization.

**Proposed records choice before uninstall.** Default to “Keep my local records for reinstall”. Offer a separate “Remove my personal records” workflow with explicit inventory and confirmation. Explain loss of history, preferences and possible inability to reconcile outstanding work. Never remove pins, Desktop data or release trust state. Stop for unresolved or inconsistent evidence before removal. Exit and revoke access in both cases. Ordinary Settings uninstall may offer no prompt, so keep records outside package-managed storage by default and qualify a separate pre-uninstall control. No erasure control or uninstall hook is enabled here.

For an offline manual update review, pass the original verified metadata result, the trusted PowerShell inspection output and the original result from `reviewPayloadInputs` to `compareInspection(record, inspection, policy, floor, now, staging)`. Supply current root, repository, identity, publisher, withdrawal set and lowercase SHA-256 pins for signer, manifest, payload and project license from independent policy. Include the authenticated checksum list digest in `policy.reviewedSumsSha256`. Reconstructed staging objects or a different list, manifest, license or payload fail comparison. Supply fresh trusted Unix milliseconds and the latest accepted version and sequence. Reject disagreement, time regression, expiry, withdrawal or a superseded candidate. The check compares reports only. Never trust downloaded reports, update the floor based on a rehearsal or install from a previously inspected path without checking the actual bytes and signature again. No trusted signed candidate has passed here yet.

Keep the original frozen JavaScript verification result in memory throughout the review. The comparison rejects serialized copies, including matching JSON, and requires a fresh verification after process restart. This check covers the metadata and byte verification stage only. Obtain Windows inspection output directly from the trusted inspector in the same review. An arbitrary report cannot establish signer trust.

The inspector now requires the authenticated length and record expiry in UTC Unix milliseconds. It checks the locked file length, constrains the initial window to seven days and rechecks wall time and elapsed time before signature verification and after manifest inspection. The unchanged unsigned package passed the private structural test. Separate negative checks rejected expired metadata, a one-byte length mismatch and the unsigned signer case. These tests do not exercise a trusted signing chain.

Use a fresh standard-user test account per OS and record the Windows build, architecture, App Installer version, package family, prior and resulting versions, release sequence, artifact digest and outcome. Record only aggregate recovery results. Keep test journals, launch links and node identifiers out of reports. Require an independent reviewer to match the record to the authenticated artifact.

| Starting condition | Exercise | Required evidence |
| --- | --- | --- |
| No Connect, Desktop or global Node | Install, launch, browse, exit | Only Connect installed, bundled runtime passes, no node access or consent |
| Prior approved version, isolated data | Manual update, deny a replay and older release | Family unchanged, original journal and counts preserved, fresh grant required |
| Prior version with unresolved intent | Interrupt update in a designated recovery environment | One usable version, no automatic dispatch or duplicate receipt |
| Withdrawn build | Apply approved forward rollback | Higher sequence and version, same family, readable data and rejected withdrawn digest |
| Installed, then uninstalled | Reinstall with existing independent state | No listener after exit, original release floor and journal retained, no reused grants |

## Offline comparison boundaries

December 13, 2026. Two host-supplied unsigned byte ranges can be checked with `compareUnsignedBuilds`. Each input must carry a distinct staging review of the 12 required files, the same independently reviewed runtime checksum list and identical payload digest. The unsigned buffers must be non-overlapping and match exactly. Separate machines, toolchain provenance, archive validity, upstream signatures and signing rights still need independent evidence. Never normalize signed bytes.

After an independently approved installation, `compareInstalledState` accepts the original in-memory inspection comparison once. The trusted host must independently establish installed identity, publisher, architecture, version, original package digest, signer, manifest, payload, project license, Windows trust and consent reset. Recheck current policy, unmodified starting floor, withdrawal, time progression and expiry. Reject copied, stale or failed reviews and reverify after restart. A successful comparison returns only a proposed next floor. The application must separately reconcile protected data, check the family, resolve interrupted operations and qualify an atomic protected floor update. No code here installs a package or commits a floor.

The 14 local release-record cases passed with project files, installed notices, ephemeral keys and synthetic byte streams. No real MSIX, upstream signature, enrollment, Windows trust or installation test was performed in this checkpoint.

## Standard user acceptance plan

Use clean supported Windows installations after approval. Record OS, previous version, verified digest, outcome and recovery for each case. Keep real repositories out of qualification.

- **Install.** Verify all gates above before opening the signed MSIX in App Installer. Confirm the publisher and version and cancel unexpected prompts. Check Start launch, single instance, exit, runtime integrity without global Node, guest mode without Desktop and explicit connection to an isolated test node. Confirm no automatic startup, node setup or prior consent.
- **Manual update.** Close Connect after operations settle. Preserve protected journals and settings independently of replaceable package files. Check free space and verify a higher version with the same family and increasing record sequence. Use the [Windows package update flow](https://learn.microsoft.com/en-us/windows/msix/app-package-updates). Recheck identity, runtime, authorization reset and history. Test cancellation, interrupted install, full disk and corrupt packages. Recover pending installs against protected state before accepting further updates or writes.
- **Rollback.** Withdraw the affected digest and disable its downloads. Rebuild known-good reviewed code with compatible data readers, a higher version and fresh signed sequence. Repeat verification and update checks. Block incompatible state and preserve unresolved intents for investigation. Never force a downgrade or replay writes.
- **Uninstall.** Disconnect and exit. Use Settings → Apps → Installed apps → PinHive Connect → Uninstall. Confirm shortcuts, listeners and processes are gone. Check Desktop, pins and independent recovery state remain intact. Verify reinstall cannot restore consent, reset the release floor or duplicate credit. Do not reset data or unpin content.

None of these installation or distribution steps is qualified by a successful private pack.
