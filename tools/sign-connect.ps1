#Requires -Version 7.4
[CmdletBinding(DefaultParameterSetName='Identity')]
param(
  [Parameter(ParameterSetName='Identity')][switch]$Identity,
  [Parameter(ParameterSetName='Review',Mandatory)][switch]$Review,
  [Parameter(ParameterSetName='Inputs',Mandatory)][switch]$Inputs,
  [Parameter(ParameterSetName='PortableBuild',Mandatory)][switch]$PortableBuild,
  [Parameter(ParameterSetName='PortableVerify',Mandatory)][switch]$PortableVerify,
  [Parameter(ParameterSetName='PortableRenew',Mandatory)][switch]$PortableRenew,
  [Parameter(ParameterSetName='PortableSign',Mandatory)][switch]$PortableSign,
  [Parameter(ParameterSetName='PortableDownloads',Mandatory)][switch]$PortableDownloads,
  [Parameter(ParameterSetName='Sign',Mandatory)][switch]$Sign,
  [Parameter(ParameterSetName='Downloads',Mandatory)][switch]$Downloads
)
$ErrorActionPreference = 'Stop'
# START: Local verification and explicit owner signing. Never sign a launcher or MSIX here.
$root = Split-Path -Parent $PSScriptRoot
$node = Join-Path $root 'connect/.build/67307f9192097c41/runtime/node.exe'
$portable = $PortableRenew -or $PortableBuild -or $PortableSign -or $PortableDownloads -or $PortableVerify
$driver = if ($portable) {Join-Path $PSScriptRoot 'portable-release.mjs'} else {Join-Path $PSScriptRoot 'connect-release.mjs'}
if ((Get-FileHash -LiteralPath $node).Hash -cne '0F5ADBD4CE3862A1E2105A32F0EEEF8343CE57292547CA2E41B2F82FFB86DC73' -or
    (Get-ChildItem Env: | Where-Object Name -Match '^(NODE_OPTIONS|NODE_PATH|NODE_COMPILE_CACHE|NODE_V8_COVERAGE|OPENSSL_CONF|OPENSSL_MODULES|NODE_EXTRA_CA_CERTS)$')) {
  throw 'Use the verified runtime and a clean local environment.'
}
function Read-ReleasePlan([string]$mode) {
  $value = & $node --no-addons --no-global-search-paths $driver $mode
  if ($LASTEXITCODE -ne 0) { throw 'Release review stopped before signing.' }
  $value | ConvertFrom-Json -AsHashtable
}
if ($PortableBuild) { Read-ReleasePlan build; return }
if ($PortableVerify) { Read-ReleasePlan verify; return }
if (!$Sign -and !$Downloads -and !$portable) {
  if ($Review) { Read-ReleasePlan review }
  elseif ($Inputs) { Read-ReleasePlan inputs }
  else { Read-ReleasePlan identity }
  return
}
$plan = if ($PortableRenew) { Read-ReleasePlan renew } else { Read-ReleasePlan prepare }
$inspect = $plan.inspection
$package = [IO.File]::Open($plan.path,'Open','Read','Read')
try {
  $proofInput = @{}
  if ($portable) {
    if ([IO.Path]::GetFileName($plan.path) -cnotmatch '\APinHive-Connect-\d+(\.\d+){3}-portable-win-x64\.zip\z') {
      throw 'Expected the compared portable package.'
    }
    if ($inspect.launcherSha256 -cnotmatch '\A[0-9a-f]{64}\z' -or
        [IO.Path]::GetFileName($plan.path) -cne "PinHive-Connect-$($inspect.version)-portable-win-x64.zip") {
      throw 'Invalid launcher or portable version.'
    }
    $buildId = $inspect.launcherSha256.Substring(0,16)
    foreach ($pass in 'A','B') {
      $launcher = Join-Path $root "connect/.build/qualified/$($inspect.version)/$pass/$buildId/PinHiveConnect.exe"
      $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($launcher)
      if ($info.FileVersion -cne $inspect.version -or $info.Comments -cne 'PinHive Connect' -or
          (Get-FileHash -LiteralPath $launcher).Hash -ne $inspect.launcherSha256) {
        throw 'A release launcher matching the reviewed ZIP is required.'
      }
    }
    Write-Host 'Portable ZIP. Ed25519 authenticates PinHive release metadata only. No Windows signature.'
  } else {
    $report = & (Join-Path $root 'connect/packaging/private-msix.ps1') -InspectSigned $plan.path @inspect
    if ($report.stage -cne 'signature-manifest-payload-only' -or $report.installAuthorized -ne $false) {
      throw 'Windows inspection failed.'
    }
    $proofInput.inspection=$report
  }
  $mode = 'downloads'
  if ($Sign -or $PortableSign -or $PortableRenew) {
    $mode = 'finish'
    if ([Console]::IsInputRedirected) { throw 'Use an interactive local console.' }
    $record = [Convert]::FromBase64String($plan.record)
    $digest = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($record)).ToLowerInvariant()
    if ($plan.recordPath -cne (Join-Path $root "release/$digest.record")) { throw 'Record mismatch.' }
    $summary = [Text.Encoding]::UTF8.GetString($record) | ConvertFrom-Json
    Write-Host "Version $($summary.version)   SHA-256 $($summary.sha256)"
    Write-Host ([Text.Encoding]::UTF8.GetString($record))
    if ((Read-Host "Type SIGN to authorize this exact PinHive record ($digest)") -cne 'SIGN') { throw 'Cancelled.' }
    if ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge $inspect.RecordExpiresMs) { throw 'Release expired.' }
    if (!(Test-Path -LiteralPath $plan.recordPath)) {
      $file = [IO.File]::Open($plan.recordPath,'CreateNew','Write','None')
      try { $file.Write($record,0,$record.Length); $file.Flush($true) } finally { $file.Dispose() }
    }
    $stream = [IO.File]::OpenRead($plan.recordPath)
    try {
      if ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)) -ne $digest) { throw 'Changed record.' }
      $signaturePath = $plan.recordPath + '.sig'
      if (!(Test-Path -LiteralPath $signaturePath)) {
        if ($PortableSign -or $PortableRenew) {
          $pathToKey = $env:PINHIVE_SIGNING_KEY_FILE
          if (!$pathToKey) { $pathToKey = (Read-Host 'Local path to your existing encrypted PEM outside the project').Trim().Trim('"') }
          if (![IO.Path]::IsPathFullyQualified($pathToKey)) { throw 'Use an absolute Windows path.' }
          $pathToKey = [IO.Path]::GetFullPath($pathToKey)
          if ($pathToKey.StartsWith((Split-Path -Parent (Split-Path -Parent $root))+'\',[StringComparison]::OrdinalIgnoreCase)) {
            throw 'The encrypted key must remain outside the project.'
          }
          $info = [Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $node).Path)
          $info.UseShellExecute = $false
          $info.Environment['PINHIVE_SIGNING_KEY_FILE'] = $pathToKey
          $info.StandardInputEncoding = [Text.UTF8Encoding]::new($false)
          $info.RedirectStandardInput = $true
          foreach ($arg in @('--no-addons','--no-global-search-paths',$driver,'owner-sign',$digest)) {
            $info.ArgumentList.Add($arg)
          }
          $unlock = Read-Host 'Unlock the PinHive signing key locally' -AsSecureString
          try {
            $pointer = [Runtime.InteropServices.Marshal]::SecureStringToGlobalAllocUnicode($unlock)
            try {
              $raw = [byte[]]::new($unlock.Length * 2)
              [Runtime.InteropServices.Marshal]::Copy($pointer,$raw,0,$raw.Length)
              $encoded = [Text.Encoding]::Convert([Text.Encoding]::Unicode,[Text.Encoding]::UTF8,$raw)
              $signer = [Diagnostics.Process]::Start($info)
              try {
                $signer.StandardInput.BaseStream.Write($encoded,0,$encoded.Length)
                $signer.StandardInput.Close()
                if (!$signer.WaitForExit(90000) -or $signer.ExitCode -ne 0) { throw 'Signing failed.' }
              } finally { $signer.Dispose() }
            } finally {
              if ($raw) { [Array]::Clear($raw) }
              if ($encoded) { [Array]::Clear($encoded) }
              [Runtime.InteropServices.Marshal]::ZeroFreeGlobalAllocUnicode($pointer)
            }
          } finally { $unlock.Dispose() }
          Read-ReleasePlan verify
          return
        }
        $openssl = $env:PINHIVE_OPENSSL
        $keyFile = $env:PINHIVE_SIGNING_KEY_FILE
        if (![IO.Path]::IsPathFullyQualified($openssl) -or ![IO.Path]::IsPathFullyQualified($keyFile) -or
            $env:PINHIVE_OPENSSL_SHA256 -cnotmatch '\A[0-9A-Fa-f]{64}\z' -or
            (Get-FileHash -LiteralPath $openssl).Hash -ne $env:PINHIVE_OPENSSL_SHA256 -or
            [IO.Path]::GetFullPath($keyFile).StartsWith((Split-Path -Parent $root)+'\',[StringComparison]::OrdinalIgnoreCase)) {
          throw 'Use owner-local MSIX signing settings.'
        }
        $info = [Diagnostics.ProcessStartInfo]::new($openssl)
        $info.UseShellExecute = $false
        $info.RedirectStandardOutput = $true
        foreach ($arg in @('pkeyutl','-sign','-rawin','-inkey',$keyFile,'-in',$plan.recordPath)) {
          $info.ArgumentList.Add($arg)
        }
        $signer = [Diagnostics.Process]::Start($info)
        try {
          $signature = [byte[]]::new(64)
          $signer.StandardOutput.BaseStream.ReadExactly($signature)
          if ($signer.StandardOutput.BaseStream.ReadByte() -ne -1 -or !$signer.WaitForExit(5000) -or
              $signer.ExitCode -ne 0) { throw 'Signature unavailable.' }
          # A failed or wrong-key signature must never occupy the approved record's filename.
          $proofInput.signature = [Convert]::ToBase64String($signature)
        } finally { $signer.Dispose() }
      }
    } finally { $stream.Dispose() }
  }
  # Recreate the canonical bytes, recheck the locked package and validate
  # the detached signature with the pinned public key before issuing proof.
  $proofInput | ConvertTo-Json -Depth 4 -Compress | & $node --no-addons --no-global-search-paths $driver $mode
  if ($LASTEXITCODE -ne 0) { throw 'No verified release output. Do not publish.' }
} finally { $package.Dispose() }
# END: Local verification and explicit owner signing
