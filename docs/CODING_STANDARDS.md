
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
- Only the project owner manages Git commits, branches, pushes, and deployments.
- Coding agents must never stage, commit, push, merge, or deploy changes.
- Coding agents must never switch branches or modify Git configuration.
- Read-only Git commands are permitted when necessary.
- Leave all completed changes unstaged for owner review.
- Report modified files, test results, and potential concerns.
- Update CHANGELOG.md after significant changes.
- Update DIRECTORY_TREE.md when the file structure changes.
- Preserve README.md and ROADMAP.md without modification unless explicitly approved by the owner.
- Keep unrelated files untouched..

## Protected Project Documents
README.md and ROADMAP.md are owner-controlled documents.

- Do not modify, rewrite, reformat, or automatically update
  either document without explicit owner approval.
- Preserve the original project vision and roadmap.
- Record routine development progress in CHANGELOG.md.
- Report suggested changes separately for owner review.

## Agent Resource Conservation

- Avoid unnecessary full repository inspections.
- Inspect only files relevant to the current task.
- Reserve comprehensive reviews for security audits,
  major architectural changes, and significant releases.

  ## Code Comments and Section Organization

- Organize HTML, CSS, and JavaScript into clearly defined sections.
- Use matching START and END comment markers for each major section.
- Use descriptive section names rather than abbreviations.
- Keep section names consistent between START and END markers.
- Preserve existing comments when modifying code.
- Explain complex logic and security-sensitive operations.
- Avoid unnecessary comments that simply repeat what the code does.

### HTML Example

<!-- ==================== START: Navigation ==================== -->
<!-- Navigation code -->
<!-- ==================== END: Navigation ==================== -->

### CSS Example

/* ==================== START: Navigation ==================== */
/* Navigation styles */
/* ==================== END: Navigation ==================== */

### JavaScript Example

// ==================== START: Wallet Connection ====================
// Wallet connection functionality
// ==================== END: Wallet Connection ====================