
# PinHive Coding Standards

## General
- Use descriptive names for variables, functions, classes, and IDs.
- Prioritize readability and maintainability.
- Build mobile-first.
- Avoid unnecessary dependencies.
- Keep code compatible with static GitHub Pages hosting.

## HTML
- Use semantic HTML5.
- Include accessible labels and descriptive links.
- Use section comments with START and END markers.
- Avoid inline JavaScript and CSS.

## CSS
- Use CSS custom properties for colors and shared values.
- Group styles into clearly labeled sections.
- Keep responsive rules organized.
- Respect reduced-motion preferences.
- Avoid unnecessary fixed heights.

## JavaScript
- Use const and let instead of var.
- Use descriptive camelCase names.
- Separate functionality into documented sections.
- Handle errors without crashing the interface.
- Never trust user input.
- Never display unverified network data as confirmed.

## Security
- Never commit private keys or decrypted secrets.
- Store sensitive configuration in GPG-encrypted files.
- Do not expose Kubo's administrative API publicly.
- Verify wallet signatures and MOOP balances independently.
- Validate CIDs and enforce storage limits on the backend.
- Treat localStorage as untrusted browser data.
- Never automatically pin content without volunteer consent.

## Change review

Follow the repository agent instructions for scope, owner approvals and Git restrictions.
Keep matching START and END comments, preserve meaningful comments, and explain complex
or sensitive logic. Avoid file-size-only refactors. Cover bug fixes with regression tests.
Keep dependency pins and lockfiles intact. Review security, maintenance, licensing,
compatibility, performance and bundle size before proposing dependency changes.

For significant behavior changes, record the outcome in [the changelog](CHANGELOG.md).
Update the [tree](DIRECTORY_TREE.md) when paths change. Keep implementation details in
their subject guides. Use the [checkpoint](DEVELOPMENT_HANDOFF.md) only when its
handoff criteria apply. Keep README.md and ROADMAP.md owner-controlled.

## Review an affected flow

- For interface changes compare the same viewport, startup phase and access state.
  Follow the [interface checklist](UI_UX_GUIDELINES.md#before-handoff).
- For failed operations verify clean recovery and [diagnostic privacy](SECURITY.md#diagnostic-data).
  Use deliberately fake values and check what is displayed and copied.
- For network work verify [operation budgets](DESIGN_GUIDELINES.md#network-operation-budgets).
  Local copying and navigation must remain usable.
- For security-sensitive changes record the boundary tested and distinguish fixture
  evidence from a real wallet, node, installation or hosted origin.

## Section markers

Use matching labels for major sections. Preserve the surrounding project's style.

```html
<!-- ==================== START: Navigation ==================== -->
<!-- ==================== END: Navigation ==================== -->
```

```css
/* ==================== START: Navigation ==================== */
/* ==================== END: Navigation ==================== */
```

```js
// ==================== START: Wallet Connection ====================
// ==================== END: Wallet Connection ====================
```
