# PinHive Connect portable Windows distribution

**Source changed after packaging.** The [viewer update](archive/DEVELOPMENT_HISTORY.md#content-viewer-and-wallet-continuity)
postdates .58. Preserve the existing artifact. Use a new version for a build containing
the updated viewer. Earlier signing examples confer no release authority.

## December 17, 2026 · Windows x64 candidate 0.9.41.58

The current website build retains the authenticated **0.9.41.57** download. The new **0.9.41.58** candidate is unsigned. Both independent builds and internal repeats matched. All nine ZIP entries matched the compiled files.

| Local item | SHA-256 |
| --- | --- |
| `release/PinHive-Connect-0.9.41.58-portable-win-x64.zip` (41,108,715 bytes) | `c264de016cd9a8adc0362199488d3e5f51e21eff94a8c2ae7b02c9078f451472` |
| `connect/.build/qualified/0.9.41.58/A/a1e739502a189d38/PinHiveConnect.exe` | `a1e739502a189d38d4c56d63ac7522dd1da131c6dc50341b116567d2c17f0983` |
| Application inventory | `b17ff77f5f5684d6a1825a4c66d5194ad43e305d5f5193362af07728fb3f8460` |
| Unsigned record in `release/` named by its digest with suffix `.record` | `195c0cae6d395ad7f65a5a993de0c90151fa90f3d7fecfc63753f7ffc985081e` |

The candidate policy is `release/portable-policy-0.9.41.58.unsigned.json`. It references the signed .57 floor. The existing signing command reads `release/portable-policy.json`, which still selects .57. Only when choosing .58 for release, preserve the old policy, verify the floor is still current and select the candidate policy under that active filename. Confirm the displayed version and hash before signing. Keep `portable-download.json` and the authenticated .57 assets until the hosted .58 proof and bytes verify.

## December 16, 2026 · Historical build notes for 0.9.41.57

The actual GitHub asset and its canonical release record are prepared locally in ignored `release/`. The record is unsigned. Only the owner can sign and publish after acceptance. The release tag is `connect-v0.9.41.57` in `GeoffStengel/pin_hive`.

| File or inventory | SHA-256 |
| --- | --- |
| `PinHive-Connect-0.9.41.57-portable-win-x64.zip` (41,104,935 bytes) | `acf714a87127cff43df1cb127defc4cf6c39e4b0cd3a15d53361e9895000494d` |
| `PinHiveConnect.exe` | `fca12770c1b8e84889e3386d9bba9231c6cedc82e5485d7d07ac645995abcfec` |
| Complete nine-file inventory (102,414,766 bytes) | `ee8cc2a84d3838992ef0ca93229b56b575ee3d99b38580e71bae87d084dff25f` |
| Sequence 1 canonical record, named by its digest with extension `.record` | `0764092fcaab95ee1730709bef7e177ba35d36673a21f74fad43340f3d2ee39b` |

Both independent compiler processes repeated their builds. Each produced identical files under `connect/.build/qualified/0.9.41.57/{A,B}/fca12770c1b8e848/`. The release ZIP matched both encodings and the Edge loopback download. All extracted files matched. Keep the complete extraction together. The bundled runtime is signed. The launcher is unsigned. The portable application requires no separate installer, certificate change or paid signing subscription.

### Windows download warnings

On this MSI the .54 and .55 Edge transfers retained Internet zone 3. The test propagated that same origin marking to any extracted file where PowerShell omitted it. Windows displayed **Open File – Security Warning** before startup. Both extracted applications subsequently ran. The .54 application exited normally with code 0. The .55 application detected Desktop, paired and exited with code 0. It was superseded before signing because an expired operation question could remain visible. The .56 launcher also started after a normal shell Open with zone 3 retained, paired with the same disposable Desktop node and served the expected 49 resources. It exited with code 0. The .56 preservation verifier rejected a legitimate empty pin list. Keep .56 out of signing. Windows also raised Open File – Security Warning for the .57 extraction. Use .57 for remaining acceptance. No matching detection or execution denial was found in the available Defender, Code Integrity, AppLocker, System or Application records. Bitdefender services were running. This does not establish an antivirus verdict or SmartScreen reputation. SmartScreen debug logging was off. The exact prompt body was unavailable for independent inspection.

- **Origin or unsigned publisher notice.** Windows can warn about Internet files or identify an unsigned publisher. Such a notice alone does not disqualify an authenticated ZIP. Verify the official source, PinHive proof, exact file name, size and SHA-256. Check that the prompt names the expected extracted application. Leave the security decision to the person at the computer. Cancel if unsure.
- **Malware detection, quarantine, operating-system policy denial, unexpected privilege request or failed verification.** Stop. Record the product, message, version and digest. Do not bypass a block, restore quarantined files, add exclusions, remove download markings or change certificate trust.
- **Application failure.** A crash or error after confirmed startup requires separate investigation. Report the failing step and version without exposing pairing codes, local paths, wallet information or private data.

See [Microsoft Attachment Manager](https://support.microsoft.com/en-us/windows/security/information-about-the-attachment-manager-in-microsoft-windows) and [SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation). The hosted GitHub transfer still needs independent testing after publication.

## Historical private 0.9.41.54

Two independent Windows compilation passes with internal repeats produced identical nine-file sets. The ZIP was encoded twice and matched byte for byte. The x64 launcher, three workers, verified Node 26.15.0 runtime and four notices stay together. IPFS Desktop supplies the node. No separate Node installation or Microsoft enrollment is required to package the ZIP. Keep **all** .54 files private. They lack publisher authorization and Windows launcher signing.

| Under `connect/.build/` | SHA-256 |
| --- | --- |
| `0.9.41.54/PinHive-Connect-0.9.41.54-private-portable-win-x64.zip` (41,104,311 bytes) | `1429c614b816375e48dfd6b4e18e0409cd86e32e590705fb2d57c8c6e3794646` |
| `0.9.41.54/A/a77b9a55e0479de5/PinHiveConnect.exe` and matching B | `a77b9a55e0479de5016bdcee5ee10b1e1b8243c0859bee63d71a36513d57ad13` |
| Nine-file inventory (102,414,092 bytes) | `d68bfc5fb713a9bcf00eafaf5c0769cbec0889d3ff52a0ecd1117d09040cef79` |
| `msix-55e150fc146c43618b4949d3fc2ff7b0/PinHive-Connect-0.9.41.54-private-unsigned-x64.msix` and matching second package | `ae7e523e15e28010b00d95cd78290b30a90b27aa4498314b94e38fd4876610dc` |

From Git Bash in master, `./connect/.build/67307f9192097c41/runtime/node.exe tools/portable-zip.mjs` compares the A and B sets and verifies or reproduces the private ZIP. Edge downloaded identical bytes over loopback. The test retained Internet zone 3 on extracted files, explicitly propagating it where extraction omitted it. The bundled runtime had a valid Windows signature. Windows shell Open stopped at **Open File – Security Warning** for the unsigned launcher. No override was used. The later observed startup and successful exit supersede that initial pause. See [native acceptance](../connect/tests/NATIVE-ACCEPTANCE.md) for the remaining tests. No .54 GitHub Release was present.

## Historical .51 and .52 results

The previous private build was **0.9.40.52** for Windows 11 x64. No release signature was issued. Keep it out of Git, GitHub Releases and Pages. Use the existing master folder for the paths below.

| Local artifact under `connect/.build/` | SHA-256 |
| --- | --- |
| `0.9.40.52/PinHive-Connect-0.9.40.52-private-portable-win-x64.zip` (41,103,082 bytes) | `bfbbe1ae14f4fae2148f06b8b47bd01393b2eda9e4250191f0a6fde7635c0db7` |
| `0.9.40.52/A/29e7283778e10b6c/PinHiveConnect.exe` and matching B | `29e7283778e10b6c03d8af3cb104fb732ec5cf45c48b7efab9e4ece5c1dda255` |
| Nine-file inventory, 102,411,902 bytes | `17ee2cb039c1748f5552aa6fb8546b7941362ac844627f4895aa4351940409be` |
| `msix-a1044f47ef884d2d9bcb6edd12e08900/PinHive-Connect-0.9.40.52-private-unsigned-x64.msix` and matching copy under `msix-e206304c62dd41f9bb2fb1516f2b1fed/` | `15489395aca91fb189f6588536a0faf10726c34bc111c6869073e78f15412243` |

The launcher, three bundled workers, Node 26.15.0 runtime and four notices are required together. The ZIP contains files at its root. Windows supplies the framework and system components. IPFS Desktop is a separate prerequisite for node operations. No extra Node installation, MSIX deployment, signing enrollment or certificate import is needed for portable use.

The independent A and B passes on this Windows host each repeated compilation. The ZIP builder compares the approved nine paths, sizes, digests and file bytes before encoding each set with fixed ZIP timestamps, order and compression. It compares both resulting archives. From Git Bash run `./connect/.build/67307f9192097c41/runtime/node.exe tools/portable-zip.mjs` to reproduce or check the existing private ZIP. The MSIX packer independently repeated both private packages and checked their containers and tamper probes. Each was 41,286,076 bytes, 13 files and 1,573 blocks. No MSIX installation or removal was attempted.

### Actual observations and limits

- Edge transferred the .51 and .52 ZIPs through local HTTP. The .51 ZIP hash was `dd3a2cdee08a5e117060c5ff762675ddb8fb08d06be0d7cd8fe2cf98cad28ad3`. Both transfers matched their original bytes. The ZIPs carried ZoneId 3. We retained the original Internet zone marking on extracted files, explicitly applying it where PowerShell extraction omitted it. Windows shell Open launched the application. The runtime signature was valid, the PinHive launcher unsigned. No warning was observed. Both Bitdefender services remained active at the checks. No antivirus certification, public SmartScreen reputation or GitHub-origin test is implied. See [Microsoft SmartScreen guidance](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation).
- Both sessions ended through Exit with code 0. The test transfer copies, extraction folders and temporary Desktop profiles were removed. The original ZIPs and build evidence remain. Windows and browser history, protected Connect records and the locally imported disposable request may remain. Removal of the program must never silently delete pins, node data or history.
- On .51 the owner compared and authorized the disposable node and browser session. We verified live storage, identity and pin readings. Expiry previously reported a changed node. The .52 fix sends a distinct signed expiry reason while retaining the original 90-second cutoff. A simulated operation host tested expiration. All 49 resources from the running .52 application matched the local source. Interactive .52 pairing remains unverified.
- The three-file viewer engine check on the real offline daemon, separate private Kubo pin test and the unsuccessful interactive contribution are detailed in [native acceptance](../connect/tests/NATIVE-ACCEPTANCE.md). No live MOOP approval occurred. Offline Edge tests use intercepted responses and disposable test keys. They cannot qualify an actual download.

### Regression evidence

The final Windows run passed 365 tests with no skipped or cancelled cases. The log is `connect/.build/acceptance-final.log`. It includes the actual .52 packaged website worker in sandboxed Edge with simulated approvals, direct comparisons of 49 packaged resources, guest isolation, signed status, revocation, responsive controls and the portable panel. The release proof and GitHub responses in these tests are synthetic. A separate 10/10 viewer run in `connect/.build/portable-viewer.log` used simulated wallet state and checked real Edge downloads against known bytes. A real disposable Kubo cancellation left one unpinned cache block and no verified payload. Live Server reloaded Edge on a temporary CSS change and again when the original bytes were restored.

Git Bash checked the public key fingerprint and refused all four portable operations without approved policy. The .52 GitHub tag lookup returned HTTP 404. The live marker matched .39. The prepared ten-file wallet-enabled .40 Pages tree and direct .39 rollback passed the read-only comparison. The master evidence scan recorded one previously reviewed synthetic credential-URL test in `tests/diagnostics.test.mjs`. The separate changed-file scan found no new credential indicators.

## Owner release process

For .57, the owner signs its version-specific record and uses the single line in `release/0764092fcaab95ee1730709bef7e177ba35d36673a21f74fad43340f3d2ee39b.release.txt` as proof in the GitHub release description. The signing command creates this file only after verifying the signature.

First review the [native acceptance results](../connect/tests/NATIVE-ACCEPTANCE.md) and complete outstanding interactive checks. Only genuine matching release passes in `connect/.build/qualified/VERSION/{A,B}/BUILD_ID` qualify. Never rename or sign the development builds. Keep the release directory, matched builds and evidence locally for renewal.

1. In Git Bash from master run `bash ./tools/sign-connect.sh -Identity`. Verify the Ed25519 SPKI fingerprint `1d94f742f5961b08618006c1d2e76f12083ea96a60b98ad13b848f5324e8e37a`. The wrapper locates PowerShell 7 even if pwsh.exe is absent from PATH. The signing prompt accepts the absolute Windows path to the existing encrypted PKCS#8 PEM outside the project. An existing owner-local `PINHIVE_SIGNING_KEY_FILE` setting is also supported. Never put a passphrase in a command or environment variable.
2. Run **`bash ./tools/sign-connect.sh -PortableSign`**. On first use the command compares the latest qualified builds, constructs the ZIP and local policy, checks both launcher versions and displays the canonical record, version, URL and SHA-256. Check the exact package before typing SIGN and entering the passphrase privately. The verified Node runtime signs and verifies the record. A separate verification reads the saved ZIP and proof. No external OpenSSL installation is required for portable signing. Use `-PortableBuild` for an optional package comparison and `-PortableVerify` for an offline recheck. An existing policy selects its recorded build. Preserve earlier evidence before preparing a different version.
3. In GitHub Releases for `GeoffStengel/pin_hive`, use the exact tag `connect-vVERSION` and ZIP `PinHive-Connect-VERSION-portable-win-x64.zip`. Include the entire single proof line from `release/RECORD_SHA256.release.txt` once in the release description. Keep the canonical record, detached signature and JSON proof locally. The owner controls publication. Drafts and prereleases cannot activate Downloads.
4. Run `bash ./tools/sign-connect.sh -PortableDownloads`. This reads the public tag and downloads the asset, verifies the proof and compares all bytes with the locally built ZIP. Only success writes the active proof in ignored `release/portable-download.json` and its downloaded evidence. Use the [standard website commands](RELEASE.md#local-maintenance) for the initial activation or a different ZIP. No hand-edited URLs or extra files in gh-pages are needed.
5. In Settings → Downloads, download the ZIP and select the saved file for local verification. The browser checks its exact name, length and SHA-256 against authenticated metadata without uploading it. Only on success, extract all files into a new folder, open PinHiveConnect.exe and compare the Desktop Peer ID and browser confirmation code. Follow the warning guidance above. Exit normally before removing the extracted folder. Leave IPFS data and protected history intact.

### Renewal and withdrawal

Records are valid for up to 180 days. Before expiration run `bash ./tools/sign-connect.sh -PortableRenew`, check the unchanged version, inventory and ZIP digest and confirm the higher sequence. Replace the single proof line in that same GitHub Release and run `-PortableDownloads` again. No application rebuild or regular website redeployment is required. For an interrupted signing prompt, resume the prepared policy with `-PortableSign`. A changed ZIP requires a new version.

If a release is unsafe, withdraw the GitHub asset and stop distribution. A signed higher sequence with `revoked` set to true in the policy also disables that version when received. The browser checks the live tag on load, requires the pinned archive and publisher and rejects expired proofs, earlier sequences and downgrades. The highest accepted signed record is remembered locally. New profiles rely on the published site minimum and current GitHub response. An already open tab may retain its previous check until refresh or expiry.

Ed25519 authenticates PinHive metadata that binds the ZIP. Windows separately determines publisher trust and SmartScreen reputation. Wallet signatures establish wallet control and MOOP checks determine protected access. The [MSIX option](../connect/packaging/WINDOWS.md#microsoft-enrollment) retains its own Windows signing and installation requirements.
