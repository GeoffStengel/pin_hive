# Development evidence index

Selected findings from older checkpoints. Keep the full working notes in the owner's
private backup. Historical results apply only to the tested builds and fixtures.

## Content Viewer and wallet continuity

The December checkpoint recorded 14 passing targeted checks. Edge comparisons covered
nine widths from 320 to 1440 CSS pixels. Wallet behavior was simulated. No live account
or publication was used. The owner later reported a layout difference in local preview.
Compare equivalent startup, wallet and viewport states before drawing conclusions.
See [approved behavior](../UI_UX_GUIDELINES.md) and [preview limits](../RELEASE.md#local-maintenance).

The shared viewer changed after the unsigned .58 ZIP was built. Preserve that artifact
and assign a new version to any build containing those changes. See [Windows records](../PORTABLE_WINDOWS.md).

## Qualification

Stage 39A recorded some native readings. Stage 39B used synthetic approvals, node replies
and gateway outcomes. Those tests establish neither a witnessed live pin nor clean-machine
acceptance. See the [audit record](../QUALITY_AUDIT.md) and [engineering reviews](ENGINEERING_REVIEWS.md)
for the particular scenarios and limitations. Check the actual candidate before using any result.
