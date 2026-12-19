# PinHive interface guidelines

Use the current logo, approved [Digital Network production theme](UI_UX_GUIDELINES.md), compact application frame, and four primary tabs.

- Use one workspace with expandable content and minimal navigation. Workspaces handle tasks and popups primarily handle confirmations.
- Give each screen one primary task. Replace the active content when changing tasks, and use contextual actions.
- Use visual information to communicate meaning. Reveal technical details on demand and use the same vocabulary across workflows.
- Preserve unfinished work. Clear obsolete messages and completed form inputs. Keep approved work running and show the result on return.
- Design mobile-first. Provide visible focus, keyboard navigation, readable contrast and touch targets. Honor reduced motion. Preserve explicit approval, security, and verified evidence.

## Workspaces

| Workspace | Main task |
| --- | --- |
| Pin | Preserve content on your device or request community preservation. |
| Explore | Read the Living Hive overview, browse Pin Requests, and review content for voluntary preservation. **Manage Sources** opens discovery and followed publishers. Manual JSON import is under Settings → Advanced Tools. |
| My Hive | Select **My Pins**, **My Requests**, or **Publications** from the three dashboard cards. The active subsection replaces the others. Publishing moves from request selection to publisher identification to review and approval. |
| Storage | Community opens by default with the verified Founding Hive publication, a chart scoped to its signed requests, and dashes for unavailable measurements. Personal keeps local readings and preferences and places the contribution plan alongside the last row of node readings. |

### Remember data, reset the interface

Switching workspaces or My Hive sections starts at the top and closes optional disclosures, including nested technical details. Restore intentional defaults such as My Pins on entry to My Hive and Saved publications and followed publishers in source management. Close optional Settings and wallet panels when the route changes. Back to Explore closes the source tools while retaining their entries, search, and filters. Opening a direct request from a source can reveal it without changing the saved filters.

Keep the active step, unfinished input, connections, and operation results in the current tab. Keep required confirmation dialogs visible through ordinary navigation. If publication preparation completes offscreen, present its confirmation on return to Publications. An already approved action finishes independently of the visible workspace. A fresh load uses clean controls and restores existing browser or service records under their established persistence rules.

Move focus to the new tab when the focused content was hidden. Leave intentional focus on the destination heading or form control. Settings dismissal returns focus to its trigger when that trigger is still usable. Skip to content is visible on keyboard focus and moves focus to the main workspace without changing routes.

The wallet dropdown shows identity, network and MOOP balance and manages account selection and disconnect. The same **Connect** action works in the dropdown, Content Viewer, My Hive, request form, Personal and protected tool dialog. Explain the connection, balance check and conditional message signature before the action. Keep Settings → Advanced Tools collapsed by default. Contextual JSON and recovery shortcuts select the relevant item there. Keep ordinary CID copying and sharing in view.

In My Requests, show signed and saved state, the latest available publisher receipt, and feed membership as separate evidence. Show the connected node's preservation evidence separately. A pending publisher receipt records submission and pending size verification. An accepted receipt records admission for publication.

Share local observations between cards only for the same canonical CID and connected node. A local pin check or explicit inventory observation is current for one minute. A node change or failed inventory refresh clears the corresponding shared evidence. Keep older inventory labeled stale and never infer absence from an unlisted page.

Storage opens with the contribution ring and labeled metric cards for measured contributions and remaining planned capacity. The selected amount appears in the ring and defines the plan. The ring and metric keys share the measured and remaining colors. The Settings shortcut leads to the same editor. Put contribution scope, exact bytes, and repository evidence in disclosures.

### Guide the user through the task

Keep New Publication visible above the saved history. Use the same collapsed card layout as My Requests. Give each revision its own label, put dates and request counts in the summary, and use normal text with a small state dot. Expanded cards span the workspace and hold the exact CID, technical evidence, JSON and recovery actions. Keep Verify publication and Republish separate. In the wizard, keep progress visible and one primary action per step. Put the transition to confirmation before the included request list. Preserve step scroll and exact prepared bytes through a cancelled or failed publish.

In Explore, keep discovery and its result inline. Show the displayed verified revision and check time separately from live Founding Hive measurements. Distinguish an unavailable source from a verification failure and retain the last verified requests. Default to **Active requests** and keep **Expired** and **All requests** available. Keep repair and subscription controls under **Manage Sources**.

Place temporary notifications in a compact overlay inside the workspace. Preserve the same workspace boundaries before, during and after a notice. Prefer a free spot near the top, avoid primary controls and keep essential outcomes inline. Reveal the skip link only when it has visible keyboard focus.

The footer tour opens only on request. The Storage steps preview each tab without starting polling or changing browser history. Leaving those steps restores the prior workspace. On close, keyboard focus returns to the tour button.

In Pin, preserve **Inspect CID** beside the shared CID field, an accessible clear control inside the field, and the viewer below it. Open the viewer by default and read preview bytes only on explicit request. Put pinning and CID health below it. Keep the CID, preview and scroll context during routine checks. Briefly confirm a verified pin on the initiating action and announce it to screen readers. Keep measured size and recovery details accessible. Leaving Pin retains the entered viewer CID in the current tab and clears previews and temporary evidence. Keep contextual request and local review inputs separate. Explicit handoffs set the new CID. Preserve unfinished requests, a resumable pin confirmation and any approved write.

In My Requests, group secondary actions in a wrapping toolbar with icons and short accessible labels. Put the exact historical browser balance in Technical details. Put the explicit Founding Hive submission first after signing and show the service's independently checked admission alongside the status receipt. A receipt describes admission at the time it occurred.

## Diagnostics and operation feedback

For each meaningful failure, show the time, severity, affected operation and a
safe next step when known. Use [approved diagnostic fields](SECURITY.md#diagnostic-data).
Keep the user's work intact when reporting fails. Use a short, sanitized explanation
instead of raw exception text. Show retained reports across workspace navigation only
within the approved tab lifetime. Test refusal, cancellation, offline recovery, copy
failure, clearing and the report limit with synthetic data.

Keep routine behavior quiet. Record optional-service disablement and recovery as information, and report real availability problems as warnings or errors. A cancelled confirmation and a completed check that finds no pin are ordinary outcomes.

Put meaningful technical failures in the collapsed Diagnostics section at the bottom of Settings. Keep primary messages actionable, report sanitized facts at the failing stage, and keep reports in memory during workspace navigation. Close technical disclosures on exit. Copying or clearing is a deliberate user action. A successful copy highlights the control and announces the result. Failures report an actionable message and a sanitized diagnostic without including the clipboard value.

For network actions, show when the action is ready, working, complete, unavailable, or cooling down with time remaining. Keep the last verified result and its timestamp during an outage. Keep local navigation, copying, and filtering responsive during network activity. Use bounded reads, single-flight protection, shared budgets where available and server-side limits on authenticated services.

### Network operation budgets

Browser budgets conserve resources. Authenticated companion limits apply independently. Use bounded calls, share admission across tabs with Web Locks and local storage where available, respect Retry-After, and preserve confirmed results during failures. Keep periodic work out of hidden tabs when the current view does not need it. A blocked or cancelled operation must allow navigation and expose an actionable state.

| Action | Browser policy | Companion policy |
| --- | --- | --- |
| Publication discovery and Refresh Hive | 60 seconds between cycles, six per rolling hour, at most four automatic. Audit discovery keeps its separate hourly visible-tab policy. | Existing offline publication byte limits plus at most 20 reads per hour. |
| CID health | 30 seconds between cycles, 20 per hour. At most two HEAD requests per admitted check; visible Retry-After applies. | The local pin check uses the shared pin status endpoint. |
| Measure content size | 60 seconds per CID, 10 explicit checks per hour. | 10 reads per hour across callers. |
| Content preview | Five seconds per CID and 30 per hour. Switching CIDs remains immediate. | 30 reads per hour and one active preview. |
| Verify Pin | 15 seconds per CID and 20 per hour. | 40 pin-status reads per hour across callers because the route also supports the pin review flow. Pin confirmation's own verification remains mandatory. |
| Storage metrics | 30 seconds between explicit checks and 20 per hour. | 20 reads per hour; Node Activity keeps its own sampling cadence and an hourly ceiling. |
| Pin inventory | 15 seconds between explicit refreshes, 30 per hour. Single-flight loading and paging retain prior evidence. | 30 reads per hour. Separate page requests may follow immediately. |
| Wallet balance retry | After an insufficient balance or failed read, allow one explicit **Connect** retry every 15 seconds and 20 per hour. Account-change reconciliation and pre-sign checks use existing identity and single-flight controls. | Wallet reads never use the companion. |
| Manual IPFS Desktop connection | 12 explicit checks per hour with existing single-flight and passive backoff. Immediate retry is available after correcting local setup. | Existing pairing limit of five attempts per minute and up to 48 authenticated node readings per hour. |

Browser counters apply per origin. Missing storage or locks reduces coordination to the available browser facilities. Companion counters are in memory and reset on restart. Transfer limits and authorization checks still apply. Network sources may also impose their own cooldowns.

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
| Storage planner | User-selected plan and known logical recorded bytes. The ring and labeled metrics show the selected amount, measured contributions, and remaining capacity. Zero plans and unknown sizes are labeled directly. |
| Repository and disk | The paired node reports repository usage separately. Physical available disk capacity is unavailable in this release. |

The Founding Hive keeps its last valid values and check time after a refresh failure and labels them as earlier results. A new tab or reload without a valid response shows an unavailable state. The local development server explicitly identifies intentional disablement. Frontend-only hosts and transient failures have separate messages. Checks happen at startup, after successful submission, or when requested. Known zero values display as zero. Measurements use decimal MB and GB or bytes for small values. Planning arithmetic retains exact bytes.

The My Hive cards count the connected node's explicit pins, saved requests and drafts, and locally verified publications. Show unavailable inventory as a dash. Known empty inventories use zero. The contribution summary describes recorded history and measured logical bytes for the selected scope. **Settings → IPFS Desktop → Technical details** shows the connected Node ID and inventory capability. The compact selector in My Pins switches contribution history scopes. Older records stay unassigned.

My Pins automatically loads one inventory page while the view is active and refreshes an outdated page on return. A labeled refresh icon shows progress and prevents overlapping operations. Keep earlier same-node results visibly stale after a failed refresh. Distinguish loading, empty and unavailable states, including which results were searched. Inventory coverage explains partial pages, recursive-only compatibility and explicitly listed roots.

Display names use an explicit local name, a known request title, an available node pin name, or Unnamed content. Use an original filename only when reliable evidence is available without retrieval. User names apply to a canonical CID across nodes in this browser origin. Legacy node-specific labels remain a fallback before an explicit save or removal. The original records stay intact.

Use **Content CID** for the preserved object and **Publication CID** for a collection of signed Pin Requests. The publication confirmation shows and copies the exact prepared CID. Protocol names and advanced interchange controls can keep “feed” and “snapshot” where precision matters.

## Shared content cards

- Use the compact header for the icon, title, shortened Content CID, known size, and current classification. The full CID and exact measured bytes belong in the details. The labeled copy button always copies the full CID.
- At two columns, keep both cards in their positions and span the details panel across the row beneath them. At one column, put the panel immediately beneath the selected card. Keep one panel open per gallery. A second activation closes the selected card. Navigation closes optional panels without clearing pending names, filters, or records.
- Put the panel after its card in the DOM. Use a native button with an accessible label, `aria-expanded`, and `aria-controls`. Label the panel with its heading. Preserve focus on the trigger during expansion and restore it when Escape closes the panel. Keep icon controls at least 44 px wide and tall.
- Lead with current evidence, then the full CID and compact metadata. Use two metadata columns when labels and values fit. Group related actions and let them wrap. Preserve the external gateway warning. The pencil and Edit name action open the same local editor. Signed requests have no name editor.
- Pair a labeled search field and filter in one toolbar. Keep counts and search coverage visible, and explain whether an empty result came from a filter or unavailable data. Keep technical shortcuts within a disclosure when ordinary actions can stand on their own.
- Reuse `js/content-cards.js` and `js/ui.js` for structure, focus, copy, metadata and toolbar behavior. Publications uses the shared collapsed cards and full-width panels. Explore reuses the toolbar event wiring and keeps the source and verification information on its own cards.

## Volunteer storage preferences

Earlier preferences in `pinhive-preferences-v1` are read in place. The planner converts the old allowance after its saved reserve into exact decimal bytes. A 500 MB allowance with a 50% reserve opens as a 250 MB plan. A legacy effective amount such as 350.7 MB uses the custom field. A fresh profile starts at 250 MB, matching the prior effective default. **Save Preferences** writes the selected byte count under `pinhive-preferences-v2`. Legacy data and contribution history stay intact. If a saved plan is unreadable, the user can enter and explicitly save an amount.

The plan guides voluntary contributions. Physical disk protection would independently check the node's actual free disk space and minimum safe headroom, then compare the requested size and remaining contribution capacity. Safe enforcement also requires bounded retrieval and a way to handle unexpectedly large or unknown downloads, including partial transfers. Repository usage and logical content sizes are separate observations.

## Node Activity

Preserve the [six approved setup references](../connect/DEVELOPMENT.md#stage-39a1-personal-storage-guide). Keep the Node Activity rings, reading cards and adjacent plan in the same positions in the collapsed guest preview and full authorized dashboard. Keep cyan and lavender for incoming and outgoing traffic. The incoming ratio uses both directions over the same interval.

Use lime (#a8e578) for primary actions, verified and completed states, seafoam (#79bdb8) for information, active steps and history, gray (#82999c) for inactive or unavailable states, amber (#ffc778) for warnings and red (#ef7373) for errors. Pair color with text. Completing instructions alone grants no access.

Connect shows recursive and direct records and unique roots instead of peers, object scans, free disk and uptime. Transfer values and average rates require a separately shared sample. Dashes mean unavailable. Only the terminal profile can supply time series and period accounting. Keep its dashed outbound line and preserve gaps. Never derive contributed storage from repository bytes or infer monthly usage from one interval.

Zero means the measurement succeeded with a result of zero. Show a dash for unmeasured or unknown values and explain the reason nearby. Announce loading and failure through the shared status for the instrument panel. Mark retained observations as stale in their cards and in the chart. Start measurement only while the disclosure is open in the visible Storage workspace. [Sampling behavior and limits](LOCAL_COMPANION.md#node-activity)

Open Node Activity and Resource Protection when entering Storage. Keep both disclosures keyboard operable and respect their state during refreshes. Keep optional background accounting separate from live UI polling. Use a plain decimal field with a decimal keyboard and a visible GB label for the monthly data allowance. Put the UTC reset day, coverage, and advisory status beside it. Show the ratio and remaining allowance only when there are measured bytes for the matching tracking period. Traffic summaries use readable decimal units. Short-range history shows detailed measurements. Longer views show aggregated average rates and keep gaps and partial coverage visible.

Label the ring **Data allowance used** and describe coverage as the share of time measured. Use B/s for sub-kilobyte transfer rates and preserve measured zero. Show chart endpoints and the latest live observation with compact labels. Show estimated data usage and the average rate that would stay within the remaining allowance only when recent measurements meet the coverage rule. The monthly allowance is an advisory tracking preference. [Accounting and coverage](LOCAL_COMPANION.md#bandwidth-accounting-and-advisory-budgets)

## Help & How-to Guides

Use **MOOP Access**, **Hold at least 1 MOOP to unlock this feature.**, **Connect** and **MOOP Verified**. Show the prompt when a protected tool is requested. Storage → Personal keeps the five-step guide and guest summary available ahead of verification. Keep planning, safety limits, cancellation and disconnect separate from the private dashboard. In the restricted wallet-free recovery profile explain that verification is unavailable and omit the wallet action. See the [complete access policy](SECURITY.md#moop-access).

In About and Getting started, explain that PinHive has no recurring or request fees, requests leave MOOP balances unchanged, and volunteers choose whether to preserve content. Acquiring MOOP and running a node can involve outside costs. Keep provider usage and equipment costs separate from PinHive's tracking settings.

Keep Help in Settings and keep the footer shortcut. Use native topic disclosures, one open at a time. Contextual buttons open the matching topic and focus its summary. Closing Settings returns focus to the control that opened it. Use a single guide for each subject and preserve the direct manual pinning shortcut. Keep technical procedures in developer documentation and make in-app guides available without IPFS Desktop or a wallet.

## Contextual feedback

Communicate results close to the control that produced them. A successful copy highlights the button border and briefly shows a green check in the icon's place or in the corner of a text button. Keep its label, size and focus, announce success in a polite screen-reader region, and return the button to its original appearance after about two seconds. A clipboard failure can still show an actionable alert. Reserve floating notifications for events that require attention, and keep important pin and publication results available on their original screens.

In Connect, keep the icon group borderless and preserve each control’s focus and hover treatment. Node checks age to seafoam independently of the website grant. Gray indicates unavailable status. Keep input errors inline. Clear transient notices on workspace changes, allow about three seconds for ordinary success and five for information, and retain important security warnings until dismissed or resolved.

## Future community reporting

Use authenticated, expiring participant records with distinct verified node identities for participation counts. Record pledged storage as timestamped commitments from authenticated participants. For measured community contributions, aggregate verified retention measurements under a documented deduplication rule. Label remaining contribution capacity as reported, with its scope and freshness, until it is independently verified. For independent preservation, obtain CID-verified retrieval and evidence that the recording nodes operate independently. For growth, collect a series of timestamped, comparable, verified observations. Ordinary peer discovery, wallet connections, browser sessions, reservations, and gateway availability each provide different evidence.

## Live verification

Compare the exact Publication CID and verified publisher wallet in a separate wallet-free browser. Use fixtures for stale and unavailable states. Use an already-pinned test CID to verify the volunteer flow without a new write. [Live community discovery tests](COMMUNITY_FEED_PROTOCOL.md#live-community-discovery-tests)

## Wording and evidence

Use the approved labels for each workspace and action. Keep Pin Request, Pin Request Feed,
Pin Request Publisher, Pin to My Device, Request Pin to Hive, My Pins, My Pin Requests,
My Publications, IPFS Desktop, The Hive and The Living Hive as vocabulary references.
Preserve approved shorter labels in context. Wording changes must leave persisted fields,
protocol identifiers and signed structures intact. Separate following publishers from
MOOP eligibility. Distinguish measured traffic, estimates, advisory monthly allowances,
provider charges, physical disk usage and request limits.

Test visible feedback immediately and after cooldown expiry. Check that copying and
navigation still work under network limits. Test the companion's independent limits.
