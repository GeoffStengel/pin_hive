# Windows distribution rehearsal

Current application and private package hashes are in [portable Windows distribution](../../docs/PORTABLE_WINDOWS.md). The unsigned portable candidate is 0.9.41.58. The authenticated website download remains 0.9.41.57. See [portable signing and renewal](../../docs/PORTABLE_WINDOWS.md#owner-release-process) for the Node-based ZIP workflow. The .51 pairing result and .52 expiry correction are in [native acceptance](../tests/NATIVE-ACCEPTANCE.md#portable-session). Microsoft signing applies to the retained MSIX option. The earlier .51 instructions below describe the previous checkpoint.

## v0.9.41 portable candidate

From master in the verified PowerShell 7 host, the two independent processes used the following command with A then B in fresh output folders.

```powershell
& ([Environment]::ProcessPath) -NoProfile -NonInteractive -File ./connect/build.ps1 -RuntimeDirectory ./connect/.build/67307f9192097c41 -RuntimeDistribution ./connect/.build -VerifyReproducibility -OperationalCandidate -ComparedBuild A
```

The compiler checks the exact source graph, embedded assets, packaged runtime, provider profile and Desktop tuple. The two Kubo guarantees for cache grants and direct recursive pin remain false. Only reviewed CAR export and guarded import paths are supported. A release build does not constitute user consent to an operation or approval to distribute. Follow [the current ZIP process](../../docs/PORTABLE_WINDOWS.md#owner-release-process). The .54 private MSIX and earlier signing instructions below are historical.

## v0.9.40 operational build and signing

### One owner decision list for 0.9.40.51

The current Windows x64 application is a private development build. The owner approved disposable Desktop testing. Connect found Desktop and calculated the verified test fingerprint. The native approval step remains open. See [the acceptance record](../tests/NATIVE-ACCEPTANCE.md). Do not distribute or install the private package. Earlier instructions about establishing a separate environment are retired. Keep the existing account and security settings.

| Final output under connect/.build | SHA-256 |
| --- | --- |
| `0.9.40.51/A/8eae6aff678035db/PinHiveConnect.exe` and matching B | `8eae6aff678035db625762c517b8a97dd6a0244da779b49f0420abd37787c168` |
| Nine-file inventory, 102,411,381 bytes per folder | `05fedd311cae90dce95e459d57d05312437658b2d42b6401f2557335da6f096b` |
| `msix-6d248ad90ccc4dd6aaf87c750d2a5a4a/PinHive-Connect-0.9.40.51-private-unsigned-x64.msix` | `a75180a9ffec55f1ba1b95d0fa121f0f08a0bd41fe27eeb6e1c501aa125e13c3` |
| Same filename in `msix-02cfd04df6c2423e99cfe719bcd5a24e` | Same 41,285,825 bytes |
| 13-file package inventory, 1,573 blocks | `510f57ebed2abc4d52be3c72a8711b4460861d3fee19bdebaf16a960307d5e81` |

The application needs its complete folder, including the bundled Node runtime. Both private launcher IDs from this assignment are barred from signing. Neither the old .49 nor this .51 development profile is a release input. The release matrix remains unchanged. Do not claim provider or live Desktop qualification from the disposable tests.

### MSI qualification and build order

Use PowerShell 7 from master. Verify active protection and the pinned host, then inspect the exact inputs. Compile only into fresh outputs. Each pass runs a second deterministic compile internally. Separate processes must produce identical files. Never replace a prior output to make comparison succeed.

```powershell
$node = './connect/.build/67307f9192097c41/runtime/node.exe'
& $node tools/release-evidence.mjs windows-inputs
& ([Environment]::ProcessPath) -NoProfile -NonInteractive -File ./connect/build.ps1 -RuntimeDirectory ./connect/.build/67307f9192097c41 -RuntimeDistribution ./connect/.build -VerifyReproducibility -DevelopmentCandidate -ComparedBuild A
```

After checking A repeat for B. Compare both complete folders using `compareApplicationFolders`. Verify launcher metadata, worker pins and both inventory hashes. The development packer accepts only those four pinned hashes with `-OperationalCandidate -ComparedBuild A -PrepareReview -Repeat` and then B. Repeat `-VerifyOnly` with the independent container hash. Compilation, packaging, execution and publishing are distinct decisions.

For the [native acceptance sequence](../tests/NATIVE-ACCEPTANCE.md#first-run-and-first-witnessed-pin-on-the-msi), use an explicitly authorized disposable node only. A test connection needs a fresh development decision bound to the same read grant, node and process. That decision never authorizes a particular operation. Preserve native consent, sealed accounting, independent MOOP checks where applicable and post-write readback.

### From two application folders to signing inputs

Before a public build, the owner reviews the exact Desktop and provider evidence and commits the approved graph. Use `operationalProposal` to reproduce the full provider policy and separate matrix commitment. The compiler expects the exact reviewed hashes in source. Keep production false and both daemon guarantee flags false. Do not set flags on the basis of the development build. Compile the independently approved `-OperationalCandidate` twice into `connect/.build/qualified/VERSION/A/ID` and B. The private development prompt and trial binding are excluded. Require the release description and independent input comparison.

### Microsoft enrollment

Use [Microsoft’s setup guide](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) and the [Azure portal](https://portal.azure.com/). This is a paid service. Check eligibility, the name that will appear publicly and current charges before creating a resource.

1. For an individual in the US or Canada, use an Azure subscription with **Individual** billing. Check that the legal name and sold-to address match the government ID. Use the organization route if publishing for an eligible legal entity.
2. In the subscription open **Resource providers** and register `Microsoft.CodeSigning`. Create an **Artifact Signing** account using the Basic tier. Save the account name and regional endpoint.
3. In that account grant yourself **Artifact Signing Identity Verifier** through Access control (IAM). Under **Identity validations** request **Public Trust**, choose the right identity type and complete Microsoft's verification personally. Keep ID, billing and sign-in information in Microsoft's flow.
4. Once approved, create a **Public Trust** certificate profile for the approved identity. Grant **Artifact Signing Certificate Profile Signer** to the designated signer at profile scope. Keep the exact subject, account, region and profile name for packaging. Do not paste secrets into the repository or chat.

### Owner release command

In Git Bash from master the two read-only checks are `bash ./tools/sign-connect.sh -Identity` and `bash ./tools/sign-connect.sh -WindowsCheck`. Neither needs a global PATH change. The first uses pinned Node. Windows inspection uses PowerShell 7.4+ or the installed hash-checked fallback. If the fallback changes, review the new runtime first. A successful preflight cannot establish Azure enrollment.

The approved Ed25519 SPKI SHA-256 is `1d94f742f5961b08618006c1d2e76f12083ea96a60b98ad13b848f5324e8e37a`. Check it with `./tools/sign-connect.ps1 -Identity`. It authenticates canonical PinHive metadata. Windows checks its own timestamped package signature. Wallet signatures prove account control and are separate from mainnet MOOP eligibility.

1. Use PowerShell 7.4 or later. Keep the owner's reviewed **public inputs only** in ignored `release/connect-policy.json`. Start with the JSON fields `operationalVersion`, `buildId` (16 lowercase hex), `inventorySha256`, `identity`, `publisher` (exact certificate subject), and `withdrawn` (array of denied package hashes). Use lowercase SHA-256. Run `./tools/sign-connect.ps1 -Review` to compare both qualified folders with the approved inventory, pinned assets and runtime sums. Independently verify the reported `manifestSha256`, `payloadSha256` and `projectLicenseSha256` before adding these three fields to the policy. The owner tool fixes the repository and release root. Never derive approval from the downloaded package.
2. Run `$pins = ./tools/sign-connect.ps1 -Inputs` and `./connect/packaging/private-msix.ps1 @pins -SigningInput -RuntimeDistribution ./connect/.build -ComparedBuild A -Repeat`. Repeat independently with B and compare the outputs. Record the two distinct generated folder names as `passA` and `passB`, the common `unsignedSha256`, Azure `account`, `profile` and `region` (the endpoint prefix such as `eus`) in the ignored policy. Follow [Microsoft's x64 client instructions](https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-signing-integrations). Set `PINHIVE_SIGNING_DLIB` to the trusted full path to Azure.CodeSigning.Dlib.dll and `PINHIVE_SIGNING_DLIB_SHA256` to its independently verified digest. Use the official client with its dependencies intact. Run `bash ./tools/sign-connect.sh -WindowsSign` only after review. It verifies both packages, asks for confirmation, signs a new copy, checks timestamp and publisher, and reports the signed package and leaf hashes. Never use partial output after an error.
3. Add `signerSha256` (leaf DER), `packageSha256` (final signed bytes), `floor` (object with previous version and sequence), `sequence`, `issued` and `expires` to the local policy. Both sequence and version must advance. Times use integer UTC milliseconds with at most seven days of validity. Verify the previous trusted state independently.
4. In the owner's interactive PowerShell session only, configure `PINHIVE_OPENSSL` and `PINHIVE_OPENSSL_SHA256` for a trusted OpenSSL 3 executable and `PINHIVE_SIGNING_KEY_FILE` for the external encrypted key's filename. Do not put secret values in environment variables, arguments, logs or this repository. **Only after Windows signing and independent approval**, run `./tools/sign-connect.ps1 -Sign`. Inspect the exact record before confirming. OpenSSL alone handles unlocking. The tool locks the package, checks its actual signature, timestamp, publisher, manifest and payload, then verifies the detached Ed25519 signature before writing the public proof under `release/RECORD_SHA256.json`. It never installs, uploads or publishes.
5. After local signature and lifecycle verification, the owner publishes the exact versioned GitHub asset and detached proof. The approved .40 Pages inventory has no proof route. A new reviewed metadata route and rollback are required first. Run `bash ./tools/sign-connect.sh -Downloads` to fetch both channels without credentials, check the bytes and signature again, and prepare proposed HTML and startup inputs. Captures are under `release/downloaded-RECORD_SHA256/`. The command never edits Pages. Review the new inventory, source, expiry and rollback before activating the link. The Git Bash equivalent for the preceding metadata step is `bash ./tools/sign-connect.sh -Sign`.

### Further signing references

The PinHive identity step is complete. Only the public key is in source. Earlier records below this section are historical.

2. **Windows identity.** Check [Microsoft eligibility and setup](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) before starting billing. Individual Public Trust needs US or Canada residency, an Azure subscription with Individual billing, matching legal name and address on government ID, and the required identity verification. Review public certificate fields and privacy before proceeding. Organizations have different geography and verification requirements. After purchase authorization register Microsoft.CodeSigning, create the [Basic account](https://azure.microsoft.com/en-us/products/artifact-signing/), assign Identity Verifier, validate the public identity, create a Public Trust profile and grant Certificate Profile Signer only to the authorized signer. Use its exact subject for the manifest Publisher. Pin the actual leaf DER SHA-256 from independently authenticated signing evidence per release. Microsoft rotates short-lived certificates.
3. **Signing tools.** Reviewed SDK SignTool, .NET 8 and x64 Visual C++ are present. The [Microsoft client Dlib and authentication setup](https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-signing-integrations) still need clearance. Use a separately approved signer environment. Sign the reviewed normalized MSIX with SHA-256, the verified profile and Microsoft's RFC 3161 timestamp, then independently verify SignTool /pa /all /v /tw, publisher, leaf, timestamp, manifest, all blocks and the 13-input payload. The [free SignPath Foundation alternative](https://signpath.org/terms) requires project acceptance, an existing release, license and build review, MFA and policy disclosures. It names the Foundation as publisher. A self-signed MSIX would require local trust changes and cannot establish public publisher identity.
4. **Distribution order.** Prepare the exact versioned MSIX and detached canonical record using prepareReleaseRecord. Separately authorize an offline Ed25519 signature over the exact record bytes. Use verifyInstallerFile, signedInspectionInputs, InspectSigned and compareInspection before any distribution. Check trust and hashes again after copying or downloading. Installation requires a separate decision. Test install, update, revocation, uninstall and recovery before public release. A successful verifier never grants an install, a launch, node authority or publication.
5. **GitHub and Pages.** Use the exact GitHub Releases name and URL derived from the record. Verify copies before public promotion and again at the served endpoints. prepareDownloadIntegration returns proposed index and startup inputs plus the independently pinned proof, after checking both copies. It performs no writes. The v0.9.40 site deliberately excludes this ninth asset. Before activation, review the exact proof path, application source, allowlist, manifest, rollback and refreshed hooks together. Verify the download without a wallet and compare the downloaded package again using verifyWebsiteInstaller. Keep the seven-day proof limit. Refresh signed evidence and its website pins before expiry or the link closes. Never let an expired or withdrawn release remain actionable.

## Historical Windows handoff

The remaining sections preserve earlier decisions and test records. Their execution, environment, signing and packaging instructions are superseded by the [current workflow](#v0940-operational-build-and-signing). Do not follow the old guest setup or launch older copies.

16 December 2026. The owner completed the .38.49 checkpoint at `4102866`. The [decision below](#connect-093849-decision) is historical. Its two approved folder builds have already been used. Keep its original scripts, inputs, 99-file commitment and results as evidence. No authorization carries over to new packaging source.

The independent A and B outputs are in `connect/.build/0.9.38.49`, each in its own pass directory under ID `42c8a0e6fb43d62b`. Both nine-file inventories still match their records, 102,395,224 bytes per folder. Inventory SHA-256 `B3A7EDC636DCF0A4E12A29CF31788EA013B31BC1FA6179016AB2897D5FCA3226`. Launcher SHA-256 `42C8A0E6FB43D62B3D9AC342FDF165FFCFF05EA7EC635CD3857E243083E22309`. Bitdefender was clear through both passes by owner report. No claim of clearance for a future run. Preserve the three quarantine records.

**Use the folder first.** Follow [the witnessed run](../tests/NATIVE-ACCEPTANCE.md#first-run-and-first-witnessed-pin-on-the-msi). No more lab packaging is needed for startup. Launcher.Main accepts no arguments. Welcome starts the static worker. ReadAccess checks the exact Desktop socket. OperationalAccess emits read/local because the native provider flag and the owner export and import flags are closed. The default worker rejects the content binding independently. No Windows installer, website grant or settings change turns those flags on. The personal route needs independent Ethereum evidence. The signed-request contribution route can operate without Ethereum after content qualification. Neither route is currently active. The 32 MiB transfer and 1 MiB preservation defaults are private Connect allowances. They do not cap unrelated Desktop traffic, filesystem overhead or total node usage.

**Worker remedy integrated in development only.** In the separate local `release/PinHive-qualification-through-0.9.40.zip#/Connect-0.9.38-worker-review` folder, worker.patch and review.json retain the first tested source delta. The development controller now waits for each broker or data write callback. Cancellation between frames prevents further transmission, attempts abandonment once and ignores late replies. Bytes already written cannot be recalled. The worker releases unused native challenges on stop, reset, replacement, failure and transition to voluntary requests or publication. Declining the wallet prompt sends a bounded session stop. Both original regressions reproduced before the fixes. Recheck real pipe timing, authority lifetime and interrupted writes in the next approved native build. The retained launchers lack these fixes.

The patch SHA-256 is `86DA0D4C423F74F4FA2C4ADC44B75CC318A9409839E38047E5499331BB705E94`. Approving the two worker replacements alone would change the 60-input commitment from `8FB49164C2431F555F9631A513F4A1026833413A07614950537997928B7FBCD1` to `F40FC576175966CF4EEF33946C4C307F83E99F5D34C82324D80216B97AD50E64`. No active build pin was changed. Fold this remedy into the next owner-reviewed operational graph together with any version, provider and matrix changes. Recompute its final digest then. Never reuse this intermediate digest as content approval.

### Operational package path

For .39 development, the compiler still rejects an enabled matrix and stamps the private description. The host independently requires qualified export and import, continuity and separate provider evidence for personal operations. A real product build needs a distinct reviewed target and new four-part version above 0.9.38.49, with an explicit policy for each tested capability. Do not edit the old private approval to simulate this. Finalize the matrix only after witnessed disposable daemon export, retrieval, import during GC and independent readback. Recompute all source, runtime, worker, asset and packaging commitments after those changes. Neither the new review hashes nor synthetic version 0.9.39.50 are build approvals.

The record validator refuses both private .49 releases even with a valid metadata signature. Signed inspection also requires the versioned filename. Establish the exact MSIX publisher subject, trusted code-signing chain, signing certificate pin and timestamp service, independent Ed25519 key fingerprint and protected sequence/version floor before signing. Never accept a trust anchor from the download it authenticates.

**Approved channel split, 16 December.** GitHub Releases carries the final signed MSIX. The website carries independently authenticated release metadata only. No second website binary. The [publisher handoff](#publisher-and-download-handoff) supersedes all earlier duplicate-copy instructions. The implementation is offline-qualified and public activation remains closed.

**Current development inputs after the header restoration.** The local release/PinHive-qualification-through-0.9.40.zip#/Connect-0.9.39-header-final inventory preserves the same 99 paths and records 17 changed inputs against .38.49. It supersedes the earlier operational and website-refinement inventories for future review. The source-only record covers 34 worker inputs and 49 embedded routes. Compare again after the owner commits, and after any capability, provider or version changes. No approval pin or activation flag was updated.

| Review item | SHA-256 |
|---|---|
| 60 Windows inputs | `194DA745CD924C493A86EACF482C55C969A60D81C80FE5997B51C7712B222F7E` |
| Embedded assets | `1fc4d913da905847d3b131be461282d96299935811edd88bedc5d9bf6bdcd3a9` |
| inputs.sha256 | `e5fd8d777313f96fc47223b921c6df90fcab6a4f7eb722dd3c082fed58d78803` |
| candidate.json | `133f5587b5cf64da575a40dce452d3bcc01d74eadb38d44cb6ee81146c938537` |

**Earlier preparation retained for comparison.** The 99 paths in release/PinHive-qualification-through-0.9.40.zip#/Connect-0.9.39-operational-preparation/inputs.sha256 match the previous approved path set, with ten changed inputs. SHA-256 of the new list is `a46943da65efa17ca4b4350bbc5a8277c95dbed3a78bd746b71f09412ac968c6`. In that folder candidate-final.json superseded candidate.json. The independent worker and native checks now also refuse reuse of a retrieval decision ID for a write and a wallet nonce attached to a volunteer request. These changes invalidate the old explicit OperationalHost.cs, operations.mjs and windows-host.mjs pins. Nothing changed in the approved compiler, version, matrix or operational.json. No package was produced.

Keep the next functional candidate distinct from 42c8a0e6fb43d62b. Reconcile the operating matrix and embedded routes first. Where the first witnessed run uses a signed voluntary request, keep the unqualified provider routes closed. Never infer that stock Desktop enforces global offline or storage limits. New native evidence and a clean owner checkpoint are required before final source commitments. Confirm both folder builds agree and repeat actual preservation from the installed release before enabling public download.

**Do not run packaging commands yet.** Current changes are unapproved source preparation only. The signed distribution path supersedes the old lab recipe for a future release. Retain all earlier examples solely for historical evidence.

1. Require exact source and launcher approval after the controlled operation. The future release needs a new four-part version greater than 0.9.38.49, matching launcher FileVersion and description `PinHive Connect`. Today's compiler emits a private description. Agree on the stable non-lab identity, Windows certificate subject, signing certificate SHA-256, independent release-key fingerprint and protected minimum version and sequence. No trust anchor has been provisioned.
2. For each independent folder, derive the XML with operationalManifest. Review the generated XML, three artwork files, four notices, runtime, launcher and three workers. Use reviewPayloadInputs with layout `operational-v1` and independently authenticated Node checksum evidence. The exact 13 rows, ordinal payload digest, manifest digest, current notice and tile pins must agree. Reject the private launchers and substituted or missing workers. Review the resulting signingInputPins parameters independently.
3. After packaging approval only, select the separate SigningInput and Repeat path of private-msix.ps1 using those parameters and the authenticated runtime distribution. The existing SDK and normalizer compare two passes and check the unsigned payload. No signing or installation occurs. Compare the independent normalized outputs, retain the reviewed container digest and require the corresponding SigningInput and VerifyOnly readback with that digest. Never treat the unsigned file as the installer.
4. After separate owner approval sign and timestamp the exact approved package with the trusted Windows identity. Independently measure the final file named `PinHive-Connect-<version>-win-x64.msix`. Feed its hash as packageSha256 to prepareReleaseRecord. Review the canonical record and separately sign with the offline Ed25519 key. Verify with verifyInstallerFile. Supply signedInspectionInputs and the exact local path to InspectSigned. Require SignTool, Windows certificate and timestamp, identity, inventory, block map and hashes. Reconcile the actual inspector result using compareInspection in that same review. No serialized success report grants permission.
5. Follow the [channel rules](#publisher-and-download-handoff). The website review link starts inert. A valid independent key and record pin, detached signature, release window and exact URL are required. Page exit or expiry disables the link and file check. Distribution and update approval remain separate. No active download, automatic updater or live publisher verification is implied.

**Evidence.** The PowerShell source parsed without errors. Offline metadata, manifest comparison, staged inventory, channel and intercepted Edge checks passed. No Windows SDK pack, SignTool inspection, key creation, native execution or installer test was performed. Protect the original packaging evidence at 4102866. The new scripts require their own reviewed hashes before use.

## Connect 0.9.38.49 decision

**16 December 2026 · proposed, source only.** This supersedes the cd642ad proposal for the next build. Protect the two earlier 114522d8e74855a7 folders and all historical approvals. The reviewed input is the pending LF snapshot based on cd642ad29c41638d92684d341bff7265ef107d1d. The owner still needs to record the exact revision. No package exists for this proposal. The downloaded website remains the independently qualified Digital Network .38 candidate with the .37.49 development reference and disabled installer.

### Decision A — exact source substitutions

The assembly contract in build.ps1 derives the first three components from package.json and fixes revision 49. Advance the private version to **0.9.38.49**. The native source list and worker permissions did not change. Six of 99 folder inputs changed since the former proposal, namely css/style.css, index.html, js/config.js, js/script.js, package.json and package-lock.json. Only the first four change mapped routes. The new LF pre-approval inventory is `c09b7d9303ba89621c441650638ed92937e4bcebfe07f7cdf19c680d12951584`. The proposed post-approval inventory is `fbf6e6640ca3a6234fc49abc991c139902b8af1996202bbef11ae534027f6217` using sorted paths, lowercase SHA-256, two spaces, path and LF.

Approve only the following **eight digest substitutions** on LF preimages. The operational policy hash includes both the new asset digest and assembly. Keep the signed inspection and historical vendor pins unchanged.

| File and line | Current | Proposed |
|---|---|---|
| connect/build.ps1:171 | `6E026A1890B837DF580A912F2C12DEA1A3422DF4BA12F65A4B28E6FDFD411614` | `8FB49164C2431F555F9631A513F4A1026833413A07614950537997928B7FBCD1` |
| connect/packaging/operational.json:6 | `885021b64af7c52ca524649c017df26b77be9c2ecdd7efeebf53e1631551fa3d` | `554c260387302a377234f15957322d3ada9bcd56e97ef5bd151dba09992e02a4` |
| connect/build.ps1:156 | `43E93CA17912FCEF26FF5294FDAC495F7E2CAE643FED5EB3951C729B66778949` | `FD0FA6049FBBFD9F53D8220AEC6B37ABBB7265E0035B11E73BC4C3C51138B210` |
| connect/build.ps1:116 | `6D24EEB4FEEC1D676BC65BB8EC1ACB7368EE5B8DD9DB516F592B36DF90B72A1D` | `C9348E2B10F2119BBE89876CC08CB0CAB0488A229BBA36A2E761A14D6ED6399D` |
| connect/packaging/private-msix.ps1:85 | `6D24EEB4FEEC1D676BC65BB8EC1ACB7368EE5B8DD9DB516F592B36DF90B72A1D` | `C9348E2B10F2119BBE89876CC08CB0CAB0488A229BBA36A2E761A14D6ED6399D` |
| connect/packaging/release-record.mjs:65 | `6d24eeb4feec1d676bc65bb8ec1acb7368ee5b8dd9db516f592b36df90b72a1d` | `c9348e2b10f2119bbe89876cc08cb0cab0488a229bba36a2e761a14d6ed6399d` |
| connect/packaging/private-msix.ps1:307 | `A8D204FC53C0BF2ED6A49F738FF8D6AD9BC05F112593D83FD17A50D56F6A1566` | `7C31A6F5CF0855208B3639DCB43BEF7CC2A23EA20D7BF2DE5A1E3325A91DF177` |
| connect/packaging/private-msix.ps1:353 | `A8D204FC53C0BF2ED6A49F738FF8D6AD9BC05F112593D83FD17A50D56F6A1566` | `7C31A6F5CF0855208B3639DCB43BEF7CC2A23EA20D7BF2DE5A1E3325A91DF177` |

**Version coordination** changes only 0.9.37.49 to 0.9.38.49 at operational.json:2, private-msix.ps1:43, tools/release-evidence.mjs:14, connect/tests/release-record.mjs:159 and tests/distribution.test.mjs:141. Replace the single Downloads assertion in tests/distribution.test.mjs:78 with these two exact checks. Lines refer to the preimage. The already pinned website must continue to describe the last built version until a real qualified installer is available.

```js
    assert.equal(policy.assembly, "0.9.38.49");
    assert.ok(downloads.includes("Windows 11 x64 · Development version 0.9.37.49"));
```

| Approval file | Current LF SHA-256 | Proposed LF SHA-256 |
|---|---|---|
| connect/build.ps1 | `0514495c2047fe79db14942a46bb3c74123f3b640edae93f219965c4d995d5bb` | `994586011029fe88a95d5531209f8f46e13de6511353d16e7b3085478bf110ea` |
| connect/packaging/operational.json | `43e93ca17912fcef26ff5294fdac495f7e2cae643fed5eb3951c729b66778949` | `fd0fa6049fbbfd9f53d8220aec6b37abbb7265e0035b11e73bc4c3c51138b210` |
| connect/packaging/private-msix.ps1 | `e16a43f05561d9c8957a07cd2aee3e230eef60d07efd8de2b7242a029348b7ce` | `f22f932953c18039fe2fd29b619b82e13de02c115f3963ba27cec9aa9d813fd3` |
| connect/packaging/release-record.mjs | `13021963204e1ac0b30a184403b94b55e01ac15a1cb6f88f349bb3124ec19fbd` | `74bb27fb4ac9f7a87dd7de41c736a913ebe5c0bab4e56b973504b6a83b4bb36a` |
| tools/release-evidence.mjs | `f0129c2ec604eb200fb9d77e7537bb6d16fd21d03466e9082bab6a1e77d70ce2` | `876ff2a9443b1afe6b91a28acfed96d63632021b256c0a9904c206b88155d4c6` |
| connect/tests/release-record.mjs | `e9e1d3dd5faa277cbc96bc4fe54fff60f093ce819fe49188689e6cea09b4b497` | `ddbe0322af99825182de95b7ec3758c5897c5b013fb13adbb5ddf800a177d717` |
| tests/distribution.test.mjs | `b2b348de89cf7d173a85e452b9c7b27a1e164abd5df5b021ba231ff58e12c65e` | `32409442eaf8cbf44de00bc6a04676eb952672ab4006b010a26ab24ed0dd4612` |

Verified twice using the Node graph and independent PowerShell ordinal sorting, SHA-256 and decoding the existing packer's in-memory gzip output. Both produced 60 sources, 49 routes totaling 1,145,476 bytes, five matching commitments and identical before/after hashes. Both proposed PowerShell scripts parsed. The projected Windows plan passed with 15 native sources, 34 operational inputs and false content gates. Five projected tests passed, including package pins and rejected source mutations. The live working tree intentionally retains the old approval values. A bare LF conversion of the current folder is not an approved build.

### Decision B — two private application folders only

After A and the owner's source checkpoint, reverify the exact committed LF bytes and revisions. Check the full release-record tests on those bytes with the pinned dependency inventory. Two independent fresh roots must each match the 99-file postimage and the approved tool inputs. Preserve the historical trees, use the existing retained distribution and the original 67307f9192097c41 runtime directory. Use the command under [Next two folder passes](#next-two-folder-passes) once per root including all three switches. Never run the current mixed-ending master directly.

The retained 7.7.0 host, Roslyn and six Framework references matched all 13 hashes. The runtime verifier matched the authenticated Node ZIP members. The matrix, logo, esbuild, verifier, seven SDK files and three tile images matched. About 153 GiB free at inspection. Reserve 1 GiB scratch for both folder builds and comparison, with no planned software downloads. The four retained signed CRLs have their first next-update at 22 December 22:33:08 UTC. Recheck freshness and advisories at use. [Node's release list](https://nodejs.org/en/blog/release) showed 26.15.0 LTS. The existing build host uses .NET 11.0.0, covered by [December servicing](https://devblogs.microsoft.com/dotnet/dotnet-and-dotnet-framework-december-2026-servicing-updates/). The [OCSP issue](https://github.com/dotnet/announcements/issues/528) concerns Linux. This narrow Windows build uses local inputs and no web server, QUIC or package restore. It references Framework assemblies and does not ship the PowerShell .NET host. No host update or new host approval is implied.

Require active Bitdefender with no pending remediation or new alerts before A, between passes and afterward. Stop on unexpected network demand, executable, alert or mismatch. Leave all three quarantine records intact. Independently compare all nine paths, bytes, lengths and SHA-256, launcher ID, 0.9.38.49 metadata, three workers, four notices, runtime, embedded assets and controls. Require PrivateAcceptance true, ProductionApproved false. Preserve both results. No launch, installer, signing, account, host, repository or publishing authority follows.

**Packer handoff.** The exact permission-restricted website mapper with the proposed asset digest returned a single 655,226-character quoted compressed string in the 99-file fixture. No worker bundle or executable was generated. For the later unsigned MSIX decision, ensure the approved packaging tree can resolve the seven pinned SDK files and three tiles from its expected workspace and find the verified nine-file copy under its own connect/.build/<new launcher prefix>. Compare before use. Use the four independently established module hashes as CandidateLauncherSha256, CandidateObserverSha256, CandidateWebsiteSha256 and CandidateOperationsSha256 with OperationalCandidate and RuntimeDistribution. Only then authorize PrepareReview with Repeat. Require the **private49** layout (13 payload entries, including current LF notices) for this proposal, superseding the older connect41 rehearsal example. Independently compare two normalized containers and their inventories. Pin the resulting container separately for VerifyOnly with CandidateContainerSha256. Never install the unsigned output or relabel the private application for distribution.

### One-computer qualification

Use the MSI laptop as the host. A second machine is unnecessary. Keep the personal session and all personal IPFS state outside the test. Source work, folder builds and byte comparison need no guest. For actual execution the practical isolation option is a dedicated disposable Windows 11 x64 guest on this laptop using the existing hypervisor, subject to separate setup approval, available legitimate media, license and host capacity. No VM or host changes are authorized here. Do not touch the Mint guest. No shared folders, clipboard, bridge, USB passthrough, host profile mounts, personal browser, wallet or host API. Transfer verified inputs read-only, check the copies and guest protections, snapshot the clean guest and use a non-elevated test user. Keep Bitdefender active on the host. A guest still shares hardware and trusts the host and hypervisor. It does not attest native host installation or guarantee protection from host compromise.

1. **Startup approval.** No guest uplink or node. Check the expected candidate path and hashes. Start once, confirm welcome state, observe worker parentage and confinement, loopback-only listener ownership and absence of unexpected traffic, then close normally. Check process, socket and temporary state cleanup. No approval prompts should confer node access here.
2. **Desktop and pairing approval.** Install the verified supported IPFS Desktop 0.50.1 with Kubo 0.43.1 only in the disposable environment. Launch normally and create a fresh test identity. Match the displayed public peer ID, executable and socket owner. Decline once, retry and approve local read access. Open the interface from Connect, compare origin and code, approve, then revoke. Check stale/replayed sessions fail and Web UI still works. Check process and state ACLs, volume binding, free space, restart and recovery. The public tab cannot directly authorize this node.
3. **Kubo evidence approval.** Before changing the build, test the independent stock daemon restrictions with a controlled peer and an isolated private network only. Keep the existing host network unchanged. Use disposable tiny known text, one root, one child, recorded hashes and a negative incomplete CAR. Establish local cache hit/miss, transfer measurements, GC race, cancellation, identity changes, full independent verification and recursive persistence. The guest alone without a reachable controlled peer cannot prove network retrieval.
4. **Content approval and a separately reviewed build.** The proposed .49 build explicitly vetoes owner export/import. Never flip flags on the machine. After evidence review bind any changed matrix, enforcement, compiler and worker bytes to a fresh approval. Use separate MOOP eligibility, node consent, retrieval consent and preservation consent. With an isolated eligible test account only, establish the provider path separately from the offline trial. No primary wallet, signature automation or public peer access. Inspect a retrieved CID without pinning, render inert verified content, then explicitly approve just the complete staged CAR and root. Compare recursive pin state and independently exported DAG and hashes after restart without fetching. Count only confirmed content. Reconcile interruption without replay. Restore the guest snapshot after retaining redacted results.
5. **Installer approval.** The existing packer is an unsigned Lab rehearsal. After two matching folders, approve preparation and repeat comparison separately. Require approved launcher and worker hashes, normalized container digest, independent VerifyOnly reinspection, exact manifest and payload. The Lab publisher placeholder cannot ship. An installable package needs a real matching manifest identity and trusted timestamped Windows signer, approved payload pins for that version, and fresh verification on the signed bytes. Recheck install, launch, update, consent reset, readback and uninstall in the disposable environment. For a witnessed installed pin repeat step 4 under a separate operational grant on that exact installed release. Windows trust, not a self-signed local exclusion, must authorize installation.

### Publisher and download handoff

Existing Ethereum typed signatures authenticate feed snapshots, not executable releases. Retain the separate Ed25519 record and Windows signature. The owner should authorize an offline dedicated release-signing identity and publish the public SPKI SHA-256 independently of the release asset, for example through a separately authenticated owner-controlled channel and prior trusted releases. Never source the root from the downloaded record. No MOOP, wallet connection or node approval is needed to verify a download. No release key exists in this proposal.

- Select a stable Windows package name and signer first. [Microsoft requires the certificate subject to match the Publisher](https://learn.microsoft.com/en-us/windows/msix/package/create-certificate-package-signing). Freeze the real manifest and update private-msix.ps1 and release-record.mjs together for the exact new signed layout, operational worker and current notices. No legacy fallback. The private .38.49 cannot qualify as a signed release.
- Under separate signing approval, timestamp and verify the package with SignTool and Windows trust. Hash the **final signed** bytes. Independently confirm package identity, x64 architecture, publisher, signing certificate SHA-256, manifest, payload and license. The release verifier expects canonical UTF-8 JSON without trailing LF in the fields order in release-record.mjs. Bind stable channel, four-part version, strictly increasing sequence, issuance and expiry in epoch milliseconds (at most seven days), exact length, lowercase SHA-256, versioned URL and optional mirror. Use null without a qualified mirror. Sign those exact bytes offline with the dedicated Ed25519 key and supply the 64-byte detached signature and public verification information. No secret enters the website.
- Verify the saved exact filename with verifyInstallerFile, using independent publicKey, trust, trusted time and protected installed floor. Compare the independent Windows report and staging inventory in-process. Measure the installed files and reset consent before advancing any protected version/sequence floor. compareInstalledState only proposes that floor. A durable updater, trusted first-install baseline, key rotation, revocation delivery and persistence across deletion are not supplied by this rehearsal. Use supervised manual updates and reject rollback, stale and withdrawn records.
- Use the reviewed GitHub route `https://github.com/GeoffStengel/pin_hive/releases/download/connect-v<VERSION>/PinHive-Connect-<VERSION>-win-x64.msix`. After compareInspection, prepareWebsiteMetadata produces at most 6,144 bytes for `https://pinhive.xyz/downloads/connect-v<VERSION>/<record-sha256>.json`. Serve exactly the LF-terminated envelope containing the SPKI, canonical record and detached signature in base64 plus the record digest. Pin the envelope hash, record hash, independently established root, package identity, publisher, version and sequence in the separately reviewed release. No independent trust comes from a key delivered in the envelope.
- Reacquire both responses independently. verifyWebsiteInstaller takes the saved GitHub path, site location and bytes, and independent trusted options. It verifies the exact website proof against the independent key, protected update floor, time and withdrawal state and hashes the exact saved file. It still requires Windows verification. Repeat signedInspectionInputs and compareInspection on these bytes. compareDownloadChannels accepts exactly that proof and GitHub asset plus a separately checked IPFS mirror only when the signed record declares one. Keep mirror null for the first release. Verify GitHub redirect handling and final bytes during actual acceptance.
- reviewDownloadPanel uses the current Settings markup and fresh inspection evidence. In the offline test, bindInstallerCheck made a bounded same-origin JSON request with no credentials, cache reuse or redirects. It kept the GitHub link inactive until Web Crypto verified the independent pins, signature, time and record. Edge tested four widths, altered and missing metadata, substitution, denial on expiry, local saved file verification and intercepted link navigation. The browser cannot assert Windows trust or a recent withdrawal by itself. No production link, signing operation, credential provisioning or upload occurred.
- Keep the approved .38 site untouched. A real public integration needs a newly reviewed builder/link policy with expiry and withdrawal handling, anchored signer and record pins, fresh revision, both affected manifests, source commitments, browser download comparison, host checks and an independent comparison of the prepared Pages files. Require a healthy signed stable artifact before offering it. Coordinate release metadata renewal before expiry and remove the offer on withdrawal. Keep the node and consent boundaries unchanged.

## Earlier .37 planning evidence

## First installable candidate preparation

**cd642ad source preparation.** The 21-file adaptive checkpoint is committed. Use exact Git blobs, including the unchanged binary logo. The existing working folder has historical line endings. In the isolated 99-file folder source inventory, `connect/website/bridge.mjs`, `js/content-viewer.js` and `js/vendor/LICENSES.txt` differ on disk from their committed bytes. The packer and normalizer also differ. Never build from this working folder, normalize a finished artifact or modify historical evidence.

### Next two folder passes

**Hold until separate build authorization.** The [eight proposed replacements](../../docs/CONNECT_OPENING_REVIEW.md#final-interface-and-windows-proposal) apply to four exact committed preimages. Verify the following before and after approval.

| Path | SHA-256 at cd642ad, before approval |
|---|---|
| connect/build.ps1 | `0514495C2047FE79DB14942A46BB3C74123F3B640EDAE93F219965C4D995D5BB` |
| connect/packaging/operational.json | `43E93CA17912FCEF26FF5294FDAC495F7E2CAE643FED5EB3951C729B66778949` |
| connect/packaging/private-msix.ps1 | `E16A43F05561D9C8957A07CD2AEE3E230EEF60D07EFD8DE2B7242A029348B7CE` |
| connect/packaging/release-record.mjs | `1C5195C0FD3B61E90723B6BEB25D04B8C21993BE8F9727B2EADC20205CA00A82` |

1. After approval, verify all four resulting file hashes. Have the owner checkpoint the reviewed changes. Recheck the exact committed inputs in an LF checkout, including the full Windows plan and release-record suite. Keep website publication evidence independent. The historical packet cannot establish source equality for this revision.
2. Recreate the folder input list from the 60 declared sources plus the mapped embedded website sources, asset transforms, notices, runtime verifier, policy and build script. The isolated pre-approval list has 99 distinct files and SHA-256 `b52b227a5bff15c39b9a4e45620206d421f9c51b3b96df341daec4160294006b` (sorted paths, lowercase SHA-256, two spaces, path and LF). Only build.ps1 and operational.json in that list change under the proposal. Verify the two packer-side edits separately. Exclude tests, operator preview, .git, old .build outputs and private state from both trees. Supply only the pinned esbuild executable under node_modules. Compare both source copies with Git objects before compilation.
3. Refresh trust and advisory checks. Require the approved Windows x64 PowerShell, Roslyn libraries, .NET Framework references, esbuild, authenticated Node 26.15.0 distribution and runtime. Require Bitdefender active, no pending remediation or new alerts, adequate disk space, clean environment and fresh independent output paths. Stop at any discrepancy. Preserve quarantine. No network dependency is permitted during compilation.
4. Only after build clearance, resolve both absolute paths from the original root in PowerShell. In a fresh reviewed host for **each** pass, set `$runtime` to the absolute path of `connect/.build/67307f9192097c41` and `$dist` to the absolute path of `./connect/.build`. From each independent project root use the following command once. Do not run the old script-hash example later in this document.

```powershell
& (Join-Path $PSHOME 'pwsh.exe') -NoProfile -NonInteractive -File ./connect/build.ps1 -RuntimeDirectory $runtime -RuntimeDistribution $dist -VerifyReproducibility -IncludeWebsiteTrial -OperationalAcceptance
if ($LASTEXITCODE -ne 0) { throw 'Stop this pass' }
```

5. Check the console after A and again after B. Compare each returned nine-file folder independently by path, length, SHA-256 and full bytes. Require a new ID, version 0.9.37.49, PrivateAcceptance true, ProductionApproved false, three bound workers, four notices, runtime, launcher, exact 49 embedded routes and unchanged disabled content permissions. No installer, execution or credit for native acceptance follows. Do not recreate any retired inspection mechanism.

**Proposed comparison after approval.** With only the two applicable new file hashes in the 99-file list above, the expected list SHA-256 is `886dc159821542d59119720b8fdf6d2030189768b1f097a9c082d26126390fc6`. Recompute from actual bytes in both roots. This comparison is supplemental. It grants no approval and does not replace any script checks.

### Acceptance sequence

Keep the new package distinct from the preserved .49 builds. The restricted rehearsal rejects the historical launcher prefix during preparation, locks the normalizer during its hash check and use, and rechecks the unsigned container while holding a read lock through the signature probe. Verify those locks against concurrent file replacement in isolation. Repeat independent reinspection on the exact approved bytes. VerifyOnly is read-only. Neither path grants installation rights.

**Required witnessed evidence before a real pin**

- PH-02 first. Use a disposable Windows standard-user profile on an approved isolated target. Record the exact package and process image IDs, executable paths, parent and listener owners, permission denials, private state ACLs and worker exit. Test first use, lost and corrupt state, process substitution, interrupted handoff and expired or revoked consent with no credential disclosure. A failure stops that trial.
- PH-01 next. With disposable IPFS Desktop 0.50.1 and Kubo 0.43.1, independently record the public peer ID and actual socket owner. Verify normal Web UI use, an empty-cache miss with no remote transfer, and a separate retrieval approval against a controlled peer. An unrelated Desktop transfer must never be charged as a verified PinHive operation. Test missing descendants, altered archives, cancellation, capacity refusal, identity change and lost receipts before crediting any write.
- Keep stock export and import disabled until the corresponding evidence is reviewed. A separately authorized disposable content trial must bind the exact staged CAR and explicit root to new native consent and current MOOP eligibility. Observe concurrent GC, recursive status and complete independent offline readback after restart. Any uncertainty requires reconciliation without replay or credit. Record peer traffic and storage separately from admission limits. No existing user repository or publishing key participates.

15 December 2026. Source preparation only. **No permission to build, install or launch.** The [current eight substitutions](../../docs/CONNECT_OPENING_REVIEW.md#final-interface-and-windows-proposal) supersede earlier proposals. Keep the commands and raw digests below as historical evidence. In particular the old 0514495C build script and 6D24EEB4 vendor notice checks are unsuitable for a new LF tree. Do not disable those checks. After approval, reconcile their exact replacements in the operating procedure before starting either pass. Preserve the old evidence alongside the new record.

1. **Checkpoint.** The owner committed cd642ad. Reproduce the 60-input, 49-route and script values using LF Git blobs, unchanged binary assets and the signed-off replacements only. Record a second owner-controlled revision for the approved pins. Require the full release-record and package-plan checks. A pending checkout or arbitrary line-ending conversion is insufficient.
2. **Build clearance.** Refresh runtime, SDK, Desktop and compiler trust as applicable, including advisory, issuer and outstanding antivirus review. On 15 December, the offline distribution verifier confirmed the pinned Node 26.15.0 ZIP members. Five host hashes, two compiler libraries, six framework references, esbuild, seven SDK files and three tile assets matched. Hash comparison alone cannot establish current publisher trust. No new software or standalone Node installation is needed for the application.
3. **Two private folders, separately authorized.** Use the existing [two-tree procedure](#reproducible-private-package-after-separate-approvals) with the new approved script hash. Each clean tree needs the independently reviewed sources, pinned build tools and input dependencies. Run `./connect/build.ps1 -RuntimeDirectory $runtime -RuntimeDistribution $dist -VerifyReproducibility -OperationalAcceptance` once per independent tree. Verify all nine file paths, hashes, sizes, bytes, runtime, four notices, website, worker and launcher bindings. Require PrivateAcceptance true and ProductionApproved false. Check the new embedded viewer, exact version and absence of the experimental themes. Never reuse an old output directory. Reject deviations or antivirus alerts.
4. **Restricted startup and read-only enrollment.** Use a separately approved disposable Windows 11 x64 target away from the primary laptop. Standard user, trusted protected files, active antivirus, no shared folders, clipboard integration, USB forwarding, host profiles, credentials, wallets or production node. Independently confirm external isolation, process baseline and ports. Verify startup with Desktop stopped, loopback-only listeners, process owner and parent, no outgoing worker connections, no child launches by Node, post-load file permission removal and complete process exit. Exercise normal shutdown before fault cases. Verify fresh storage, protected ACLs, Windows credential isolation and recovery with disposable identities only.
5. **One normal user journey.** Use independently installed Desktop 0.50.1 with Kubo 0.43.1 in the isolated profile. Open Connect, choose Set up my node, compare the public Peer ID from Desktop Status and choose Verify my node. Refuse a mismatch. Approve local reads only, choose Connect to PinHive and compare the address and code before sharing with that tab. Check rejection, expiration, reconnection, node replacement and Desktop Web UI independence. No CLI, Kubo configuration change or stored bearer is required on this stock path. Each session still needs the independent identity check. Content must be refused on the restricted build.
6. **Unsigned packaging after approval.** Use the [double-pack procedure](#optional-installer-rehearsal) with separate launcher, observer, website and operations digests for each qualified tree. The packer uses the local reviewed SDK and tiles under connect/.build. Confirm those paths before approval. Independently compare thirteen mapped files and two container metadata entries. For this revision select `private49` in reviewPayloadInputs. Require separate VerifyOnly review with the proposed container digest, locked comparisons and independent identical bytes. Keep the unsigned lab artifact local and non-installable.
7. **First installed qualification.** Require separate review of non-lab identity, publisher, increasing version and release sequence, activation policy, approved notice layout, signed payload and distribution channel. The existing inspector verifies signed input supplied independently. It does not issue signatures or create a trusted installer. Require trusted Windows signing and timestamp verification, authenticated metadata, clean installation through the normal Windows UI and a launch from Start. Test expired, altered and withdrawn packages before update acceptance. Require a fresh authorization after update. A rollback must be a new signed higher-version package carrying reviewed recovery code. Close Connect, verify child exit and remove it through Installed apps. Confirm Start entries, any registrations, processes and sockets are gone. Compare protected data and recovery records before reinstall. Never erase Desktop repositories or allow uninstall to silently reset accrued allowances.
8. **First real operation.** Follow [the witnessed sequence](../../docs/CONNECT_OPENING_REVIEW.md#witnessed-sequence) under a new scope. Use an isolated fixture peer and disposable stock target with independently known root, nested HTML, PNG and text files. Prove cache misses with no retrieval, then approve network retrieval, check the complete CAR and selected paths, and compare saved bytes independently. Refuse an interrupted or altered import before dispatch. Request the intended directory root explicitly, review preservation separately, exercise GC and confirm recursive status plus a complete independent local export. Restart and repeat readback. Record reservations, capacity and traffic deltas, cancellation, uncertain receipts, revocation and absence of duplicate credit. Isolate the eligibility proof as a separate approved dependency. A synthetic balance cannot establish real wallet acceptance. No public peers or personal identities.

**Capacity planning.** Prior licensed unsigned MSIX 40,573,829 bytes. Prior .49 folder 102,348,062 bytes including 99,943,752 runtime bytes. Allow roughly 41–50 MB transfer and 103–110 MB for the application payload, before OS staging, logs, recovery or IPFS data. Measure the actual package and installed allocation separately. Reserve 300 MB for two folder builds plus roughly 200 MB for sequential duplicate pack and comparison work, excluding independent source trees, SDK and existing dependencies. Allow about 2 GiB target headroom beyond preinstalled OS and tools, maintaining the physical admission floor separately. The disposable Kubo ceiling is 250 MB additional storage and 1 MB generated content with no more than two daemons.

**File saving.** Retain the 2 MiB verified-file cap and CID-derived .bin name during qualification. The viewer reconstructs a file in memory, then the browser makes a Blob copy. The name avoids trusting file extensions, paths and local handlers. Before larger production downloads, qualify bounded streaming or staging, whole-file verification before exposing final bytes, cancellation, partial-file cleanup and disk reservations. For friendlier names require explicit user choice and validation of Windows reserved names, traversal, alternate streams, misleading extensions and Unicode controls. Keep the original CID visible. No ZIP export is required.

## Connect 0.9.37.49 · December 14, 2026

[Current owner transport and allowance contract](../DEVELOPMENT.md#private-windows-candidate-093749). The stock private path uses approved local reads without a bearer. The optional protected path keeps its existing narrow grants in the owner. Never mix protocols, protected usage records or worker inputs across revisions.

**Unbuilt. Execution, packaging and release on hold.** Use the [integrated matrix](../tests/NATIVE-ACCEPTANCE.md#integrated-beta-matrix). Gate B remains deferred and unpassed. Preserve both detection holds and all existing preparation.

### Minimal private approvals

1. Keep both antivirus cases open. Require their dispositions unless the owner explicitly approves the [build-only decision](#build-only-security-decision). Review [Node evidence](#fresh-node-issuer-results) and current advisories. Refresh before expiry. Retain distribution, signature, license and member checks. No permission to submit, restore, bypass protections or execute the application.
2. Separately approve the pinned build tools and runtime for two reproducible private .49 builds only. Review the exact nine-file manifest and digests. The ordinary profile stays inactive. No installer is needed for a private folder test.
3. Require both dispositions and separate Kubo trust evidence. After independent review of those bytes and the isolation plan, separately authorize a controlled non-elevated run of that exact folder with the packaged runtime, disposable Desktop 0.50.1, Web UI and Kubo 0.43.1, stock loopback RPC and an optional separately protected fixture and protected test storage. Keep personal profiles inaccessible, wallets disconnected, external traffic blocked and antivirus active. Require a preapproved teardown and stop on any unexpected behavior. Verify ordinary clients throughout stock consent, disconnect and restart, plus a separate protected-mode refusal case. Exercise read consent, socket and grant changes, worker confinement and rejection of every content binding. No permission to resume Gate B.

These approvals allow restricted testing. Content acceptance still requires reviewed fixed-route isolation, trusted physical volume and provider selection, tested protected storage, independent CAR verification and a separate approved build and test scope. Packaging and publication remain separate.

### Build-only security decision

**December 14, 2026 · Conditional recommendation. No permission granted.** Earlier instructions require both vendor dispositions. The owner may expressly defer that condition for exactly two offline .49 application-folder builds and static inspection. No written response is technically needed to compare these specific inputs and outputs. Both incidents remain unexplained. Keep the existing disposition requirement for execution and release. A new alert, overlap with an affected input, evidence of compromise, changed tools, stale trust evidence or a mismatch stops the process. Record only redacted metadata, preserve protections and seek a separate assessment before any retry.

- Neither retired test participates in the reviewed build, packer, runtime verifier or optional MSIX flow. NativeChecks.cs survives as excluded test source. No call to its driver, reuse of a historical generated resource or invocation of the quarantined reflection script was found. The separate pin lab, connected-owner helper and legacy journal PowerShell path are outside this workflow. Do not run them, general test scripts or a historical build. A clean tree must omit these helpers and all historical outputs.
- The current PowerShell path still loads Roslyn, generates version resources, embeds the pinned logo and writes an unsigned Windows launcher. Similar process ancestry and compilation activity can recur. No inference about the original triggering bytes or intent is possible from ancestry alone. The folder path calls the pinned ZIP verifier, esbuild CLI and Node asset packer. It never starts the output, imports its assembly, invokes a test driver or calls the installer toolchain. Optional MakeAppx, SignTool and normalization are outside clearance.
- Offline review covered the [PowerShell 7.7.0](https://github.com/PowerShell/PowerShell/releases/tag/v7.7.0) x64 host, System.Management.Automation, coreclr, hostfxr, hostpolicy and both Roslyn DLLs. Compared each embedded PE digest over the signed ranges, verified CMS signatures and bound RFC 3161 tokens. Windows offline chains at signing time reported no errors to Microsoft Root CA 2011 and timestamp Root CA 2010. No fresh online Microsoft tool revocation check claimed. All six .NET Framework x64 metadata references matched their pins. Local OS, trusted installation, loader, module resolution and account integrity remain assumptions. In-process checks cannot secure a compromised parent process.
- The unsigned esbuild 0.28.2 x64 binary matched the sole executable in the cached 4,829,680-byte npm tarball. SHA-512 agreed with the lockfile and signed registry metadata. Both matching ECDSA signatures used the same [npm registry key](https://registry.npmjs.org/-/npm/v1/keys) `SHA256:DhQ8wR5APBvFHLF/+Tc+AYvPOdTpcIDqOhxsBHRwC7U`. Extracted and installed bytes matched SHA-256 `C7BEE37877D0AA6A046E52783FA0A2CF1A9CE5579D68BB3083BDA99D4BFF18EF` (11,694,592 bytes). This establishes registry integrity only. No independent upstream binary reproduction. Neither the [Windows development server](https://github.com/evanw/esbuild/security/advisories/GHSA-g7r4-m6w7-qqqr) nor [Deno installer](https://github.com/evanw/esbuild/security/advisories/GHSA-gv7w-rqvm-qjhr) is used. Recheck relevant [PowerShell](https://github.com/PowerShell/PowerShell/security/advisories) and [Node](https://nodejs.org/en/blog/vulnerability) notices at approval.
- The reviewed build binds 60 unique source paths, covering the native and worker graphs, asset packer imports and package metadata. Hash the ordinally sorted UTF-8 rows of relative path, space and uppercase file SHA-256 with LF separators and no trailing newline. Expected SHA-256 `6E026A1890B837DF580A912F2C12DEA1A3422DF4BA12F65A4B28E6FDFD411614`. Both website consumers require the approved 49-asset commitment. The packer may read the clean project tree under the [Node permission model](https://nodejs.org/api/permissions.html). No network, child, addon or write grant. Treat this as defense in depth. Use only reviewed, access-controlled local inputs without secrets, links, ambient injection settings, profiles, unrelated configuration or concurrent writers. Raw byte pins include line endings.

**Proposed owner authorization** — I accept the unresolved historical classifications for two private .49 builds and static inspection only. I approve the reviewed PowerShell, Roslyn, esbuild and retained Node 26.15.0 solely for this offline build path, with Node limited to the verified asset packer. Keep Bitdefender active. Stop on any alert or mismatch. No application, worker, installer, Kubo or wallet execution. No submission, restoration, exclusion or release.

### Measured activation restrictions

The [stock experiment](../tests/NATIVE-ACCEPTANCE.md#stock-rpc-and-shared-blocks) used disposable Kubo without grants. Existing Desktop clients were never launched. Retain the prior negative daemon results. Connect no longer needs a guarantee that independent local clients cannot use RPC. Require the owner to enforce the exact consent, route and resource policy for every PinHive operation.

Compatibility matrix SHA-256 24581bbf8e5a447a59d23a4733c1dedbf850e0584be4f4c89d1450db3170c2d4. Both ownerLocalExportQualified and ownerImportQualified must remain false. The cache grant and recursive pin flags are historical negative evidence. The ordinary profile remains inactive. The private profile rejects all content bindings. No change to the gateway, desktop configuration, firewall or global credentials.

### Fresh Node issuer results

December 14 local, December 15 at 02:45 UTC · **Direct signed CRL evidence obtained.** Reviewed PowerShell 7.7.0 x64, host SHA-256 F2833E07A5A7D59153FFC63DB83BD6B62F6C63FFD8B5B5099A2FEADF6B605336. Node 26.15.0 ZIP member SHA-256 0f5adbd4ce3862a1e2105a32f0eeef8343ce57292547ca2e41b2f82ffb86dc73 matched. Reused authenticated distribution and PE-to-timestamp bindings below. The two CMS signatures were rechecked. At the verified December 7, 18:22:02 UTC timestamp Windows validated both base paths with their respective signing and timestamp purposes to Microsoft Identity Verification Root Certificate Authority 2020, thumbprint F40042E2E5F7E8EF8189FED15519AECE42C3BFA2. No trust-store modification or Node execution.

The isolated Windows cache check returned OfflineRevocation and RevocationStatusUnknown. To bound network use, validate the base paths separately and check each non-root serial directly against the signed lists. No positive online Windows chain result is claimed. Each URI was extracted from the corresponding certificate distribution point under http://www.microsoft.com/pkiops/crl/. The sandbox could not resolve the host. The authorized external check used four direct GETs, no redirects, proxy, cookies, certificate downloads or OCSP calls. All four returned HTTP 200. Bodies totaled 29,446 bytes within the initial 10 MB allowance. Transport overhead was not measured. The raw lists are retained outside the repository in the local node-ca-status-49 evidence directory.

| Microsoft CRL name | Number | Issued UTC | Next update UTC | Bytes | SHA-256 |
| --- | ---: | --- | --- | ---: | --- |
| ID Verified CS EOC CA 03 | 1579 | 2026-12-14 22:13:08 | 2026-12-22 22:33:08 | 26,964 | 6d6de3463af35403995259307f52cac0c4fce13ba86750ab7c90fa3193cb4653 |
| ID Verified Code Signing PCA 2021 | 29 | 2026-11-13 21:13:01 | 2027-02-12 09:33:01 | 785 | d7364fb4161affb290667578cc4adbcd28de6039e3c23096bb533f2594b81226 |
| Identity Verification Root Certificate Authority 2020 | 249 | 2026-10-03 18:26:25 | 2027-01-02 06:46:25 | 913 | 1e3cc328ee13b0d733125e0350857f4cdbccb87852b9d58fc66d7f4915530b41 |
| Public RSA Timestamping CA 2020 | 371 | 2026-10-08 18:20:08 | 2027-01-08 06:40:08 | 784 | b24e0075ce5563850248c57ddb307121155468cd9f3ea7d7b517ea2fc6d509a4 |

Checked strict DER structure, exact issuer distinguished names, matching inner and outer algorithms, RSA PKCS#1 SHA-384 signatures over the encoded TBSCertList with the corresponding Windows chain issuer keys, current validity intervals and absence of delta or partition restrictions. Both decoded-list lookup and serial enumeration found **zero matches across five non-root certificates**. The two non-empty lists had 528 and 2 entries. The code-signing leaf serial 33000C52CA2D7E6F6ECB4C88C50000000C52CA expired before the newest list. The [Microsoft PKI repository](https://www.microsoft.com/pkiops/docs/repository.htm) identifies the applicable [Third Party CPS v1.0.6, pages 34 and 37](https://www.microsoft.com/pkiops/Docs/Content/policy/Microsoft_PKI_ThirdParty_CPS_v1.0.6.pdf#page=34). It provides ten years of post-expiry status for code signing and timestamps, subject to the Lifetime Signing exception. The leaf EKUs and DER exclude 1.3.6.1.4.1.311.10.3.13. Thus the signed status covers this expired leaf.

No listed revocation at this check. Independent reviewer must validate the evidence, current advisories and freshness at approval. Refresh by the earliest next update or sooner if the evidence changes. This result covers only these Node bytes. It does not qualify Kubo, approve execution, close either Bitdefender event or authorize a release.

### Runtime provenance

December 14 local trust review. Windows Get-AuthenticodeSignature returned Valid for retained Node and installed Kubo. Both PE image digests matched signed CMS content. Both CMS and RFC 3161 timestamp signatures verified. OpenJS timestamp 2026-12-07 18:22:02 UTC, Protocol Labs timestamp 2026-09-15 17:07:45 UTC. Signing times were within the respective short-lived certificate windows. An independent certificate-chain check at signing time with certificate downloads disabled found RevocationStatusUnknown and OfflineRevocation. Obtain a current revocation determination before approving the retained runtime. [Node release list](https://nodejs.org/en/blog/release) identified 26.15.0 as latest LTS and [security notices](https://nodejs.org/en/blog/vulnerability) listed the December 9 fixes. No later applicable published Node release was identified on this check. Repeat at build approval. No Node 26 execution.

The .42 veto compared different artifacts. Fresh local gpgv verification of the retained [clear-signed Node 26.15.0 checksums](https://nodejs.org/dist/v26.15.0/SHASUMS256.txt.asc) returned exit 0 and one VALIDSIG for Antoine du Hamel, 5BE8A3F6C8A5C01D106C0AD820B1A390B168D356, dated 2026-12-09. Cross-check against [Node release keys](https://github.com/nodejs/release-keys) independently of the local keyring. The [release listing](https://nodejs.org/en/blog/release/v26.15.0/) identifies different downloads. No download, replacement, extraction, execution or new trust pin for the executable was necessary.

| Artifact | SHA-256 | Scope |
| --- | --- | --- |
| metadata/SHASUMS256.txt.asc | 712591a659bf019e0979f545d322c9c00d9cc5b924c9cc25d20ee3ab850817d0 | 3,449 bytes, authenticated document |
| metadata/pubring.kbx | 140f2ad5260fd62773b6243ce8e1d3009645d558f121b8262c55e383dc285932 | Local public verification keyring, 21,011 bytes |
| Exact gpgv output | 3d6f22489e6bcd8d822bc957c6944136d0f345b7c22efa8c9f02757267360f0a | 3,172 bytes, 34 entries, two final LF bytes |
| [Windows x64 ZIP](https://nodejs.org/dist/v26.15.0/node-v26.15.0-win-x64.zip) | 879421a4c4fc4c77a55c8e12ac1e1dadb3c4d4a52292d89d86a853468ba97f53 | Signed entry matches retained archive of 41,178,511 bytes |
| node-v26.15.0-win-x64/node.exe | 0f5adbd4ce3862a1e2105a32f0eeef8343ce57292547ca2e41b2f82ffb86dc73 | Unique archive member, original extraction and retained project executable agree, 99,943,752 bytes |
| node-v26.15.0-win-x64/LICENSE | cbc91dba25c546898544155e1c0fce897f00e3f1df0afc795b8da891d38f92d9 | Member and retained license agree, 159,309 bytes |
| win-x64/node.exe | 833569f1bb586ea2e7547383f02b5f1fc3fb70fd9204399c40625603c3794588 | Signed standalone entry only |
| node-v26.15.0-x64.msi | 602cbdabc96eee5791ce5240c335d93932787ce746d35a48016ac16ddd734ca4 | Signed MSI entry only |

Recheck offline from the project root with reviewed PowerShell 7 and existing Git for Windows gpgv. Use a fresh disposable verification directory for public metadata only. Validate the inputs and full signing fingerprint independently. Stop on any discrepancy.

```powershell
$dist = (Resolve-Path ./connect/.build).Path
$proofDir = (New-Item -ItemType Directory -Path (Join-Path $PWD ([guid]::NewGuid().ToString('N')))).FullName
$ring = (Join-Path $dist metadata/pubring.kbx).Replace('\','/')
$sums = Join-Path $proofDir sums
$status = & 'C:\Program Files\Git\usr\bin\gpgv.exe' --homedir $proofDir --keyring $ring --status-fd 1 --output $sums (Join-Path $dist metadata/SHASUMS256.txt.asc)
if ($LASTEXITCODE -or @($status | Where-Object { $_ -match '^\[GNUPG:\] VALIDSIG 5BE8A3F6C8A5C01D106C0AD820B1A390B168D356 ' }).Count -ne 1) { throw 'Signature rejected' }
if ((Get-FileHash $sums).Hash -ne '3d6f22489e6bcd8d822bc957c6944136d0f345b7c22efa8c9f02757267360f0a') { throw 'Unexpected signed list' }
./connect/packaging/verify-runtime.ps1 -Distribution $dist -RuntimeDirectory ./connect/.build/67307f9192097c41
```

Expect verified-node-26.15.0-zip-members. Both build paths now require this pinned offline byte check before runtime use. It compares the exact previously authenticated document, ZIP and member bytes without performing another signature verification. Staging uses the independently verified list and separate ZIP, standalone and member pins. Do not normalize its bytes. No conclusion about the cause of differing upstream executable bytes or current vulnerability status follows. Before execution, require separate clearance of runtime and tooling, current advisory review, Windows publisher chain, timestamp and revocation, independent review and resolution of antivirus holds. Only the asset packer could receive the proposed [two-build exception](#build-only-security-decision) for Node use.

The offline notice comparison includes the ten installed production dependencies, their lock versions and license bytes, the nested base-x notice, MIT project license and staging pins. Keep the four runtime, vendor, project and attribution files. The launcher logo use is already authorized. Existing approval covers installer tiles and download use. Verify the actual final artwork and package bytes. Existing checks establish internal consistency only.

### Fresh revocation evidence

December 14, 2026 · **Previous procedure.** The latest targeted Node check used the bounded direct issuer method above. Any new unrestricted chain-engine traffic needs separate review. Retain the authenticated 26.15.0 Windows ZIP, its executable member and the signed standalone digest as distinct records. The checksum question is closed for these bytes. No additional runtime or download is needed to request status. Do not launch Node, submit the executable, alter trust stores, flush caches or disable security checks.

1. On an approved trusted verification system, recheck the pinned member hash and existing PE, CMS and timestamp bindings offline. Extract only the public signer, timestamp authority and supplied chain certificates from the signatures. Record their DER hashes, serials, verified timestamp and issuer endpoints locally. Review the exact OCSP and CRL destinations first. A query can disclose the certificate identifier and source network to its issuer.
2. Authorize only the necessary issuer status requests. Use the existing chain engine with supplied intermediates, bounded timeout, online revocation for all non-root elements and no automatic issuer downloads. Check code-signing and timestamping chains separately at the verified timestamp against the current trusted roots. [Windows chain semantics](https://learn.microsoft.com/en-us/windows/win32/api/wincrypt/nf-wincrypt-certgetcertificatechain) require current revocation material even when evaluating an earlier signing time. [Disabling AIA downloads](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.x509certificates.x509chainpolicy.disablecertificatedownloads) is separate from checking revocation.
3. Online mode may reuse cached answers. Require authenticated current coverage for each non-root, with observed retrieval or independently verified freshness, issuer and serial coverage, UTC check time, thisUpdate, nextUpdate or an explicit freshness policy and status. Record any revocation time and reason. Use a clean approved verification context if freshness cannot be established. Preserve only redacted evidence. An expired short-lived leaf omitted from current responder coverage needs authoritative historical evidence and review. Keep any unknown, stale, incomplete, revoked or conflicting result on hold. Repeat at build authorization and separately for Kubo before native qualification. Trust evidence alone grants no execution permission.

### Exact Node status check

**Reference only.** The automatic online chain below cannot enforce a byte ceiling. Do not run it under the bounded permission used for the direct CRLs. Use the existing trusted PowerShell 7 x64 and Windows chain engine. Start in the project root on an approved verification system with a correct clock and independently observed egress. No Node execution or new software. Reuse the independently verified PE binding and RFC 3161 signing instant for these exact bytes. The offline inspection here rechecked both CMS signatures and extracted the public distribution points. The OpenJS leaf expired December 8 at 21:15:49 UTC. A successful signing-time chain alone cannot clear the hold.

Allow DNS and issuer status traffic over HTTP port 80 only to www.microsoft.com/pkiops/crl/ and oneocsp.microsoft.com/ocsp. The four unique CRL names are Microsoft ID Verified CS EOC CA 03, Microsoft ID Verified Code Signing PCA 2021, Microsoft Identity Verification Root Certificate Authority 2020 and Microsoft Public RSA Timestamping CA 2020, each ending in .crl with spaces URL-encoded. Five non-root certificate checks share a root issuer. Allow roughly 1–10 MB for planning, potentially more for large lists. This is an estimate, with no live size measurement. If another host, redirect, root update or issuer certificate is required, stop for review. Never expand host permissions or bypass an error.

```powershell
$ErrorActionPreference='Stop'
$exe=(Resolve-Path ./connect/.build/67307f9192097c41/runtime/node.exe).Path
$b=[IO.File]::ReadAllBytes($exe)
if([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($b)) -ne '0F5ADBD4CE3862A1E2105A32F0EEEF8343CE57292547CA2E41B2F82FFB86DC73'){throw 'member'}
$off=[BitConverter]::ToInt32($b,60)+24+144
$start=[BitConverter]::ToInt32($b,$off)
$size=[BitConverter]::ToInt32($b,$start)
$cms=[Security.Cryptography.Pkcs.SignedCms]::new()
$cms.Decode([byte[]]$b[($start+8)..($start+$size-1)])
$stamp=[Security.Cryptography.Pkcs.SignedCms]::new()
$attr=@($cms.SignerInfos[0].UnsignedAttributes | Where-Object {$_.Oid.Value -eq '1.3.6.1.4.1.311.3.3.1'})
$stamp.Decode($attr[0].Values[0].RawData)
$when=[DateTimeOffset]::Parse('2026-12-07T18:22:02Z').UtcDateTime
foreach($item in $cms,$stamp){
  $item.CheckSignature($true)
  if($item.SignerInfos.Count -ne 1){throw 'Signer count'}
  $leaf=$item.SignerInfos[0].Certificate
  $chain=[Security.Cryptography.X509Certificates.X509Chain]::new()
  try {
    $p=$chain.ChainPolicy
    $p.ExtraStore.AddRange($item.Certificates)
    $p.DisableCertificateDownloads=$true
    $p.VerificationTime=$when
    $p.VerificationFlags='NoFlag'
    $p.RevocationMode='Online'
    $p.RevocationFlag='ExcludeRoot'
    $p.UrlRetrievalTimeout=[TimeSpan]::FromSeconds(15)
    $purpose=if($item -eq $cms){'1.3.6.1.5.5.7.3.3'}else{'1.3.6.1.5.5.7.3.8'}
    $null=$p.ApplicationPolicy.Add([Security.Cryptography.Oid]::new($purpose))
    $ok=$chain.Build($leaf)
    [DateTime]::UtcNow.ToString('o')
    foreach($element in $chain.ChainElements){
      $cert=$element.Certificate
      $cert.GetCertHashString('SHA256')
      $cert.SerialNumber
      $element.ChainElementStatus | Select-Object Status,StatusInformation
    }
    if(!$ok -or $chain.ChainStatus.Count){throw 'HOLD for independent review'}
  } finally { $chain.Dispose() }
}
```

Compare both paths with the retained issuers. Confirm authenticated, current issuer responses for all five non-root certificates using the independent status evidence above. [ExcludeRoot](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.x509certificates.x509revocationflag) covers intermediates too. No network observation or dated issuer evidence means no clearance. Keep the hold if the expired signer is outside the coverage of current lists. No cache purge. Separately record current Kubo status before any private execution.

### Privilege and enrollment

The privileged host is the existing foreground Windows application running with the signed-in user's rights. Its private privileges are the ability to check the socket owner, consult named Windows credentials, check free space, issue narrow Ethereum reads and open protected application state. There is no administrator token, service, new port or separately installed Node requirement. A full-trust desktop MSIX still requires Windows publisher trust. The browser never gets a Kubo key, provider URI, filesystem path or generic host call.

The intended user installs IPFS Desktop separately, installs a trusted Connect package, opens it, checks the public Peer ID and authorizes a matching tab. MOOP proof is requested inside PinHive for protected operations. Stock reads need no pre-enrolled Kubo secret. Existing restricted installations use the optional grant targets below. Volume discovery and the reviewed HTTPS pair are automatic in source. The restricted candidate makes no provider requests. Old volume, volume-id and ethereum settings are ignored. Windows Credential Manager targets use `PinHive.Connect/v1/<lowercase SHA-256 of public Peer ID>/<scope>` and generic UTF-16 values with local-machine or session persistence under this user. No wildcard enumeration or automatic daemon configuration. Do not use real credentials for offline qualification.

| Scope | Contract |
| --- | --- |
| read | Version, offline identity, traffic, pin listings and repository size. If Desktop requests access, use Settings → Approve, confirm the enrolled read key and verify again. |
| cache | Optional restricted mode only. Require non-retrieval on the owner's fixed offline DAG export. Held. |
| retrieve | Separate bounded retrieving DAG export, only with proven local storage and a valid continuity head. |
| import | Distinct dag/import grant, only after retrieval and separate digest-bound preservation consent. Never substitute the historical pin/add credential. Held. |

For existing protected installations only, use distinct 64-character lowercase hexadecimal bearers. Do not issue new credentials to a stock daemon. The owner verifies the installed image, process start and server end of the established IPv4 socket before either type of request. Check the actual allowed and denied paths on protected fixtures. A credential alone cannot enforce query options. Prove that Connect cannot change the approved mode or issue a second request after a miss. Wallet-free contributions require no Ethereum endpoint.

### Enrollment and revocation

Install Desktop and Connect independently. Open Desktop. In Connect select the node, compare its public Peer ID and approve local reads. Verify the tab code separately before sharing. A stock session has no Kubo secret to rotate or revoke. End it in Settings or exit. A changed process, grant or authentication mode requires fresh verification. Keep ordinary Desktop and Web UI access independent. Never substitute an unrestricted credential on denial. Existing restricted installations retain the prior separate grant checks and revocation rules. Do not edit user configuration.

Use the [current acceptance cases](../tests/NATIVE-ACCEPTANCE.md#stock-rpc-and-shared-blocks) and preserve the [prior enrollment investigation](../DEVELOPMENT.md#enrollment-and-enforcement-decision) as history. Confirm that a stock owner sends no Authorization header even if old credentials exist. Test exact socket ownership before every request. Check expiration, grant loss, failed observation, canceled tab, unsupported installation and a changed mode in both directions. Do not activate content with a missing volume, provider where required or recovery witness.

### Recovery contract

The operational session offers first-use initialization only after stock or enrolled approval, verified identity and an absence check across four protected trees. Recheck identity after the decision. Choosing No keeps storage on hold. An existing empty directory is evidence, including one created by a prior probe. Preserve it for review. New heads use v2 with an independent local sealed copy and explicit PH1 defaults. No roaming or credential changes. Existing authentic v1 heads upgrade on a subsequent authorized mutation. Never run a previous writer on v2 history.

Settings → Resources → PinHive usage and allowances requires a disconnected, recently verified session and initialized protected history. Compare a clean monitor with one containing an unfinished transfer. Preserve separate measured and uncertain totals through user-confirmed acknowledgment, export, restore and new observations. Reject stale changes and counters over policy. No interval automatically restores a budget. Test an older bare traffic profile as well as the PH1 prefix. The prior build must never silently drop this prefix.

In the private candidate, Settings → Recovery requires a verified node, a current approved local read session, identity checked within 90 seconds at confirmation and a disconnected website. Protected current-user storage now requires a separate DPAPI-sealed head binding the node and both stream digests. A missing stream is empty only with an explicit empty commitment. A missing or conflicting head disables retrieval, pinning and saved monitoring. No silent first use. On a genuinely new node, explicit confirmation of independently verified first use initializes the protected records. Existing history without a head stays blocked. Never initialize when uncertain.

Export creates a new local .phrecovery file and checks the written bytes. It contains journal and protected traffic state including the native PH1 allowance header. Keep the fresh random 256-bit Base64 key offline, separately from the archive. Do not paste keys into chat. Refresh the copy after changes. Restore authenticates the envelope and node before decryption, checks bounds and fills only matching missing evidence. It never overwrites differing survivors or clears pending operations. Interrupted evidence can require manual review. Complete loss can look like a new node, and an older coherent snapshot can still be authentic. The owner validates stream framing, node binding, reservation order, count, byte ceiling, receipt times and digests, and observed heads. Full traffic schema and CID alias validation remain worker checks under the appropriate consent. A malformed restore may need independent recovery. Independently verify freshness and subsequent activity before recovery. Same-user compromise, key loss or compromise of both archive and key cannot be solved locally.

The envelope is PHR1, 32 bytes of keyed node binding, a random 16-byte IV, AES-256-CBC ciphertext with PKCS7 padding and a 32-byte HMAC-SHA256 over all preceding bytes. Separate domain-derived keys protect encryption and authentication. Verify the MAC in constant time before decryption per [Microsoft guidance](https://learn.microsoft.com/en-us/dotnet/standard/security/vulnerabilities-cbc-mode). The offline Node vector uses key bytes 0–31, IV 32–47, a fingerprint of 64 lowercase a characters and two empty streams. Its 100-byte packet hashes to `c171afc924241e5962fb0ff9cdffccbd506eeb55a6a0164402cd39d1ae5c87a1`. Compare against the Windows implementation during separate qualification. No deterministic key or IV belongs in a package.

Use **Verify local pin** for personal history and **Check contribution** for the matching still-valid signed request. These content checks are unavailable under the .49 restrictions. A pending intent can be closed only after independent cached verification, separate approval, another full verified readback and comparison against the original head. Approval records an observation. It cannot prove causation. Preserve the original reservation, consume its budget, award no historical credit and never retry automatically. Missing pins, expired proofs and conflicting records remain blocked pending independent review.

### Reproducible private package after separate approvals

**Historical .49 procedure.** Retain these earlier counts and script hash as evidence. Use [the current two-pass procedure](#next-two-folder-passes) for the next authorization.

For .49 require operational.json SHA-256 43e93ca17912fcef26ff5294fdac495f7e2cae643fed5eb3951c729b66778949 and the matrix digest above. Record the actual hashes of all inputs, build environment, working revision and toolchain before the two independent passes. The procedure below can produce a private candidate for restricted acceptance only. A complete content-enabled candidate requires new evidence and explicit source review. Verify rejection of content bindings in the restricted build.

Start at the original project root in the reviewed x64 PowerShell 7.7.0 environment. Use two distinct, independently checked local byte copies of the required project files and pinned esbuild, without .build, private files, Git metadata or helper tests. Reconcile them against the 187-file evidence inventory, 88 build/control inputs, 34 operational inputs, 49 embedded assets and all four notices. Record hashes and tool versions independently before each pass. Do not run Git checkout, dependency installation or scripts to prepare them. Use the same authenticated read-only project runtime and original ZIP evidence outside both clean trees. Leave the protected Gate B folder untouched.

**After explicit approval only.** Check the independently reviewed script SHA-256 and host pins outside the trees. Confirm trusted paths and no startup hooks before starting PowerShell. Check the console before and after each pass. Stop on any new detection, unexpected output, stale status, changed byte or policy failure. Never override execution policy. The two prompts for roots require absolute local paths. Each must contain its own connect directory. This block runs two separate processes. It does not start Connect.

```powershell
$ErrorActionPreference='Stop'
$runtime=(Resolve-Path ./connect/.build/67307f9192097c41).Path
$dist=(Resolve-Path ./connect/.build).Path
$pwsh=Join-Path $PSHOME 'pwsh.exe'
if((Get-FileHash -LiteralPath $pwsh).Hash -cne 'F2833E07A5A7D59153FFC63DB83BD6B62F6C63FFD8B5B5099A2FEADF6B605336'){throw 'Unexpected host'}
$first=(Get-Item -LiteralPath (Read-Host 'Clean project root A')).FullName
$second=(Get-Item -LiteralPath (Read-Host 'Clean project root B')).FullName
if($first -eq $second){throw 'Independent inputs required'}
foreach($tree in $first,$second){
  $scriptPath=Join-Path $tree 'connect/build.ps1'
  if((Test-Path -LiteralPath (Join-Path $tree 'connect/.build')) -or
    (Get-FileHash -LiteralPath $scriptPath).Hash -cne '0514495C2047FE79DB14942A46BB3C74123F3B640EDAE93F219965C4D995D5BB'){throw 'Unexpected build tree'}
}
foreach($tree in $first,$second){
  if((Read-Host 'Protection active, no new alerts, reviewed inputs and approved pass? Type YES') -cne 'YES'){throw 'Stopped'}
  Push-Location -LiteralPath $tree
  try {
    & $pwsh -NoProfile -NonInteractive -File ./connect/build.ps1 -RuntimeDirectory $runtime -RuntimeDistribution $dist -VerifyReproducibility -OperationalAcceptance
    if($LASTEXITCODE -ne 0){throw 'Build failed'}
  } finally { Pop-Location }
}
```

Compare the nine files byte-for-byte. Require the same launcher, observer.cjs, website.cjs, operations.cjs, runtime/node.exe and Node, vendor, project and attribution notices. The launcher binds all worker and runtime hashes. Reject extra files, a differing graph or different bytes. Inspect the build metadata and hold for independent digest approval. Never promote a private launcher to distribution.

### Independent folder comparison and separate launch

Budget 300 MB additional working space for two approximately 100–105 MB application folders and temporary build outputs, excluding separate source/dependency trees, the existing runtime inputs and any isolated OS or Desktop environment. Preserve 250 MB for disposable Kubo experiments and at least 1 GiB plus 24 MiB available to the test user on each required volume at maximum transfer admission. Keep the larger margin throughout the test. Offline builds and restricted execution require zero download bandwidth. No installer, registry edits or extra service. Run the block above once in total. Each pass must produce a new private folder with launcher version 0.9.37.49 and report deterministic output. Record both Launch paths, four build hashes, byte counts, PrivateAcceptance true and ProductionApproved false.

Use the following from PowerShell 7 on independently trusted, non-writable staging folders. First verify ancestors, file ownership, no alternate streams or hard links and no untrusted write or replacement rights. Compare the nine rows against the retained runtime and notice pins and both build records. Independently inspect the PE headers, metadata, resources and IL as data without loading the assembly. Expect x64 Windows GUI, Launcher entry, private description, pinned logo, embedded runtime and three worker hashes, private acceptance enabled and both owner content gates closed. Inspect the bundles statically for the approved routes, embedded assets, permissions and absence of lab code or unexpected dependencies. Require exact byte comparison as well as independent hashes. Stop if a trustworthy static review cannot be completed. Approve the resulting inventory digest independently. A match between two runs alone cannot establish trust.

```powershell
$ErrorActionPreference='Stop'
function Get-PinHiveFolderEvidence([string]$folder) {
  $root=Get-Item -Force -LiteralPath $folder
  if(!$root.PSIsContainer -or $root.FullName -cnotmatch '^[A-Za-z]:\\'){throw 'Local directory required'}
  for($p=$root;$p;$p=$p.Parent){if($p.Attributes -band 1024){throw 'Reparse point'}}
  $names=@('PinHiveConnect.exe','observer.cjs','website.cjs','operations.cjs','runtime/node.exe',
    'notices/Node-LICENSE.txt','notices/Vendor-LICENSES.txt','notices/PinHive-LICENSE.txt','notices/ATTRIBUTION.txt')
  $fixed=@{
    'runtime/node.exe'='0F5ADBD4CE3862A1E2105A32F0EEEF8343CE57292547CA2E41B2F82FFB86DC73'
    'notices/Node-LICENSE.txt'='CBC91DBA25C546898544155E1C0FCE897F00E3F1DF0AFC795B8DA891D38F92D9'
    'notices/Vendor-LICENSES.txt'='6D24EEB4FEEC1D676BC65BB8EC1ACB7368EE5B8DD9DB516F592B36DF90B72A1D'
    'notices/PinHive-LICENSE.txt'='2BDA8CD6128F8C491A11BA8192E5820814036D5C491806362976E2421C957AC2'
    'notices/ATTRIBUTION.txt'='546A8726C4D254A62367ED806DE76A3152082642C6B44DA5FCF7282A547E841A'
  }
  $inventory=foreach($dir in '','runtime/','notices/'){
    foreach($item in Get-ChildItem -Force -LiteralPath (Join-Path $root.FullName $dir)){
      if($item.Attributes -band 1024){throw 'Reparse point'}
      $name=$dir+$item.Name
      if($item.PSIsContainer){
        if($name -cnotin 'runtime','notices'){throw 'Unexpected folder'}
        continue
      }
      if($name -cnotin $names -or $item.Length -le 0){throw 'Unexpected file'}
      $name
    }
  }
  if(Compare-Object -CaseSensitive $names $inventory){throw 'Inventory'}
  $rows=foreach($name in $names){
    $file=Get-Item -LiteralPath (Join-Path $root.FullName $name)
    $hash=(Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
    if($fixed.ContainsKey($name) -and $fixed[$name] -cne $hash){throw 'Runtime or notice mismatch'}
    if($name -ceq 'PinHiveConnect.exe' -and $file.VersionInfo.FileVersion -cne '0.9.37.49'){throw 'Version'}
    if($file.LinkType -or @(Get-Item -LiteralPath $file.FullName -Stream * | Where-Object Stream -ne ':$DATA').Count){
      throw 'Link or additional stream'
    }
    "$hash $($file.Length) $name"
  }
  $bytes=[Text.Encoding]::ASCII.GetBytes(($rows -join "`n")+"`n")
  [pscustomobject]@{Rows=$rows;Digest=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes))}
}
function Assert-PinHiveSameBytes([IO.Stream]$left,[IO.Stream]$right) {
  if($left.Length -ne $right.Length){throw 'Different lengths'}
  $x=[byte[]]::new(1048576)
  $y=[byte[]]::new($x.Length)
  while($left.Position -lt $left.Length){
    $count=[int][Math]::Min([long]$x.Length,($left.Length-$left.Position))
    $left.ReadExactly($x,0,$count)
    $right.ReadExactly($y,0,$count)
    if(![Linq.Enumerable]::SequenceEqual[byte]($x,$y)){throw 'Different file data'}
  }
}
$first=(Get-Item -LiteralPath (Read-Host 'First complete application folder')).FullName
$second=(Get-Item -LiteralPath (Read-Host 'Second complete application folder')).FullName
if($first -eq $second){throw 'Independent inputs required'}
$a=Get-PinHiveFolderEvidence $first
$b=Get-PinHiveFolderEvidence $second
if($a.Digest -cne $b.Digest){throw 'Different payloads'}
foreach($row in $a.Rows){
  $name=($row -split ' ')[2]
  $left=[IO.File]::OpenRead((Join-Path $first $name))
  try {
    $right=[IO.File]::OpenRead((Join-Path $second $name))
    try { Assert-PinHiveSameBytes $left $right } finally { $right.Dispose() }
  } finally { $left.Dispose() }
}
foreach($row in $a.Rows[0..3]){
  $reviewed=Read-Host ("Independent uppercase SHA-256 for " + ($row -split ' ')[2])
  if($row.Substring(0,64) -cne $reviewed){throw 'Independent review mismatch'}
}
$a.Rows
$a.Digest
```

**Stop here.** After separate approval for the exact digest and isolated exercise, use the same reviewed function in that environment, under a standard test identity. Verify the disposable Desktop instance first. No browser wallet, public peer, external provider or real profile. In the restricted run, a content or chain capability is a failure. The operator may exit normally through Connect. Verify worker exits and loopback cleanup.

```powershell
$approved=Read-Host 'Independently approved uppercase inventory SHA-256'
$folder=(Get-Item -LiteralPath (Read-Host 'Protected approved application folder')).FullName
if($approved -cnotmatch '^[0-9A-F]{64}$' -or (Get-PinHiveFolderEvidence $folder).Digest -cne $approved){throw 'Stop'}
& (Join-Path $folder 'PinHiveConnect.exe')
```

No packaging approval is needed for that folder exercise. Content qualification needs a separate reviewed test plan, specifically authorized test-only route bindings, new pinned inputs, two new matching builds and digest-specific execution consent. Never promote this restricted artifact or use a runtime switch to bypass the matrix. Use [the Windows test cases](../tests/NATIVE-ACCEPTANCE.md#automatic-setup-and-private-exercise) and record the outcome before considering any production policy change.

### Optional installer rehearsal

Only after **private packaging clearance**, use the four separately reviewed SHA-256 digests. These prompts accept public digests only. The package uses the private Operations.Lab identity. The tool normalizes two unsigned packs, compares the bytes, checks membership, block map, notices, tamper rejection and unsigned state. The first digest is a proposal.

```powershell
$pins = @{
  OperationalCandidate = $true
  RuntimeDistribution = $dist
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
3. Confirm the datastore volume, physical headroom, approved provider and node identity. Missing required evidence must remove dependent actions. Prove no network fallback on cache-only reads. Show that unrelated repository growth and IPFS traffic do not consume Connect allowances. Check protected ACLs, no links, DPAPI user separation and retention through restart, update, rollback and uninstall. Exercise power cuts at each protected write and force mismatched, missing and rolled-back witnesses.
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

**Historical staging.** The legacy payload uses twelve rows. Use the thirteen-row connect41 layout for .41 through .49 with the independent release evidence above.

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
| [Microsoft Artifact Signing](https://learn.microsoft.com/windows/apps/package-and-deploy/code-signing-options) | Basic about USD 9.99 per month for [5,000 signatures](https://azure.microsoft.com/en-us/pricing/details/artifact-signing/). Azure billing, role separation, public identity validation and an eligible organization or US/Canadian individual. | Preferred direct-download option if eligible. [Daily renewal and 72-hour validity](https://learn.microsoft.com/en-us/azure/artifact-signing/concept-certificate-management) require timestamping and independent pinning of the actual signing leaf for each release. Approve the profile and check the exact leaf before accepting the artifact. |
| [Certum Open Source Code Signing in the Cloud](https://shop.certum.eu/open-source-code-signing-on-simplysign.html?___store=certum_en) | EUR 49 advertised. Confirm current term, taxes, country and MSIX support. Identity and project evidence, public personal name, SimplySign mobile and desktop software. | [Commercial distribution causes revocation](https://support.certum.eu/en/code-signing-required-documents/). No assumption that MOOP-linked access qualifies. Avoid committing to this identity without resolving eligibility. |
| [Microsoft Store MSIX](https://learn.microsoft.com/windows/apps/package-and-deploy/code-signing-options) | Store-managed signing at no signing fee after certification. Developer registration, identity, certification and distribution terms apply. | Separate channel decision. Does not establish direct-download signing. |
| [Public CA organization validation](https://learn.microsoft.com/en-ca/windows/apps/package-and-deploy/code-signing-options) | Microsoft estimates USD 150–300 per year. Obtain a current quote including secure key custody, timestamping, hardware or cloud fees and taxes. | Direct distribution fallback if identity, approvals and protected key use qualify. Verify publisher stability and timestamp policy first. |

December 14 decision order for direct distribution. Ask the Foundation first. If ineligible, check Artifact Signing public trust for US/Canadian individuals or eligible organizations in the US, Canada, EU or UK. Confirm verification, region and billing before any decision. [Published Basic and Premium pricing](https://learn.microsoft.com/azure/artifact-signing/how-to-change-sku) is USD 9.99 for 5,000 or USD 99.99 for 100,000 signatures monthly. Basic is the smaller proposed plan. Store registration has free [individual](https://learn.microsoft.com/en-us/windows/apps/publish/whats-new-individual-developer) and [new company](https://learn.microsoft.com/en-us/windows/apps/publish/whats-new-company-developer) flows where available. Store admission and full-trust capability review remain separate. No signing method guarantees immediate reputation or antivirus clearance.

Check prices and eligibility again before any commitment. No enrollment or submission. A different publisher can change package family and break update continuity. Verify subject, family and renewal strategy before the first signed release. Keep the Ed25519 release key independent from the Windows key. Require manual approval and a fresh digest for every signed build.

## Bitdefender review worksheet

**Internal evidence updated December 14, 2026.** Both cases remain open. Treat the build identifier as internal. No sample handling or vendor contact authorized.

- **A** — Owner observed NativeChecks.exe, December 11, 2026 at 15:46:31 (zone unknown). The private security record retains the build directory identifier. Antivirus displayed `Gen:Variant.Adware.Barys.61573`, “Potentially unwanted application”, real-time protection, successfully blocked. Observed chain `chatgpt.exe → codex.exe → pwsh.exe → threat detected`. The notification does not establish execution, origin of the flagged behavior or a false positive.
- **B** — The owner could not locate the second notification. Preserve the earlier quarantine record for native-resources.ps1 and `CMD:Heur.BZC.PZQ.Pantera.130.4A72D215`. No additional timestamp, process chain or classification established. No common cause established.
- Original hashes, product and engine builds, event IDs and written dispositions remain unavailable. Keep quarantine intact. If additional metadata is already visible, record only redacted fields. Do not retrieve files. No further notification search is required for the proposed build-only decision.

Send each draft separately only after owner approval via [Bitdefender Support](https://www.bitdefender.com/consumer/support/help/) or the corresponding licensed business support channel. These are metadata inquiries. If a form demands a sample, stop and request vendor guidance.

**Case A · PinHive Connect Windows development · NativeChecks.exe event classification**

> Please open a metadata-only review for an earlier Bitdefender event involving NativeChecks.exe, a retired Windows test driver for PinHive Connect. It is excluded from our product and current qualification. On December 11, 2026 at 15:46:31 (zone unknown), Antivirus reported Gen:Variant.Adware.Barys.61573 as a potentially unwanted application. Real-time protection reported a successful block. Original digest, engine version and case number are unavailable. Can you identify the minimum redacted event fields needed to locate it, confirm the classification and advise whether any product code or dependency requires remediation? Please provide a case reference and written disposition. Protection remains enabled. We are not requesting exclusions, restoration or execution.

**Case B · PinHive Connect Windows development · native-resources.ps1 · CMD:Heur.BZC.PZQ.Pantera.130.4A72D215**

> Please review this separate Bitdefender detection of native-resources.ps1, a retired PowerShell reflection test for credential handling. The script remains quarantined and is excluded from product and qualification. We have the detection string in the subject. A verified file digest, event ID, date, product build and engine version are unavailable in this request. Can you assess the event from redacted metadata, identify the behavior requiring remediation and advise whether the production application needs any related changes? Please specify any essential event fields and return a separate reference and written disposition. We will keep protection and quarantine intact. No sample, exclusion or classification assumption is included.

**Internal drafts only.** Keep protection active. Preserve quarantine. Do not retrieve, reconstruct, run, rename or attach the retired mechanisms. No detection has been classified as a false positive. The earlier clean-system scan is a separate point-in-time result. No submissions or account changes made.

Prepare separate cases through the [official vendor review process](https://www.bitdefender.com/business/support/en/77211-343057-submitting-sample-files-and-websites-for-analysis.html) appropriate to the installed edition. Each requires operator approval. Request a metadata-first review. Obtain the precise event date, product and engine versions, product component, event identifier, detection string and file digest from the operator's existing redacted event record if available. Mark unknown fields unavailable. Do not infer them from unrelated builds. Exclude user paths, system identifiers, configuration, keys, secrets, accounts, wallets, private logs and repository contents.

| Draft case | Known evidence | Requested disposition |
| --- | --- | --- |
| PinHive development · NativeChecks.exe | Earlier Windows development test driver. Gen:Variant.Adware.Barys.61573, potentially unwanted application, successfully blocked. Original hash unavailable. Retired and excluded from package inputs. | Determine the event classification and any relevant behavior or dependency concern. Request a reference number and written findings. |
| PinHive development · native-resources.ps1 | Reflection-based credential test, quarantined under CMD:Heur.BZC.PZQ.Pantera.130.4A72D215. Relationship to the earlier incident unknown. Retired and excluded. | Review the recorded detection independently and advise whether further information is required. Do not ask for an exclusion. |

Suggested cover message for each case

> We maintain PinHive Connect, an MIT-licensed desktop project for user-authorized IPFS operations. This incident concerns a retired local development test. Neither the affected file nor its execution is required in the proposed product. Please review the attached redacted event details, confirm the classification and explain any recommended code remediation. Quarantine and protection remain enabled. Please contact us before requesting any additional material.

If the vendor requires original bytes, stop for separate owner and security review. Track cases separately. A favorable response does not approve a native build, the current product, signing or release.

## SignPath application brief

**Unsent · [SignPath contact](https://signpath.io/contact) for Foundation eligibility · First signed Windows MSIX for PinHive Connect**

> Please route this eligibility question to SignPath Foundation before we apply. PinHive has published MIT source. Connect is a standard-user Windows x64 desktop companion for an independently installed IPFS Desktop. We have private unsigned packaging rehearsals and no public Connect MSIX release. Your conditions require prior release in the requested form. Can a first public signed MSIX qualify, and what evidence of release or exception would you accept? We would request signatures only for our first-party executable and full-trust MSIX, preserving the original signed upstream Node runtime and third-party notices. Please confirm whether this packaging is eligible, what build provenance and review controls are required, and how publisher identity and update continuity work across renewal or program exit. This is an eligibility inquiry only. No signing request or artifact is attached.

No first-release exception was established in the [published conditions](https://signpath.org/terms) reviewed on December 14.

Proposed product is PinHive Connect for Windows x64, a standard-user foreground application with an independently installed Desktop, bundled upstream runtime and explicit consent for local node operations. Proposed packaging is MSIX with full-trust desktop capability. Only original first-party executable and container signatures are requested. Retain upstream signatures. No service, administrator requirement or secret provisioning through the browser.

**Outstanding eligibility.** Document the published source revision, release history in the requested form, maintainer ownership, manual approvers, review roles, MFA, reproducible build provenance, dependency rights and absence of proprietary or commercially dual-licensed components. The current private unsigned candidate does not establish release eligibility. Resolve the two detections and confirm current Windows trust for the authenticated ZIP member first. Request clarification on upstream runtime redistribution, full-trust packaging, publisher continuity and first-release eligibility before any commitment. Provide the exact privacy disclosures for node operations, Ethereum reads, IPFS provider activity, voluntary transfers, local accounting and encrypted backups. Do not promise no networking. Publish required attribution and policy only after approval. See the checklist below.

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
