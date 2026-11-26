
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

## Git Workflow
- Make focused commits with meaningful descriptions.
- Update CHANGELOG.md after significant changes.
- Update DIRECTORY_TREE.md when files change.
- Keep ROADMAP.md aligned with actual progress.
