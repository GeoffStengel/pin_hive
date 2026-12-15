#Requires -Version 7.2
param(
  [Parameter(Mandatory)][string]$Distribution,
  [Parameter(Mandatory)][string]$RuntimeDirectory
)
$ErrorActionPreference = 'Stop'
# START: Offline byte comparison to independently authenticated release evidence.
# No process launch, key import, extraction, trust-store change or network lookup.
function Open-EvidenceFile([string]$root, [string]$name, [long]$length) {
  $path = [IO.Path]::GetFullPath((Join-Path $root $name), $PWD.ProviderPath)
  if ($path -cnotmatch '^[A-Za-z]:[\\/]' -or $path.Substring(2).Contains(':')) { throw 'Local files required' }
  $item = Get-Item -LiteralPath $path -Force
  if ($item.PSIsContainer -or $item.Length -ne $length) { throw "Unexpected size for $name" }
  while ($item) {
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Redirected evidence' }
    $item = if ($item.PSIsContainer) { $item.Parent } else { $item.Directory }
  }
  return [IO.File]::OpenRead($path)
}
function Assert-StreamDigest([IO.Stream]$stream, [string]$expected) {
  if ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)) -cne $expected) {
    throw 'Runtime distribution evidence mismatch'
  }
}
# This exact clear-signed document was verified with gpgv. See WINDOWS.md.
$signed = Open-EvidenceFile $Distribution 'metadata/SHASUMS256.txt.asc' 3449
try { Assert-StreamDigest $signed '712591A659BF019E0979F545D322C9C00D9CC5B924C9CC25D20EE3AB850817D0' }
finally { $signed.Dispose() }
$prefix = 'node-v26.15.0-win-x64'
$zip = Open-EvidenceFile $Distribution "runtime/$prefix.zip" 41178511
try {
  Assert-StreamDigest $zip '879421A4C4FC4C77A55C8E12AC1E1DADB3C4D4A52292D89D86A853468BA97F53'
  $zip.Position = 0
  $archive = [IO.Compression.ZipArchive]::new($zip, [IO.Compression.ZipArchiveMode]::Read, $true)
  try {
    foreach ($file in @(
      @{ name='node.exe'; path='runtime/node.exe'; bytes=99943752; digest='0F5ADBD4CE3862A1E2105A32F0EEEF8343CE57292547CA2E41B2F82FFB86DC73' }
      @{ name='LICENSE'; path='notices/Node-LICENSE.txt'; bytes=159309; digest='CBC91DBA25C546898544155E1C0FCE897F00E3F1DF0AFC795B8DA891D38F92D9' }
    )) {
      $name = "$prefix/" + $file.name
      $members = @($archive.Entries.Where({ $_.FullName -eq $name }))
      if ($members.Count -ne 1 -or $members[0].FullName -cne $name -or $members[0].Length -ne $file.bytes) {
        throw 'Unexpected Node archive inventory'
      }
      $member = $members[0].Open()
      try { Assert-StreamDigest $member $file.digest } finally { $member.Dispose() }
      $retained = Open-EvidenceFile $RuntimeDirectory $file.path $file.bytes
      try { Assert-StreamDigest $retained $file.digest } finally { $retained.Dispose() }
    }
  } finally { $archive.Dispose() }
} finally { $zip.Dispose() }
'verified-node-26.15.0-zip-members'
# END: Offline byte comparison
