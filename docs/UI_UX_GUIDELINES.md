# PinHive interface preservation

Consult this reference and [Design guidelines](DESIGN_GUIDELINES.md) before changing any interface or shared component, including during packaging, security work and refactors. These are the owner's approved v0.9.39 decisions.

**Owner approval is required** before changing or removing approved layouts, colors, typography, icons, artwork, button behavior, indicators, navigation or interactions. Keep them intact during unrelated work. When a security or functionality issue conflicts with an approved interaction, explain the issue, demonstrate its impact and propose the smallest correction for approval. Keep the affected capability closed until safe.

## Approved behavior

- Keep Digital Network in production, the logo and compact tagline, centered workspace, desktop navigation and mobile bottom tabs. Four-theme experimentation stays in the offline preview.
- The header shows the wallet icon and **Connect**, or the current shortened address or name. Keep the compact icon treatment at narrow widths. Retain **Connect Wallet** in My Hive and onboarding.
- Center the three indicators against the header independently of both side widths. Preserve the original IPFS Desktop, node identity and website access glyphs, color states, lighting, spacing and tooltips. The compact popover from `ccbbb29` uses a 370px maximum width, 12px minimum side clearance and 14px padding. Preserve keyboard focus, Close, Escape and outside dismissal. Never redirect an icon click straight to Settings.
- Show actual status, setup and troubleshooting. Only offer actions supported by the current session. Opening a popover never requests a signature, grants device access or refreshes a node. A disconnected public tab cannot establish whether Desktop is running. Separate MOOP eligibility, local approval, retrieval and preservation.
- Retain the My Hive welcome artwork and wording, horizontal cards on desktop, stacked cards on mobile, guest drafts and public browsing. Keep verified personal information and authorized node readings distinct. Hide unavailable counts.
- Keep Settings → IPFS Desktop, its inline PinHive Connect link to Downloads, the official Desktop download and troubleshooting. Keep the separate Downloads section and the five-step Personal walkthrough. Only enable a download after release approval and verification.
- Preserve manual CID entry and paste, Inspect CID, the adaptive inert viewer and explicit preservation controls. Keep quiet bounded outage recovery and fail closed on confirmed release mismatches. Never replay sensitive actions.

## Before handoff

Compare affected screens with the approved version in desktop and mobile Edge. Check 44px targets, keyboard focus, long addresses, centering, overflow, reduced motion, guest and authorized states, refusal and recovery. Preserve before-and-after evidence outside public artifacts. Record intentional changes and remaining limits in the [development handoff](DEVELOPMENT_HANDOFF.md).
