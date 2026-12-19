# PinHive interface preservation

Consult this reference and [Design guidelines](DESIGN_GUIDELINES.md) before changing any interface or shared component, including during packaging, security work and refactors. Use the approved v0.9.39 visual baseline together with later explicitly approved changes.

**Owner approval is required** before changing or removing approved layouts, colors, typography, icons, artwork, button behavior, indicators, navigation or interactions. Keep them intact during unrelated work. When a security or functionality issue conflicts with an approved interaction, explain the issue, demonstrate its impact and propose the smallest correction for approval. Keep the affected capability closed until safe.

## Approved behavior

- Keep Digital Network in production, the logo and compact tagline, centered workspace, desktop navigation and mobile bottom tabs. Four-theme experimentation stays in the offline preview.
- The header shows the wallet icon and **Wallet**, or the current shortened address or name. Keep the compact icon treatment at narrow widths. Use **Connect** in My Hive and onboarding.
- Center the three indicators against the header independently of both side widths. Preserve the original IPFS Desktop, node identity and website access glyphs, color states, lighting, spacing and tooltips. The compact popover from `ccbbb29` uses a 370px maximum width, 12px minimum side clearance and 14px padding. Preserve keyboard focus, Close, Escape and outside dismissal. Never redirect an icon click straight to Settings.
- Show actual status, setup and troubleshooting. Only offer actions supported by the current session. Opening a popover never requests a signature, grants device access or refreshes a node. A disconnected public tab cannot establish whether Desktop is running. Separate MOOP eligibility, local approval, retrieval and preservation.
- Retain the My Hive welcome artwork and wording, horizontal cards on desktop, stacked cards on mobile, guest drafts and public browsing. Keep verified personal information and authorized node readings distinct. Hide unavailable counts.
- Keep Settings → IPFS Desktop, its inline PinHive Connect link to Downloads, the official Desktop download and troubleshooting. Keep the separate Downloads section and the five-step Personal walkthrough. Only enable a download after release approval and verification.
- Preserve manual CID entry and paste, Inspect CID, the adaptive inert viewer and explicit preservation controls. Keep quiet bounded outage recovery and fail closed on confirmed release mismatches. Never replay sensitive actions.

## Pin viewer and wallet continuity

Keep the centered guide, CID field, viewer and action positions stable across startup,
retries and wallet state changes. Preserve guest CID validation. Follow [MOOP Access](SECURITY.md#moop-access)
for protected actions. Keep the entered viewer CID across verification and navigation.
Only **Connect** may start the shared verification flow. Opening the wallet
menu or changing sections never requests ownership proof. Show one wallet session action at a time.
Use **Account detected** for an unverified account and reserve **Connected** and the
**Disconnect wallet** button for verified access. Unverified users can disconnect through
the browser wallet selector without signing. Keep the balance visible and show the verified
status once in the badge. Hide wallet prompts in the verified viewer. Only offer node setup
when a node is needed for retrieval. Keep retrieval and preservation separate.
Do not infer permission to redesign the Pin workspace from a wallet or Connect task.

## Before handoff

Compare affected screens with the approved version in desktop and mobile Edge. Check 320, 375, 390 and 430 CSS pixels, tablet and desktop. Compare equivalent states in the affected preview, built site or embedded viewer. Check 44px targets, keyboard focus, long addresses, centering, overflow, reduced motion, guest and authorized states, refusal and recovery. Preserve before-and-after evidence outside public artifacts. Report intentional changes and limits in the task summary. Update the [checkpoint](DEVELOPMENT_HANDOFF.md) only when its criteria apply.
