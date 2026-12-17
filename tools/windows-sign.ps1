#Requires -Version 7.4
# START: Owner-only signing for a separately qualified pair of MSIX files.
[CmdletBinding(DefaultParameterSetName='Check')]
param(
  [Parameter(ParameterSetName='Check')][switch]$Check,
  [Parameter(ParameterSetName='Sign',Mandatory)][switch]$Sign
)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$build=Join-Path $root 'connect/.build'
$release=Join-Path $root 'release'
$tool=Join-Path $build 'sdk/bin/10.0.26100.0/x64/signtool.exe'
function Assert-MicrosoftBinary([string]$file,[string]$expected) {
  if ($expected -cnotmatch '\A[A-Fa-f0-9]{64}\z' -or (Get-FileHash -LiteralPath $file).Hash -ne $expected) {
    throw 'Windows signing component hash mismatch.'
  }
  $trust=Get-AuthenticodeSignature -LiteralPath $file
  if ($trust.Status -ne 'Valid' -or $trust.SignerCertificate.Subject -notmatch '(^|, )O=Microsoft Corporation(,|$)') {
    throw 'Windows signing component publisher mismatch.'
  }
}
Assert-MicrosoftBinary $tool '0D0189AF3356554A462C2A60D0D59F6006B68D743F5C0CC93C530B083706F075'
$identity=& (Join-Path $PSScriptRoot 'sign-connect.ps1') -Identity
$runtime=Test-Path -Path "$env:ProgramFiles/dotnet/shared/Microsoft.NETCore.App/8.0.*/coreclr.dll"
$library=$env:PINHIVE_SIGNING_DLIB
if (!$Sign) {
  return [ordered]@{
    verifiedSignTool=$true; releaseKey=$identity.fingerprint; dotNet8=$runtime
    clientConfigured=[bool]($library -and $env:PINHIVE_SIGNING_DLIB_SHA256)
    enrollmentVerified=$false; signingAuthorized=$false
  }
}
# The input command revalidates the qualified application pair, runtime and
# independent policy pins. It refuses known development launchers.
$inputs=& (Join-Path $PSScriptRoot 'sign-connect.ps1') -Inputs
if (!$runtime -or !$library -or ![IO.Path]::IsPathFullyQualified($library) -or
    [IO.Path]::GetFileName($library) -cne 'Azure.CodeSigning.Dlib.dll') {throw 'Trusted x64 Artifact Signing client required.'}
Assert-MicrosoftBinary $library $env:PINHIVE_SIGNING_DLIB_SHA256
$plan=Get-Content -LiteralPath (Join-Path $release 'connect-policy.json') -Raw | ConvertFrom-Json -AsHashtable
if ($plan.unsignedSha256 -cnotmatch '\A[a-f0-9]{64}\z' -or $plan.account -cnotmatch '\A[A-Za-z0-9-]{1,63}\z' -or
    $plan.profile -cnotmatch '\A[A-Za-z0-9-]{1,63}\z' -or $plan.region -cnotmatch '\A[a-z]{2,8}\z' -or
    $plan.passA -ceq $plan.passB) {throw 'Review signing policy.'}
$paths=foreach ($folder in $plan.passA,$plan.passB) {
  if ($folder -cnotmatch '\Amsix-[0-9a-f]{32}\z') {throw 'Two compared signing input folders required.'}
  $file=Join-Path $build "$folder/PinHive-Connect-$($inputs.Version)-for-signing-x64.msix"
  $checked=& (Join-Path $root 'connect/packaging/private-msix.ps1') @inputs -SigningInput -VerifyOnly $file -CandidateContainerSha256 $plan.unsignedSha256
  if ($checked.payloadSha256 -cne $inputs.PayloadSha256 -or $checked.files -ne 13) {throw 'Signing input mismatch.'}
  $file
}
if ($paths.Count -ne 2) {throw 'Signing pair unavailable.'}
$destination=Join-Path $release "PinHive-Connect-$($inputs.Version)-win-x64.msix"
if (Test-Path -LiteralPath $destination) {throw 'Existing signed output or previous attempt. Inspect before retrying.'}
$metadata=[ordered]@{ Endpoint="https://$($plan.region).codesigning.azure.net";CodeSigningAccountName=$plan.account;CertificateProfileName=$plan.profile }
$json=$metadata | ConvertTo-Json -Compress
Write-Host $json
Write-Host $inputs.Identity $inputs.Publisher $inputs.Version $plan.unsignedSha256
if ((Read-Host 'Type SIGN WINDOWS to use this Azure profile on the verified MSIX') -cne 'SIGN WINDOWS') {throw 'Cancelled.'}
$info=Join-Path $release "azure-$($plan.unsignedSha256).json"
if (!(Test-Path -LiteralPath $info)) {
  $stream=[IO.File]::Open($info,'CreateNew','Write','None')
  try {$stream.Write([Text.Encoding]::UTF8.GetBytes($json))} finally {$stream.Dispose()}
}
$guard=[IO.File]::OpenRead($info)
try {
  if ([IO.File]::ReadAllText($info) -cne $json) {throw 'Azure profile mismatch.'}
  [IO.File]::Copy($paths[0],$destination,$false)
  if ((Get-FileHash -LiteralPath $destination).Hash -ne $plan.unsignedSha256) {throw 'Changed unsigned bytes.'}
  & $tool sign /fd SHA256 /tr 'http://timestamp.acs.microsoft.com' /td SHA256 /dlib $library /dmdf $info $destination
  if ($LASTEXITCODE -ne 0) {throw 'Signing failed. Do not use the output.'}
  & $tool verify /pa /all /tw $destination
  if ($LASTEXITCODE -ne 0) {throw 'Windows verification failed.'}
  $sig=Get-AuthenticodeSignature -LiteralPath $destination
  if ($sig.Status -ne 'Valid' -or !$sig.TimeStamperCertificate -or $sig.SignerCertificate.Subject -cne $inputs.Publisher) {
    throw 'Check the exact approved publisher and timestamp.'
  }
  [ordered]@{ packageSha256=(Get-FileHash -LiteralPath $destination).Hash.ToLowerInvariant()
    signerSha256=$sig.SignerCertificate.GetCertHashString('SHA256').ToLowerInvariant()
    publisher=$sig.SignerCertificate.Subject; installAuthorized=$false; publicationApproved=$false }
} finally {$guard.Dispose()}
# END: Owner-only signing
