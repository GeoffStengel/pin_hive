# Release archive inventory

On December 16, 2026 the owner approved consolidation of exactly 20 loose historical output folders. All 643 files, including 215 distinct file digests, were retained with original relative paths. The original 229 archive entries were independently hashed and compared before replacement. The archived files were read back and compared with the originals before cleanup and verified again afterward. No archive extraction is necessary to inspect the inventory.

- Archive in master under `release/PinHive-qualification-through-0.9.40.zip`. Current size is 8,049,643 bytes with 873 entries.
- Current SHA-256 is `94225b723cf423dc3f6971fc29371c216cc197fa7f4c48ad5aa49d9fc0f62db9`.
- Previous SHA-256 was `bfa9e6680a59774b91c1201d909d485599df20847d568e643b095fa3ea829acf`.
- The new `Historical-releases/SHA256SUMS.txt` covers 13,455,023 bytes. Its SHA-256 is `9d8b5f20d5a70ccd196d5c4cf97b81df67055387ce86f6a5497214b84df7ab38`.
- The original `retained-inventory.csv` still describes the earlier records. The four original source review ZIP and checksum pairs are unchanged outside the archive. Keep all evidence private.

## Kept as working release folders

| Folder | Purpose |
|---|---|
| pinhive-wallet-enabled-v0.9.40 | Current standard application release |
| pinhive-wallet-enabled-v0.9.40-pages-candidate | Prepared Digital Network Pages bytes |
| pinhive-wallet-enabled-v0.9.39-pages-candidate | Direct rollback to the currently published site |

## Consolidated under Historical-releases

| Former folder | Files | Bytes |
|---|---:|---:|
| pinhive-v0.9.27 | 44 | 1684296 |
| pinhive-v0.9.28 | 44 | 878965 |
| pinhive-v0.9.29 | 44 | 881787 |
| pinhive-v0.9.30 | 44 | 938941 |
| pinhive-v0.9.31 | 45 | 950200 |
| pinhive-v0.9.32 | 46 | 912009 |
| pinhive-v0.9.33 | 46 | 912079 |
| pinhive-v0.9.34 | 46 | 663966 |
| pinhive-v0.9.35 | 46 | 681099 |
| pinhive-wallet-enabled-v0.9.35 | 49 | 967888 |
| pinhive-wallet-enabled-v0.9.36 | 49 | 969699 |
| pinhive-wallet-enabled-v0.9.37 | 49 | 972167 |
| pinhive-restricted-wallet-free-v0.9.38-pages-candidate | 9 | 515468 |
| pinhive-wallet-enabled-v0.9.38-pages-candidate | 9 | 779874 |
| review-layout-v0.9.35 | 5 | 227819 |
| review-v0.9.35 | 13 | 83987 |
| review-wallet-enabled-v0.9.35 | 13 | 86382 |
| review-wallet-enabled-v0.9.36 | 14 | 109981 |
| review-wallet-enabled-v0.9.37 | 14 | 118233 |
| review-wallet-enabled-v0.9.37-connect41 | 14 | 120183 |

Only the active forward and direct rollback routes are supported by the three loose folders. An older historical review that expects a loose folder needs the original matching archived evidence. Do not substitute rebuilt bytes, change a release grant or extract over a current release.
