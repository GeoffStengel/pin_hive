# Private lab only. Load the class in memory, never emit an executable.
param([int]$ProcessNumber, [int]$Port, [string]$Image, [string]$Digest)
$ErrorActionPreference = 'Stop'
$owner = $null
try {
  Add-Type -Path (Join-Path $PSScriptRoot '../native/ConnectedOwner.cs')
  $owner = [ConnectedOwner]::new($ProcessNumber, $Port, $Image, $Digest)
  [Console]::WriteLine($owner.EpochMilliseconds)
  for ($index = 1; $index -le 18; $index++) {
    $line = [Console]::ReadLine()
    if ($null -eq $line) { break }
    if ($line -cnotmatch '^[1-9][0-9]{3,4}$' -or !$owner.Matches([int]$line)) { exit 1 }
    [Console]::WriteLine("verified-$index")
  }
} catch { exit 1 }
finally { if ($owner) { $owner.Dispose() } }
