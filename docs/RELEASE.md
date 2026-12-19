# PinHive release and rollback

## Local maintenance

The two existing checkouts are `pin_hive` (master, editable source) and its sibling `pinhive-pages` (gh-pages, generated files). Use Git Bash from master. No release archive, Git hooks, authorization selectors or hand-maintained manifest hashes are required. Keep signing material outside both folders.

1. From master, run `powershell.exe -NoProfile -File ./tools/website.ps1 -LiveServer` and open [the local site](http://127.0.0.1:5501/) in your wallet browser. Use the reviewed Live Server 5.7.10 engine with the in-memory allowlist, or substitute `-Preview` for the built-in watcher. Avoid serving the checkout with Go Live.
2. Edit `index.html`, `css/style.css` or `js/` and save. The tab refreshes automatically. A full reload clears the in-memory proof. Use **Connect** to verify again. Opening the wallet menu or reloading never initiates a signature. Stop with Ctrl+C and restart after changing the server tooling or wallet mode. For a version bump update `APP_VERSION` in `js/config.js`, the version in `package.json` and both project version entries in `package-lock.json`.

   Both watchers discover compatible browser wallets by default. Use a dedicated development account and inspect the origin and message before approving. The wallet can make its own Ethereum network requests. To test without a real wallet, append `-SimulatedWallet` and look for **Local preview · Simulated wallet**. This temporary account reports 1 MOOP and signs only the simulated ownership message.

   IPFS Desktop and PinHive Connect may remain running. The site on port 5501 uses the public adapter and a same-origin connection policy. Use the separate tab launched by Connect on port 49770 for pairing and independently approved node operations. That tab uses Connect’s bundled website and does not receive Live Server edits.

3. Use `powershell.exe -NoProfile -File ./tools/website.ps1 -Review` for an in-memory inventory. To prepare the site run `powershell.exe -NoProfile -File ./tools/website.ps1`. It builds twice from the working source, compares all bytes and targets only the existing Pages checkout. Start with a clean, synchronized gh-pages checkout. First download activation can also replace the exact pending no-download build from the same source. The tool refuses to overwrite a different pending edit. Master edits can be uncommitted.
4. Run `powershell.exe -NoProfile -File ./tools/website.ps1 -Check` to verify the prepared site against source. Review both diffs. The owner stages, commits and pushes each branch. Preserve CNAME and .nojekyll. Never copy local preview files, a ZIP or a release directory into Pages.
5. For rollback after publication, with master still generating the published site and Pages clean and synchronized, use `powershell.exe -NoProfile -File ./tools/website.ps1 -Rollback`. This prepares the previous validated Pages commit as a forward change. Check with `"$N" tools/pages.mjs static check rollback ../pinhive-pages` using the runtime below before committing. If source has already moved on, the current Pages tip is treated as the retained baseline. Review the reported tree before any Git change.

### Optional read-only checks

```bash
N=./connect/.build/67307f9192097c41/runtime/node.exe
"$N" tools/publication-check.mjs staged
"$N" tools/publication-check.mjs outgoing
```

The master scanner reads staged objects or local commits since origin/master, including commit messages. It uses the local tracking ref without fetching. Inspect any matches privately. These checks can miss secrets or flag test data.

### Owner publication

Confirm the checkout, branch and intended changes separately for master and gh-pages.
The owner stages only reviewed files, inspects the staged diff, commits with separate
title and body arguments, verifies the outgoing commit and pushes the intended branch.
Use the actual reviewed version and scope. Stop on unexpected files, private working
notes or a mismatch. Preserve local exclusions. Do not reinstate old publication hooks.

## Before publication

The owner handles every Git write. Keep master and Pages separate. Check both directories,
staged contents, outgoing commits and the exact intended release before owner publication.
Privately report unexpected files or possible secrets. Preserve rollback and signed download
verification. Keep Pages hosting files outside the IPFS payload. Compare application bytes
and digests when publishing both. Verify HTTPS inventory, retired assets and disconnected
desktop and mobile behavior after an authorized push. Preparation alone proves no deployment.

## Prepared website · v0.9.41

**Earlier preparation evidence.** The later [portable record](PORTABLE_WINDOWS.md) describes
a .57 offer. Check the generated files before relying on any inventory or download state below.

The wallet-enabled Digital Network site is prepared locally with Connect unavailable. The [portable Windows process](PORTABLE_WINDOWS.md#owner-release-process) enables the integrated download through a verified GitHub release. It requires no change to the builder. Publishing these branches does not publish a ZIP.

| Wallet-enabled release | Application bytes | Manifest SHA-256 | Ten-file Pages tree SHA-256 |
|---|---:|---|---|
| 0.9.41 | 796024 | 541b3293298f539e859187015e3fe94ac1cd5d5d10c04a92092085a2887cf11c | 4cb4f7b7212bccd750f18f12f983caab094445ccfcda7f519d2e8c94fa694bb4 |
| 0.9.40 rollback | 796254 | bb64f7b87f37fa096d2529019c3d3ed2ec23a5e0ca8e1e8d1500cc7bc3d152f7 | f43fbd8c10e502aef8fd99dff81fa20549d7cb59918bbb3ee7e659da48a3b509 |
| 0.9.39 historical | 795502 | f9c8968e470ee633bcbaf2960c6d189d43b9de768788e2a0c180a0b74ee7f03b | c43d8d3369d062a784959cc1f7d480561c9582bead53f558e24ec8352a341ca1 |

After publication, from master run `"$N" tools/pages.mjs static verify-live current ../pinhive-pages` once caches settle. Check desktop and mobile startup, refresh, wallet-disconnected controls, Downloads and setup. The [archive inventory](archive/LAUNCH_RECORDS.md#release-archive-inventory) is historical evidence.


## Earlier procedures

Only [Local maintenance](#local-maintenance) describes the current website workflow. [Historical release evidence](archive/RELEASE_HISTORY.md) retains superseded commands.

## GitHub Pages test host

[Historical record](archive/RELEASE_HISTORY.md#github-pages-test-host). Revalidate before reuse.

## Canonical IPFS release importer

[Historical record](archive/RELEASE_HISTORY.md#canonical-ipfs-release-importer). Revalidate before reuse.

## Independent reader and beta stages

[Historical record](archive/RELEASE_HISTORY.md#independent-reader-and-beta-stages). Revalidate before reuse.
