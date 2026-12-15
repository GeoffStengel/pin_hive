#Requires -Version 7.2
$ErrorActionPreference = 'Stop'

# START: Verify the proposed Connect source set without staging files
$project = Split-Path -Parent $PSScriptRoot
$expected = @(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'public-source.txt') |
  Where-Object { $_ -and !$_.StartsWith('#') })
$shared = @('founding/eligibility.mjs','LICENSE','package-lock.json','js/config.js','tools/release.mjs','tools/pages.mjs','tests/pages.test.mjs',
  'tools/build-vendor.mjs','js/vendor/LICENSES.txt','js/feed-publication.js',
  'tools/dev.mjs','js/local-pinning.js','js/script.js','js/community.js','js/gateway.js','tests/community.test.mjs','js/logger.js','companion/server.mjs',
  'js/node-activity.js','js/notifications.js','tests/companion.test.mjs','tests/browser.test.mjs','index.html','css/style.css','package.json','docs/CHANGELOG.md',
  'tests/release.test.mjs','docs/RELEASE.md','docs/PUBLIC_WEBSITE_CANDIDATE.md','js/health.js','js/volunteer.js','js/ui.js',
  'js/workspaces.js','js/public-pinning.js','tests/public-candidate.test.mjs','tools/build-verification.mjs',
  'js/vendor/verification.js','js/content-cards.js','js/feeds.js','js/hive.js','js/requests.js','js/wallet.js')
$invalid = @($expected | Where-Object {
  $_ -cnotin $shared -and $_ -cne 'connect/website/connect-actions.js' -and
    $_ -cnotmatch '\Aconnect/(?:[A-Za-z0-9_-]+/)*(?:\.gitignore|[A-Za-z0-9_-]+\.(?:cs|mjs|cjs|ps1|md|txt|html|css|json|js\.txt))\z'
})
if (!$expected.Count -or $invalid.Count -or ($expected | Sort-Object -Unique).Count -ne $expected.Count) {
  throw 'Malformed Connect source allowlist.'
}

$visible = @(& git --no-pager --no-optional-locks -C $project ls-files --cached --others --exclude-standard -- connect @shared)
if ($LASTEXITCODE -ne 0) { throw 'Could not read the Connect source inventory.' }
if (!$visible.Count) { throw 'No Connect source paths were visible.' }
$differences = @(Compare-Object -CaseSensitive $expected @($visible | Sort-Object -CaseSensitive -Unique))
if ($differences.Count) {
  # An unexpected filename can contain operator information.
  throw "Connect source inventory differs from the allowlist in $($differences.Count) path(s)."
}
foreach ($path in $expected) {
  $file = Get-Item -LiteralPath (Join-Path $project $path) -Force
  if ($file.PSIsContainer) { throw 'Connect source entry is a directory.' }
  for ($entry = $file; $null -ne $entry; ) {
    if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Redirected Connect source path.' }
    $entry = if ($entry.PSIsContainer) { $entry.Parent } else { $entry.Directory }
  }
}
"PASS Connect source allowlist ($($expected.Count) paths)"
# END: Verify the proposed Connect source set without staging files
