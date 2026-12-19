# Private lab only. Load the class in memory, never emit an executable.
param([int]$ProcessNumber, [int]$Port, [string]$Image, [string]$Digest, [switch]$CheckRpcAddresses)
$ErrorActionPreference = 'Stop'
if ($CheckRpcAddresses) {
  # Exercise the production parser without opening a repository or a socket.
  $source = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../native/Desktop.cs') -Raw
  $desktop = $source.Substring(0, $source.IndexOf('/* END: Local listener continuity'))
  $exception = [regex]::Match($source, '(?m)^sealed class Unavailable:Exception.*$').Value
  Add-Type -TypeDefinition ($desktop + $exception + @'

public static class AddressTest {
  public static int Parse(string text) {
    try { return Desktop.ParseApi(text); }
    catch (Unavailable e) when (e.Message == "rpc-address") { return 0; }
  }
}
'@)
  foreach ($number in 5001,5002,65535) {
    foreach ($ending in '',"`n","`r`n") {
      if ([AddressTest]::Parse("/ip4/127.0.0.1/tcp/$number$ending") -ne $number) { throw 'RPC port lost' }
    }
  }
  foreach ($address in 'http://localhost:5002','/ip4/0.0.0.0/tcp/5002','/ip6/::1/tcp/5002',
    '/ip4/127.0.0.2/tcp/5002','/ip4/127.0.0.1/tcp/5002/http','/ip4/127.0.0.1/tcp/0',
    '/ip4/127.0.0.1/tcp/65536','/ip4/127.0.0.1/tcp/05002',"/ip4/127.0.0.1/tcp/5002`r`nx") {
    if ([AddressTest]::Parse($address) -ne 0) { throw 'Unexpected RPC address accepted' }
  }
  'PASS 18 local RPC address cases'
  return
}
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
