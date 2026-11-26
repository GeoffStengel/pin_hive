# PinHive interface guidelines

Use the current logo, dark teal and green palette, compact application frame, and four primary tabs.

- Give each screen one primary task. Replace the active content when changing tasks, and use contextual actions.
- Use visual information to communicate meaning. Reveal technical details on demand and use the same vocabulary across workflows.
- Preserve unfinished work. Clear obsolete messages and completed form inputs. Keep approved work running and show the result on return.
- Design mobile-first. Provide visible focus, keyboard navigation, readable contrast and touch targets. Honor reduced motion. Preserve explicit approval, security, and verified evidence.

## Workspaces

| Workspace | Main task |
| --- | --- |
| Pin | Preserve content on your device or request community preservation. |
| Explore | Read the Living Hive overview, browse Pin Requests, and review content for voluntary preservation. **Manage Sources** replaces the browse view with discovery, imports, and subscriptions. |
| My Hive | Switch among **My Pins**, **My Pin Requests**, and **My Publications**. The active subsection replaces the others. Publishing moves from request selection to publisher identification to review and approval. |
| Storage | Adjust a personal contribution plan and see how recorded content relates to it. Open technical details for repository measurements. |

Navigating to another workspace or subsection starts at the top. Returning to a draft or preview keeps the active step and its data. Back to Explore hides source forms while preserving their entries in the current tab. Stage headings and navigation controls receive focus where useful. Closing an unapproved publication review or leaving My Publications preserves the preview. Approved work continues. Saved records, trusted subscriptions, and storage preferences retain their existing browser or local-service scope.

## Evidence and visual design

The Living Hive leads with a decorative honeycomb and a two-by-two tile grid. On wider screens, the honeycomb sits beside the tiles. Its cells have no node identities or activity. Future interactive cells need verified identities and evidence appropriate to the property they display. Keep the feed heading in the initial view at representative mobile sizes. Offer feed discovery in a new browser and clear filters when a search finds no matches.

Use restrained tinted tiles for comparable measurements. Put the value first and use an icon that reinforces the label. Dashes mark unavailable figures and have accessible explanations. Positive emphasis is reserved for known measurements and confirmed states. Keep timestamps and secondary calculations in disclosures. Refresh feedback is brief and respects reduced motion.

| Measurement | Evidence and scope |
| --- | --- |
| Accepted and measured size | Founding Hive overview from the configured local service. One publisher's admission decisions and logical content measurements. Pending checks and unique accepted content are available under Measurement details. |
| Founding reservations | Reserved bytes out of that publisher's configured allowance. This measures commitments. |
| Requests discovered and PinHive contributions recorded | Browser-local saved feeds and contribution records. A contribution record describes a past verified write for a particular node. |
| Current local preservation | CID pin status checks on the connected node. Show the checked subset and keep unknown states visible. |
| Community nodes and independently verified copies | No verified count is available. The overview shows a dash for each and explains the missing evidence. |
| Storage planner | User allowance, reserved headroom, and known logical recorded bytes. A ring shows measured content within the planned capacity. A bar shows measured, remaining, and reserved amounts. Zero plans and unknown sizes are labeled directly. |
| Repository and disk | The paired node reports repository usage separately. Physical available disk capacity is unavailable in this release. |

The Founding Hive keeps its last valid values and check time after a refresh failure and labels them as earlier results. A new tab or reload without a valid response shows an unavailable state. Checks happen at startup, after successful submission, or when requested. Known zero values display as zero. Measurements use decimal MB and GB or bytes for small values. Planning arithmetic retains exact bytes.

My Pins opens with counts and measured sizes for the selected contribution scope. **Node Details** shows the full connected identifier and lets users switch to earlier scopes. Older records stay unassigned. Cards keep the title, size, recorded date, last checked local status, and copy or health actions in view. **Pin details** contains the full CID, exact bytes and diagnostic information. **Check CID health** still includes public gateway probes. Existing IPFS pins remain expanded and render one page of the paired node's inventory at a time.

## Future community reporting

Use authenticated, expiring participant records with distinct verified node identities for participation counts. For storage totals, collect appropriately scoped, timestamped storage commitments and separately verify available capacity before aggregating it. For independent preservation, obtain CID-verified retrieval and evidence that the recording nodes operate independently. For growth, collect a series of timestamped, comparable, verified observations. Ordinary peer discovery, wallet connections, browser sessions, reservations, and gateway availability each provide different evidence.

## Live verification

Check the existing accepted request against the configured Founding Hive, then publish its first Pin Request Feed through the explicit approval dialog. Discover it from a separate wallet-free browser and compare the exact CID and verified publisher wallet. Use fixtures for stale and unavailable states. Use an already-pinned test CID to verify the volunteer flow without a new write. [Live community discovery tests](COMMUNITY_FEED_PROTOCOL.md#live-community-discovery-tests)
