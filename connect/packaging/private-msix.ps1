#Requires -Version 7.4
param([switch]$Repeat, [switch]$ResourceCandidate, [switch]$LicensedCandidate, [string]$VerifyOnly, [string]$InspectSigned,
  [switch]$OperationalCandidate, [switch]$PrepareReview, [switch]$SigningInput, [string]$RuntimeDistribution,
  [ValidateSet('A','B')][string]$ComparedBuild,
  [string]$CandidateLauncherSha256, [string]$CandidateObserverSha256,
  [string]$CandidateWebsiteSha256, [string]$CandidateOperationsSha256, [string]$CandidateContainerSha256,
  [long]$PackageBytes, [long]$RecordExpiresMs,
  [string]$PackageSha256, [string]$SignerSha256, [string]$ManifestSha256, [string]$PayloadSha256,
  [string]$ProjectLicenseSha256, [string]$Identity, [string]$Publisher, [string]$Version)
$ErrorActionPreference = 'Stop'
if (($PSBoundParameters.ContainsKey('InspectSigned') -and !$InspectSigned) -or
    ($PSBoundParameters.ContainsKey('VerifyOnly') -and !$VerifyOnly)) { throw 'Missing package path' }
if (($Repeat -and ($VerifyOnly -or $InspectSigned)) -or ($VerifyOnly -and $InspectSigned)) { throw 'Choose one operation' }
if (!$InspectSigned -and ($PackageSha256 -or $SignerSha256 -or $ProjectLicenseSha256 -or
    (!$SigningInput -and ($ManifestSha256 -or $PayloadSha256 -or $Identity -or $Publisher -or $Version)) -or
    $PSBoundParameters.ContainsKey('PackageBytes') -or $PSBoundParameters.ContainsKey('RecordExpiresMs'))) {
  throw 'Signing inputs require InspectSigned'
}
# START: Private, unsigned, read-only Stage 40 rehearsal. No installer execution.
$connect = Split-Path -Parent $PSScriptRoot
$development = $OperationalCandidate -and $PSBoundParameters.ContainsKey('ComparedBuild')
$developmentLauncher = 'A77B9A55E0479DE5016BDCEE5EE10B1E1B8243C0859BEE63D71A36513D57AD13'
if (($InspectSigned -and ($ResourceCandidate -or $LicensedCandidate)) -or ($ResourceCandidate -and $LicensedCandidate)) {
  throw 'Choose exactly one private or signed profile'
}
if ($SigningInput) {
  if ($OperationalCandidate -or $LicensedCandidate -or $ResourceCandidate -or $PrepareReview -or $InspectSigned -or
      (!$Repeat -and !$VerifyOnly)) { throw 'Choose a separate release input comparison' }
  if ($Identity -cnotmatch '\A[A-Za-z0-9.-]{3,50}\z' -or $Identity -match 'lab' -or
      $Publisher -cnotmatch '\ACN=[^\r\n]+\z' -or $Publisher -match 'placeholder|[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069\ufffe\uffff]' -or
      $Publisher.Length -gt 8192 -or $Version -cnotmatch '\A(0|[1-9][0-9]{0,4})(\.(0|[1-9][0-9]{0,4})){3}\z' -or
      @($Version.Split('.') | Where-Object { [int]$_ -gt 65535 }).Count -or
      [version]$Version -le [version]'0.9.38.49') { throw 'Missing future release identity' }
  foreach ($pin in $ManifestSha256,$PayloadSha256) {
    if ($pin -cnotmatch '\A[0-9a-f]{64}\z') { throw 'Missing independent release inventory' }
  }
}
if ($OperationalCandidate -or $SigningInput) {
  if ($ResourceCandidate -or $LicensedCandidate -or $InspectSigned -or
      ($VerifyOnly -and $PrepareReview) -or (!$VerifyOnly -and !(($PrepareReview -or $SigningInput) -and $Repeat))) {
    throw 'Select a repeated private preparation or a separately pinned verification'
  }
  foreach ($pin in @($CandidateLauncherSha256,$CandidateObserverSha256,$CandidateWebsiteSha256,$CandidateOperationsSha256)) {
    if ($pin -cnotmatch '\A[0-9A-Fa-f]{64}\z') { throw 'Missing independent operational input digest' }
  }
  if (($VerifyOnly -and $CandidateContainerSha256 -cnotmatch '\A[0-9A-Fa-f]{64}\z') -or
      (!$VerifyOnly -and $CandidateContainerSha256)) { throw 'VerifyOnly requires the reviewed container digest' }
} elseif ($PrepareReview -or @($PSBoundParameters.Keys -like 'Candidate*').Count) {
  throw 'Operational input requires the private operational profile'
}
$buildId = if ($LicensedCandidate) { '43c3fd6662f9ccc2' } elseif ($ResourceCandidate) { '3aa12dc12e1b3118' } else { 'ba82539d9479de3e' }
$labVersion = if ($LicensedCandidate) { '0.9.32.40' } else { '0.9.31.40' }
if ($OperationalCandidate -or $SigningInput) {
  $buildId = $CandidateLauncherSha256.Substring(0,16).ToLowerInvariant()
  if ($SigningInput -and $buildId -in @('114522d8e74855a7','42c8a0e6fb43d62b','c65c4b2b764f2364','8eae6aff678035db','29e7283778e10b6c','1b65fefcce80a908','a77b9a55e0479de5')) { throw 'Private launcher' }
  if ($PrepareReview -and $buildId -ceq '114522d8e74855a7') {
    throw 'Historical .49 application cannot be staged as a new candidate'
  }
  $labVersion = '0.9.38.49'
  if ($development) {
    if ($CandidateLauncherSha256 -ne $developmentLauncher -or
        $CandidateObserverSha256 -ne '1076C2F3327667A1A6A0B7C7CCE85F9D71F39D94DC1F06C62F2862E86E7FAA72' -or
        $CandidateWebsiteSha256 -ne '1ACA6E0C7B0150723BFFEE3979D58FE945EC45A28DBDB7D650AF80E2C843711A' -or
        $CandidateOperationsSha256 -ne '9A3BE9409CA4172BFDEF07889192B3320DC8CFD726E2202E5058C4A49700DE6A') {
      throw 'Unreviewed private development payload'
    }
    $labVersion = '0.9.41.54'
  }
  if ($SigningInput) { $labVersion = $Version }
}
$app = Join-Path $connect ".build/$buildId"
# The compiler and packer agree on a pair of generated folders under master.
if ($development) {
  $app = Join-Path $connect ".build/$labVersion/$ComparedBuild/$buildId"
} elseif ($PSBoundParameters.ContainsKey('ComparedBuild')) {
  if (!$SigningInput -or $VerifyOnly -or $ComparedBuild -cnotin @('A','B')) {
    throw 'Compared output requires release input preparation'
  }
  $app = Join-Path $connect ".build/qualified/$Version/$ComparedBuild/$buildId"
}
$art = Join-Path $connect '.build'
$sdk = Join-Path $connect '.build/sdk/bin/10.0.26100.0/x64'
$tools = [ordered]@{
  'makeappx.exe' = '58D5E69FD0322F960AFBE34AFED0EDA66A5D001811EE838D1C7165130C3D55E5'
  'signtool.exe' = '0D0189AF3356554A462C2A60D0D59F6006B68D743F5C0CC93C530B083706F075'
  'appxpackaging.dll' = 'DFD97CB53F559227927A3209B302C38B29B014FC0F025C9162736430240F9D51'
  'appxsip.dll' = '69CF9267428FE86D596DD3E4C423089CFFB399147B5FB549A7D150830950F0A5'
  'opcservices.dll' = '91BD01CDFC90397E55AEB0D6182545545EC62A14C43A358817D9D7F9BFDF3419'
  'mssign32.dll' = '5532C1E7CE8320010B1AEE94FD6F3C2B07FB18F5EB8DAF59C224719A0BDD9BF9'
  'wintrust.dll' = '380C0A0C4EFF9E0B267FCF95E77D6D6023C97C0CCA26770B64DEBC9826FC6754'
}
$expected = [ordered]@{
  'PinHiveConnect.exe' = 'BA82539D9479DE3ED1FB8A35B9948CC8BDA6F2FEA0A64E7857DB4FCD93F64312'
  'observer.cjs' = 'CE45E5BB5175CFB1E03E8B8F8A4848E8B417F92071354A2E6925A74AC4C60A4B'
  'website.cjs' = 'DE520E71230FEBB6A1F24BD5C2BEF369E7D44C762D6B90D5ACDE5FE1E5924369'
  'runtime/node.exe' = '0F5ADBD4CE3862A1E2105A32F0EEEF8343CE57292547CA2E41B2F82FFB86DC73'
  'notices/Node-LICENSE.txt' = 'CBC91DBA25C546898544155E1C0FCE897F00E3F1DF0AFC795B8DA891D38F92D9'
  'notices/Vendor-LICENSES.txt' = '1060ECADBE7C86B54B5C4CBDD0E1A2BE28770525F428391BDDA802B0DDD4504F'
  'Assets/StoreLogo.png' = '8C0273404B2AA35FD92AAB9119699F1AF1CC7A5B29312206765CD39A003AC26E'
  'Assets/Square44x44Logo.png' = '03B7888934927CDC05E0E9CAA934F892944AC3342952D52569E8B552E785DE22'
  'Assets/Square150x150Logo.png' = '20439EAB8F7DCFBC0B5817CCCDD2D4829D4DA0345A97C57EABE74043BB1DC3C3'
}
if ($ResourceCandidate) {
  $expected['PinHiveConnect.exe'] = '3AA12DC12E1B3118E3110CBCA6C2EDFE00A687141186BDEAA35311098BB0A2E9'
  $expected['website.cjs'] = 'A1C228FED1708604E8F11110AD4E26B7BB8E3BAFB7491E85BE2CACFFAFEEDE98'
}
$licensePin = '2BDA8CD6128F8C491A11BA8192E5820814036D5C491806362976E2421C957AC2'
$attributionPin = '546A8726C4D254A62367ED806DE76A3152082642C6B44DA5FCF7282A547E841A'
if ($LicensedCandidate) {
  $expected['PinHiveConnect.exe'] = '43C3FD6662F9CCC2AEE464204A9F3AF4759375F2FAA71A8A11B68A38F673AFD0'
  $expected['website.cjs'] = '46503C5C23E6CFE5CE5C228482B6F6C580B64CC31E4053A4A16EA5284844EB5B'
  $expected['notices/PinHive-LICENSE.txt'] = $licensePin
  $expected['notices/ATTRIBUTION.txt'] = $attributionPin
}
if ($OperationalCandidate -or $SigningInput) {
  $expected['PinHiveConnect.exe'] = $CandidateLauncherSha256.ToUpperInvariant()
  $expected['observer.cjs'] = $CandidateObserverSha256.ToUpperInvariant()
  $expected['website.cjs'] = $CandidateWebsiteSha256.ToUpperInvariant()
  $expected['operations.cjs'] = $CandidateOperationsSha256.ToUpperInvariant()
  $expected['notices/Vendor-LICENSES.txt'] = 'C9348E2B10F2119BBE89876CC08CB0CAB0488A229BBA36A2E761A14D6ED6399D'
  $expected['notices/PinHive-LICENSE.txt'] = $licensePin
  $expected['notices/ATTRIBUTION.txt'] = $attributionPin
}
$manifest = @"
<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
 xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
 xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
 IgnorableNamespaces="uap rescap">
 <Identity Name="PinHive.Connect.Stage40.Lab" Publisher="CN=PinHive Connect Experimental Placeholder" Version="$labVersion" ProcessorArchitecture="x64" />
 <Properties>
  <DisplayName>PinHive Connect (Private Lab)</DisplayName>
  <PublisherDisplayName>PinHive Connect Experimental Placeholder</PublisherDisplayName>
  <Logo>Assets\StoreLogo.png</Logo>
 </Properties>
 <Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.22631.0" MaxVersionTested="10.0.26100.0" /></Dependencies>
 <Resources><Resource Language="en-US" /></Resources>
 <Applications>
  <Application Id="Connect" Executable="PinHiveConnect.exe" EntryPoint="Windows.FullTrustApplication">
   <uap:VisualElements DisplayName="PinHive Connect (Private Lab)" Description="Read-only local node status. Install IPFS Desktop separately."
    BackgroundColor="#112023" Square150x150Logo="Assets\Square150x150Logo.png" Square44x44Logo="Assets\Square44x44Logo.png" />
  </Application>
 </Applications>
 <Capabilities><rescap:Capability Name="runFullTrust" /></Capabilities>
</Package>
"@
if ($development) {
  $manifest = $manifest.Replace('PinHive.Connect.Stage40.Lab','PinHive.Connect.Development.Lab').
    Replace('PinHive Connect Experimental Placeholder','PinHive Connect Development').
    Replace('(Private Lab)','(Private Development)').
    Replace('Read-only local node status.', 'Private testing only.')
} elseif ($OperationalCandidate) {
  $manifest = $manifest.Replace('PinHive.Connect.Stage40.Lab','PinHive.Connect.Operations.Lab').
    Replace('(Private Lab)','(Private Operations)').
    Replace('Read-only local node status.', 'Private node checks only. Content operations disabled.')
}
if ($SigningInput) {
  # Independent of the Node generator. Compare both exact digests before SDK use.
  $escaped = $Publisher.Replace('&','&amp;').Replace('"','&quot;').Replace('<','&lt;').Replace('>','&gt;')
  $manifest = $manifest.Replace('PinHive.Connect.Stage40.Lab',$Identity).
    Replace('PinHive Connect (Private Lab)','PinHive Connect').
    Replace('Read-only local node status.', 'Connect to your local IPFS node.').
    Replace('CN=PinHive Connect Experimental Placeholder','PinHive Connect Experimental Placeholder').
    Replace('PinHive Connect Experimental Placeholder',$escaped)
}
$manifestBytes = [Text.Encoding]::UTF8.GetBytes($manifest.Replace("`r`n","`n"))
$expected['AppxManifest.xml'] = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($manifestBytes))
if ($SigningInput) {
  [string[]]$orderedPaths = @($expected.Keys)
  [Array]::Sort($orderedPaths, [StringComparer]::Ordinal)
  $rows = foreach ($entry in $orderedPaths) { $expected[$entry].ToLowerInvariant() + '  ' + $entry + "`n" }
  $computed = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($rows -join '')))
  if ($orderedPaths.Count -ne 13 -or $ManifestSha256 -cne $expected['AppxManifest.xml'].ToLowerInvariant() -or
      $computed.ToLowerInvariant() -cne $PayloadSha256) { throw 'Wrong operational release inputs' }
}
function Assert-PlainPath([string]$path) {
  $item = Get-Item -Force -LiteralPath $path
  while ($item) {
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Redirected input' }
    $item = if ($item.PSIsContainer) { $item.Parent } else { $item.Directory }
  }
}
function Assert-Hash([string]$path, [string]$digest) {
  Assert-PlainPath $path
  if ((Get-FileHash -LiteralPath $path).Hash -cne $digest) { throw "Changed input $([IO.Path]::GetFileName($path))" }
}
# Stream all payload files, checking the approved digest independently of the block map.
function Test-LabArchive([string]$path, [switch]$TamperProbe, [switch]$SignedCandidate) {
  Assert-PlainPath $path
  $maximum = if ($SignedCandidate) { 128MB } else { 50MB }
  if ((Get-Item -LiteralPath $path).Length -gt $maximum) { throw 'Container size' }
  $archive = [IO.Compression.ZipFile]::OpenRead($path)
  try {
    $allowed = @($expected.Keys) + @('AppxBlockMap.xml','[Content_Types].xml')
    if ($SignedCandidate) {
      $allowed += 'AppxSignature.p7x'
      $signatureEntry = $archive.GetEntry('AppxSignature.p7x')
      if (!$signatureEntry -or !$signatureEntry.Length -or $signatureEntry.Length -gt 1MB) { throw 'Signature entry' }
    }
    if ($archive.Entries.Count -ne $allowed.Count -or (Compare-Object -CaseSensitive $allowed @($archive.Entries.FullName))) { throw 'Container inventory' }
    $map = $archive.GetEntry('AppxBlockMap.xml')
    if ($map.Length -gt 512KB -or $archive.GetEntry('[Content_Types].xml').Length -gt 16KB) { throw 'Metadata size' }
    $reader = [Xml.XmlReader]::Create($map.Open(), [Xml.XmlReaderSettings]@{ DtdProcessing='Prohibit'; CloseInput=$true; MaxCharactersInDocument=524288 })
    try { $xml = [xml]::new(); $xml.XmlResolver = $null; $xml.Load($reader) } finally { $reader.Dispose() }
    if ($xml.DocumentElement.HashMethod -cne 'http://www.w3.org/2001/04/xmlenc#sha256') { throw 'Block algorithm' }
    $names = @($xml.BlockMap.File | ForEach-Object { $_.Name.Replace('\','/') })
    if ($names.Count -ne $expected.Count -or (Compare-Object -CaseSensitive @($expected.Keys) $names)) { throw 'Block map inventory' }
    $inventory = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
    $buffer = [byte[]]::new(65536)
    $count = 0
    $bytes = 0L
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
      foreach ($file in $xml.BlockMap.File) {
        $name = $file.Name.Replace('\','/')
        $entry = $archive.GetEntry($name)
        $bytes += $entry.Length
        if ($entry.Length -ne [long]$file.Size -or $bytes -gt 102MB) { throw 'Payload size' }
        $stream = $entry.Open()
        $whole = [Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
        try {
          $remaining = $entry.Length
          foreach ($block in $file.Block) {
            $size = [int][math]::Min(65536L, $remaining)
            if ($size -le 0) { throw 'Extra block' }
            $stream.ReadExactly($buffer,0,$size)
            if ($TamperProbe) { $buffer[0] = $buffer[0] -bxor 1 }
            if ([Convert]::ToBase64String($sha.ComputeHash($buffer,0,$size)) -cne $block.Hash) { throw 'Block mismatch' }
            $whole.AppendData($buffer,0,$size)
            $count++
            $remaining -= $size
          }
          if ($remaining -or $stream.ReadByte() -ne -1) { throw 'Truncated block map' }
          $digest = $whole.GetHashAndReset()
          $hex = [Convert]::ToHexString($digest)
          if ($SignedCandidate -and $name -ceq 'PinHiveConnect.exe' -and
              $hex.Substring(0,16) -in @('114522D8E74855A7','42C8A0E6FB43D62B','C65C4B2B764F2364')) { throw 'Private launcher' }
          if ((!$SignedCandidate -or $name.StartsWith('notices/') -or $name -ceq 'runtime/node.exe') -and
              $hex -cne $expected[$name]) { throw "Payload mismatch: $name" }
          if ($name -ceq 'PinHiveConnect.exe' -and $SignedCandidate -and $hex -in @($developmentLauncher,'1B65FEFCCE80A908CFBC67611B51B4BDAB428175BF729F94637924DCF857A5DD','29E7283778E10B6C03D8AF3CB104FB732EC5CF45C48B7EFAB9E4ECE5C1DDA255','8EAE6AFF678035DB625762C517B8A97DD6A0244DA779B49F0420ABD37787C168')) {
            throw 'Development executable is ineligible for release'
          }
          $inventory.Add($name, $hex.ToLowerInvariant())
          $extra = $file.SelectSingleNode("*[local-name()='FileHash']")
          if ($extra -and $extra.Hash -cne [Convert]::ToBase64String($digest)) { throw 'File hash mismatch' }
        } finally { $whole.Dispose(); $stream.Dispose() }
      }
    } finally { $sha.Dispose() }
    [Array]::Sort($names, [StringComparer]::Ordinal)
    $rows = foreach ($name in $names) { $inventory[$name] + '  ' + $name + "`n" }
    $digestText = [Text.Encoding]::UTF8.GetBytes($rows -join '')
    $payload = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($digestText)).ToLowerInvariant()
    if ($SignedCandidate -and $payload -cne $PayloadSha256.ToLowerInvariant()) { throw 'Unreviewed signed payload' }
    return [ordered]@{files=$names.Count; blocks=$count; payloadBytes=$bytes; payloadSha256=$payload}
  } finally { $archive.Dispose() }
}

# Only this reviewed, timestamp-normalized unsigned rehearsal is accepted.
# Includes ZIP metadata and content types outside the block map.
$containerHash = '6DB7229201EA97380F35CC41FFFBA913FCBC8ADEADA1B25713AA113EED280BD1'
if ($ResourceCandidate) { $containerHash = '05E310BFBFE59078E700B00CB539C355F2FD582C64CC60C9B3094F758016412B' }
if ($LicensedCandidate) { $containerHash = 'DE948D23D2A8B50A730F58DDF30C493C73ECAED22F7AFD195ED8F9104C44D564' }
if (($OperationalCandidate -or $SigningInput) -and $VerifyOnly) { $containerHash = $CandidateContainerSha256.ToUpperInvariant() }
if ($VerifyOnly) {
  $VerifyOnly = (Resolve-Path -LiteralPath $VerifyOnly).Path
  Assert-PlainPath $VerifyOnly
  $locked = [IO.File]::OpenRead($VerifyOnly)
  try {
    Assert-Hash $VerifyOnly $containerHash
    $result = Test-LabArchive $VerifyOnly
    try { Test-LabArchive $VerifyOnly -TamperProbe; throw 'Tamper probe accepted' }
    catch { if ($_.Exception.Message -ne 'Block mismatch') { throw } }
    Assert-Hash $VerifyOnly $containerHash
    $result
  } finally { $locked.Dispose() }
  return
}

if ($InspectSigned) {
  $startedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $duration = [Diagnostics.Stopwatch]::StartNew()
  if ($RecordExpiresMs -le $startedAt -or $RecordExpiresMs -gt $startedAt + 15552000000L) { throw 'Invalid release deadline' }
  if ($PackageBytes -lt 1 -or $PackageBytes -gt 128MB) { throw 'Invalid release length' }
  # Signed distribution includes project and component notices beyond the
  # immutable ten-file private lab. Never infer the license from the MSIX.
  if ($ProjectLicenseSha256 -cnotmatch '\A[0-9a-fA-F]{64}\z') { throw 'Missing project license digest' }
  if ($ProjectLicenseSha256.ToUpperInvariant() -cne $licensePin) { throw 'Unreviewed project license' }
  # The retained unsigned candidates predate the nested base-x notice.
  $expected['notices/Vendor-LICENSES.txt'] = '6D24EEB4FEEC1D676BC65BB8EC1ACB7368EE5B8DD9DB516F592B36DF90B72A1D'
  $expected['notices/PinHive-LICENSE.txt'] = $licensePin
  $expected['notices/ATTRIBUTION.txt'] = $attributionPin
  # Never classify a future signed payload as a legacy workerless application.
  # Preserve historical inspection only. The current private lab is ineligible.
  if ([version]$Version -gt [version]'0.9.38.49') {
    $expected['operations.cjs'] = ''
    $expected['notices/Vendor-LICENSES.txt'] = 'C9348E2B10F2119BBE89876CC08CB0CAB0488A229BBA36A2E761A14D6ED6399D'
  } elseif ([version]$Version -ge [version]'0.9.37.49') {
    throw 'No signed profile for this private version'
  } elseif ([version]$Version -ge [version]'0.9.37.41') {
    $expected['operations.cjs'] = ''
  }
  function Assert-ReleaseWindow {
    $time = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ($time -lt $startedAt -or $time -ge $RecordExpiresMs -or
        $duration.ElapsedMilliseconds -ge ($RecordExpiresMs - $startedAt)) { throw 'Release window closed' }
  }
}
foreach ($name in $tools.Keys) {
  $path = Join-Path $sdk $name
  Assert-Hash $path $tools[$name]
  $sig = Get-AuthenticodeSignature -LiteralPath $path
  if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '(^|, )O=Microsoft Corporation(,|$)') { throw 'SDK publisher' }
}
$make = Join-Path $sdk 'makeappx.exe'
$sign = Join-Path $sdk 'signtool.exe'
if ($InspectSigned) {
  # Read-only second gate after authenticated release metadata. Never execute
  # the candidate, extract archive paths, import a certificate or install.
  foreach ($value in $PackageSha256,$SignerSha256,$ManifestSha256,$PayloadSha256) {
    if ($value -cnotmatch '\A[0-9a-fA-F]{64}\z') { throw 'Missing independent digest' }
  }
  if ($Identity -cnotmatch '\A[A-Za-z0-9.-]{3,50}\z' -or $Identity -match 'lab' -or
      $Publisher -cnotmatch '\ACN=[^\r\n]+\z' -or $Publisher -match 'placeholder' -or
      $Version -cnotmatch '\A(0|[1-9][0-9]{0,4})(\.(0|[1-9][0-9]{0,4})){3}\z' -or $Version -eq '0.0.0.0' -or
      @($Version.Split('.') | Where-Object { [int]$_ -gt 65535 }).Count) { throw 'Invalid release identity' }
  $candidate = (Resolve-Path -LiteralPath $InspectSigned).Path
  Assert-PlainPath $candidate
  if ([IO.Path]::GetFileName($candidate) -cne "PinHive-Connect-$Version-win-x64.msix" -or
      (Get-Item -LiteralPath $candidate).Length -gt 128MB) { throw 'Invalid package' }
  $locked = [IO.File]::Open($candidate,'Open','Read','Read')
  try {
    if ($locked.Length -ne $PackageBytes) { throw 'Unexpected signed package length' }
    Assert-Hash $candidate $PackageSha256.ToUpperInvariant()
    Assert-ReleaseWindow
    $result = & $sign verify /pa /all /v /tw $candidate 2>&1
    if ($LASTEXITCODE -ne 0) { throw 'Package signature or timestamp rejected' }
    $signature = Get-AuthenticodeSignature -LiteralPath $candidate
    if ($signature.Status -ne 'Valid' -or !$signature.TimeStamperCertificate -or
        $signature.SignerCertificate.Subject -cne $Publisher -or
        $signature.SignerCertificate.GetCertHashString('SHA256') -cne $SignerSha256.ToUpperInvariant()) {
      throw 'Unapproved publisher or timestamp'
    }
    $archive = [IO.Compression.ZipFile]::OpenRead($candidate)
    try {
      $entries = @($archive.Entries | Where-Object { $_.FullName -ieq 'AppxManifest.xml' })
      if ($entries.Count -ne 1 -or $entries[0].FullName -cne 'AppxManifest.xml' -or
          $entries[0].Length -gt 65536 -or !$entries[0].Length) { throw 'Invalid manifest' }
      $stream = $entries[0].Open()
      try {
        $bytes = [byte[]]::new($entries[0].Length)
        $stream.ReadExactly($bytes)
        if ($stream.ReadByte() -ne -1 -or [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)) -cne
            $ManifestSha256.ToUpperInvariant()) { throw 'Unreviewed manifest' }
      } finally { $stream.Dispose() }
      $reader = [Xml.XmlReader]::Create([IO.MemoryStream]::new($bytes), [Xml.XmlReaderSettings]@{
        DtdProcessing='Prohibit'; CloseInput=$true; MaxCharactersInDocument=65536 })
      try { $xml = [xml]::new(); $xml.XmlResolver=$null; $xml.Load($reader) } finally { $reader.Dispose() }
      $id = $xml.Package.Identity
      if ($id.GetAttribute('Name') -cne $Identity -or $id.GetAttribute('Publisher') -cne $Publisher -or
          $id.GetAttribute('Version') -cne $Version -or $id.GetAttribute('ProcessorArchitecture') -cne 'x64') {
        throw 'Unexpected package identity'
      }
      Assert-ReleaseWindow
      $review = Test-LabArchive $candidate -SignedCandidate
      Assert-ReleaseWindow
      [ordered]@{ stage='signature-manifest-payload-only'; version=$Version; bytes=$locked.Length
        payloadSha256=$review.payloadSha256; projectLicenseSha256=$ProjectLicenseSha256.ToLowerInvariant()
        identity=$Identity; publisher=$Publisher; architecture='x64'
        signerSha256=$SignerSha256.ToLowerInvariant(); manifestSha256=$ManifestSha256.ToLowerInvariant()
        sha256=$PackageSha256.ToLowerInvariant(); expires=$RecordExpiresMs; installAuthorized=$false }
    } finally { $archive.Dispose() }
  } finally { $locked.Dispose() }
  return
}
if (!$RuntimeDistribution) { throw 'Runtime distribution required for package creation' }
if ($SigningInput -or $development) {
  Assert-PlainPath $app
  $wanted = @($expected.Keys | Where-Object { $_ -cne 'AppxManifest.xml' -and !$_.StartsWith('Assets/') })
  if ($wanted.Count -ne 9) { throw 'Expected the full application' }
  foreach ($dir in '','runtime','notices') {
    $parent = if ($dir) { Join-Path $app $dir } else { $app }
    Assert-PlainPath $parent
    foreach ($item in Get-ChildItem -Force -LiteralPath $parent) {
      Assert-PlainPath $item.FullName
      $relative = if ($dir) { "$dir/$($item.Name)" } else { $item.Name }
      if ($item.PSIsContainer) {
        if ($relative -cnotin @('runtime','notices')) { throw 'Unexpected application directory' }
      } elseif ($relative -cnotin $wanted -or $item.LinkType) { throw 'Unexpected application file or link' }
    }
  }
}
if ($env:NODE_OPTIONS -or $env:NODE_PATH -or $env:NODE_V8_COVERAGE -or $env:NODE_COMPILE_CACHE -or
    $env:OPENSSL_CONF -or $env:OPENSSL_MODULES -or $env:NODE_EXTRA_CA_CERTS) { throw 'Clean build environment required' }
$normalizer = Join-Path $PSScriptRoot 'normalize.mjs'
Assert-Hash $normalizer '7C31A6F5CF0855208B3639DCB43BEF7CC2A23EA20D7BF2DE5A1E3325A91DF177'
$proof = Join-Path $PSScriptRoot 'verify-runtime.ps1'
Assert-Hash $proof '088DC1695DE53AC593EC5A37204E7BCF543588FD576879D2D6E97D2B2BCBBFE9'
if ((& $proof -Distribution $RuntimeDistribution -RuntimeDirectory $app) -cne 'verified-node-26.15.0-zip-members') {
  throw 'Runtime distribution check failed'
}
$node = Join-Path $app 'runtime/node.exe'
$inputs = [ordered]@{}
foreach ($name in $expected.Keys) {
  if ($name -ceq 'AppxManifest.xml') { continue }
  $base = if ($name.StartsWith('Assets/')) { $art } else { $app }
  $path = Join-Path $base $name
  Assert-Hash $path $expected[$name]
  $inputs[$name] = $path
}
if ($SigningInput) {
  $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($inputs['PinHiveConnect.exe'])
  if ($info.FileVersion -cne $Version -or $info.Comments -cne 'PinHive Connect') { throw 'Release launcher required' }
} elseif ($development) {
  $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($inputs['PinHiveConnect.exe'])
  if ($info.FileVersion -cne $labVersion -or $info.Comments -cne 'Private development candidate') {
    throw 'Development launcher required'
  }
} elseif ($OperationalCandidate) {
  $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($inputs['PinHiveConnect.exe'])
  if ($info.FileVersion -cne $labVersion -or $info.Comments -cne 'Private operational acceptance only') {
    throw 'Private operational launcher required'
  }
}
& $sign verify /pa /q $node
if ($LASTEXITCODE) { throw 'Bundled runtime signature failed' }
$build = Join-Path $connect '.build'
Assert-PlainPath $build
$work = (New-Item -ItemType Directory -Path (Join-Path $build ('msix-' + [guid]::NewGuid().ToString('N')))).FullName
$inputs['AppxManifest.xml'] = Join-Path $work 'AppxManifest.xml'
[IO.File]::WriteAllBytes($inputs['AppxManifest.xml'],$manifestBytes)
$mapping = Join-Path $work 'payload.map'
$lines = @('[Files]') + @($inputs.Keys | ForEach-Object { '"{0}" "{1}"' -f $inputs[$_],$_.Replace('/','\') })
[IO.File]::WriteAllLines($mapping, $lines, [Text.UTF8Encoding]::new($true))
$raw = @()
$passes = if ($Repeat) { 2 } else { 1 }
for ($pass=1; $pass -le $passes; $pass++) {
  $output = Join-Path $work "pass-$pass.msix"
  $log = & $make pack /f $mapping /p $output /h SHA256 /no 2>&1
  if ($LASTEXITCODE) { $log | Select-Object -Last 4; throw 'MakeAppx failed' }
  $raw += $output
}
$package = Join-Path $work "PinHive-Connect-$labVersion-private-unsigned-x64.msix"
if ($SigningInput) { $package = Join-Path $work "PinHive-Connect-$Version-for-signing-x64.msix" }
$layout = if ($OperationalCandidate -or $SigningInput) { 'operations' } elseif ($LicensedCandidate) { 'licensed' } else { 'original' }
$runtimeLock = [IO.File]::OpenRead($node)
try {
  Assert-Hash $node $expected['runtime/node.exe']
  $normalizerLock = [IO.File]::OpenRead($normalizer)
  try {
    Assert-Hash $normalizer '7C31A6F5CF0855208B3639DCB43BEF7CC2A23EA20D7BF2DE5A1E3325A91DF177'
    $hash = & $node $normalizer $layout $package @raw
  } finally { $normalizerLock.Dispose() }
} finally { $runtimeLock.Dispose() }
if ($LASTEXITCODE -or $hash -cnotmatch '^[A-F0-9]{64}$') { throw 'Normalization failed' }
# Only a first private double pack may produce a new review digest.
# VerifyOnly still requires a separately supplied, previously reviewed pin.
if (($OperationalCandidate -and $PrepareReview) -or $SigningInput) { $containerHash = $hash }
Assert-PlainPath $package
$packageLock = [IO.File]::OpenRead($package)
try {
  Assert-Hash $package $containerHash
  if ($hash -cne $containerHash) { throw 'Unreviewed normalized digest' }
  $verified = Test-LabArchive $package
  try { Test-LabArchive $package -TamperProbe; throw 'Tamper probe accepted' }
  catch { if ($_.Exception.Message -ne 'Block mismatch') { throw } }
  $probe = & $sign verify /pa $package 2>&1
  if ($LASTEXITCODE -eq 0 -or ($probe -join ' ') -notmatch 'No signature found') { throw 'Unexpected signing state' }
  Assert-Hash $package $containerHash
  $verifiedLength = $packageLock.Length
} finally { $packageLock.Dispose() }
$receipt = [ordered]@{purpose='private read-only rehearsal'; publicRelease=$false; signed=$false; build=$buildId
  file=[IO.Path]::GetFileName($package); bytes=$verifiedLength; sha256=$hash
  packs=$passes; verified=$verified; payload=$expected; tools=$tools}
if ($OperationalCandidate) {
  $receipt.purpose = 'private operational candidate awaiting independent review'
  $receipt['installAuthorized'] = $false
}
if ($SigningInput) {
  $receipt.purpose = 'unsigned input for independent review before signing'
  $receipt['signingAuthorized'] = $false
  $receipt['installAuthorized'] = $false
}
[IO.File]::WriteAllText((Join-Path $work 'receipt.json'), ($receipt | ConvertTo-Json -Depth 5).Replace("`r`n","`n")+"`n")
# Only intermediate files created by this invocation. The private candidate and receipt remain.
foreach ($file in @($raw) + @($mapping,$inputs['AppxManifest.xml'])) {
  if ([IO.Path]::GetDirectoryName($file) -cne $work) { throw 'Unexpected scratch path' }
  Remove-Item -LiteralPath $file
}
$package
$hash
$verified
# END: Private, unsigned, read-only Stage 40 rehearsal
