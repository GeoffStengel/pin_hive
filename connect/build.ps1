#Requires -Version 7.2
param(
  [Parameter(Mandatory)][string]$RuntimeDirectory,
  [Parameter(Mandatory)][string]$RuntimeDistribution,
  [switch]$VerifyReproducibility,
  [switch]$OperationalAcceptance,
  [switch]$OperationalCandidate,
  [switch]$DevelopmentCandidate,
  [ValidateSet('A','B')][string]$ComparedBuild,
  [switch]$IncludeWebsiteTrial = $true
)

$ErrorActionPreference = 'Stop'
# Separate from the historical .49 approval. Never take this pin from an
# argument, the release record, the environment or the policy being checked.
$candidateCommitment = ''
# A development build pins the actual source and embedded website, without
# asserting public qualification, approved providers or release authority.
if ($DevelopmentCandidate -and ($OperationalCandidate -or $OperationalAcceptance -or
    !$VerifyReproducibility -or !$IncludeWebsiteTrial -or $ComparedBuild -cnotin @('A','B'))) {
  throw 'Use a separate reproducible development pass A or B.'
}
if ($OperationalCandidate -and $ComparedBuild -cnotin @('A','B')) {
  throw 'Choose an independent application output, A or B.'
}
if (!$OperationalCandidate -and !$DevelopmentCandidate -and $PSBoundParameters.ContainsKey('ComparedBuild')) {
  throw 'Compared outputs are reserved for operational builds.'
}
if ($OperationalCandidate -and ($OperationalAcceptance -or !$IncludeWebsiteTrial -or
    !$VerifyReproducibility -or $candidateCommitment -cnotmatch '\A[A-F0-9]{64}\z')) {
  throw 'No reviewed operational candidate. Require witnessed Desktop evidence and a separate source approval.'
}
if ($env:NODE_OPTIONS -or $env:NODE_PATH -or $env:NODE_V8_COVERAGE -or $env:NODE_COMPILE_CACHE -or
    $env:OPENSSL_CONF -or $env:OPENSSL_MODULES -or $env:NODE_EXTRA_CA_CERTS -or
    $env:NODE_REDIRECT_WARNINGS -or $env:NODE_DEBUG -or $env:NODE_DEBUG_NATIVE -or $env:SSLKEYLOGFILE -or
    $env:DOTNET_STARTUP_HOOKS -or $env:DOTNET_ADDITIONAL_DEPS -or $env:DOTNET_SHARED_STORE -or
    $env:CORECLR_ENABLE_PROFILING -or $env:COR_ENABLE_PROFILING -or $env:DOTNET_ENABLE_PROFILING -or
    $env:ESBUILD_BINARY_PATH) { throw 'Clean build environment required' }
if ($OperationalAcceptance -and (!$IncludeWebsiteTrial -or !$VerifyReproducibility)) {
  throw 'Private acceptance requires both local website and reproducibility checks.'
}
if (!$IsWindows -or [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -ne 'X64') {
  throw 'The local WinForms build requires Windows x64 PowerShell 7.'
}

# START: Explicit build inputs and retained runtime integrity
$project = Split-Path -Parent $PSScriptRoot
$runtimeHash = '0F5ADBD4CE3862A1E2105A32F0EEEF8343CE57292547CA2E41B2F82FFB86DC73'
$runtimeFiles = [ordered]@{
  'runtime/node.exe' = $runtimeHash
  'notices/Node-LICENSE.txt' = 'CBC91DBA25C546898544155E1C0FCE897F00E3F1DF0AFC795B8DA891D38F92D9'
}
$toolHashes = [ordered]@{
  'Microsoft.CodeAnalysis.dll' = 'EB9D986835B6F50561E89C128F68FBD35CDAC83FEA3F2988DA12B38DB31D09B6'
  'Microsoft.CodeAnalysis.CSharp.dll' = '8849F5576BDD587CB142C85E88123A24E4FACFC83290CC7E49C28F941288D8D6'
}
$referenceHashes = [ordered]@{
  'System.Security.dll' = '30EBAD92E126C03FD71E2A430EE509435A10B5610C4911C93F616818FDA51AD8'
  'mscorlib.dll' = '83462FC783328BA88EEC03E45C9298F66D3EAE419F6C6C520304AF3F168351DD'
  'System.dll' = '5E61F29BFBD4737EB43AD0C2D89B578B378AA8104A23DCD6698F2CB3EE8D7D7A'
  'System.Core.dll' = 'D1BAFEE1A4DD7E7BD9ADF6859E7B1B654D1B4E0D031A38795E33BA040508C09D'
  'System.Windows.Forms.dll' = 'CE60E5FECF60F3F394988CA439084296CA099711D90A1E179FDAF4FB2D74EE50'
  'System.Drawing.dll' = '182431D774D5B55F4C4EEDA285FD61DB39F49349E3673235BD9B3D5FBE865434'
}
$nativeSources = @('ActivityHistory.cs','Bundles.cs','ConnectedOwner.cs','Desktop.cs','Instance.cs','Launcher.cs','LocalWindow.cs','ReadAccess.cs','Resources.cs','Setup.cs')
$observerSources = @(
  'connect/observer/worker.mjs','connect/observer/read.mjs','connect/observer/status.mjs',
  'connect/kubo-compatibility.mjs','connect/kubo-compatibility.json',
  'js/cid.js','js/json-input.js','js/vendor/ethereum-and-cid.js'
)
$websiteSources = @(
  'connect/website/worker.mjs','connect/website/controller.mjs','connect/website/bridge.mjs','connect/website/site.mjs',
  'connect/website/session-policy.json',
  'connect/kubo-compatibility.mjs','connect/kubo-compatibility.json',
  'connect/website/index.html','connect/website/status.js.txt','connect/help/compact.css',
  'images/pin_hive_logo_128.png','js/json-input.js','js/cid.js','js/vendor/ethereum-and-cid.js'
)
if ($IncludeWebsiteTrial) { $nativeSources += 'WebsiteConnection.cs' }
if ($IncludeWebsiteTrial) { $nativeSources += @('OperationalHost.cs','OperationalAccess.cs','PrivateStorage.cs','StorageBinding.cs') }

function Assert-PlainPath([string]$path, [bool]$directory = $false) {
  $item = Get-Item -LiteralPath $path -Force
  if ($item.PSIsContainer -ne $directory) { throw 'Unexpected build input type.' }
  for ($entry = $item; $null -ne $entry;) {
    if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Redirected build path.' }
    $entry = if ($entry.PSIsContainer) { $entry.Parent } else { $entry.Directory }
  }
}

function Assert-Digest([string]$path, [string]$expected) {
  Assert-PlainPath $path
  if ((Get-FileHash -LiteralPath $path).Hash -cne $expected) {
    throw ('Build input digest mismatch for ' + [IO.Path]::GetFileName($path))
  }
}

function File-Hash([string]$path) { (Get-FileHash -LiteralPath $path).Hash }
function Bytes-Hash([byte[]]$bytes) { [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)) }

# These checks identify the approved host. Start a clean process from a
# separately verified path, since startup hooks would run before this script.
$hostHashes = [ordered]@{
  'pwsh.exe' = 'F2833E07A5A7D59153FFC63DB83BD6B62F6C63FFD8B5B5099A2FEADF6B605336'
  'System.Management.Automation.dll' = '59DFF4693DDA77F09166BF2BF1DD982F8C6C826FA1E7379990CE985E9E8D2E4D'
  'coreclr.dll' = '606465533979071E8A38855CA5A7CB581DD02C810B77879857920250B063AC7B'
  'hostfxr.dll' = 'BE21F1CB81F19454F7E5F5D599E69BC240E8087E3C527A453B2CAF2AF96814D2'
  'hostpolicy.dll' = '8ED8431EEC0D2F299AF81AD2A61F46AC8A2F6FD2EA6506AD8117CB2CFF250797'
}
if ([Environment]::ProcessPath -ne (Join-Path $PSHOME 'pwsh.exe') -or
    [Management.Automation.PSObject].Assembly.Location -ne (Join-Path $PSHOME 'System.Management.Automation.dll')) {
  throw 'Unexpected PowerShell host.'
}
foreach ($name in $hostHashes.Keys) { Assert-Digest (Join-Path $PSHOME $name) $hostHashes[$name] }

$RuntimeDirectory = (Resolve-Path -LiteralPath $RuntimeDirectory).Path
foreach ($file in $runtimeFiles.Keys) { Assert-Digest (Join-Path $RuntimeDirectory $file) $runtimeFiles[$file] }
$proof = Join-Path $PSScriptRoot 'packaging/verify-runtime.ps1'
Assert-Digest $proof '088DC1695DE53AC593EC5A37204E7BCF543588FD576879D2D6E97D2B2BCBBFE9'
if ((& $proof -Distribution $RuntimeDistribution -RuntimeDirectory $RuntimeDirectory) -cne 'verified-node-26.15.0-zip-members') {
  throw 'Runtime distribution check failed'
}
# Offline consistency only. Reading the embedded certificate does not verify
# its signature, revocation, timestamp or the upstream signed release list.
$runtimePath = Join-Path $RuntimeDirectory 'runtime/node.exe'
$leaf = [Security.Cryptography.X509Certificates.X509Certificate]::CreateFromSignedFile($runtimePath)
try {
  if ($leaf.GetCertHashString('SHA256') -cne '4113CC520353B408827D9A28063CFE8D53BBCE47A35C88E24C752F99A0B2E578' -or
      [Diagnostics.FileVersionInfo]::GetVersionInfo($runtimePath).ProductVersion -cne '26.15.0') {
    throw 'Unexpected Node signer or product version.'
  }
} finally { $leaf.Dispose() }
$noticeFiles = [ordered]@{
  'notices/Vendor-LICENSES.txt' = (Join-Path $project 'js/vendor/LICENSES.txt')
  'notices/PinHive-LICENSE.txt' = (Join-Path $project 'LICENSE')
  'notices/ATTRIBUTION.txt' = (Join-Path $PSScriptRoot 'packaging/ATTRIBUTION.txt')
}
$noticeHashes = [ordered]@{
  'notices/Vendor-LICENSES.txt' = 'C9348E2B10F2119BBE89876CC08CB0CAB0488A229BBA36A2E761A14D6ED6399D'
  'notices/PinHive-LICENSE.txt' = '2BDA8CD6128F8C491A11BA8192E5820814036D5C491806362976E2421C957AC2'
  'notices/ATTRIBUTION.txt' = '546A8726C4D254A62367ED806DE76A3152082642C6B44DA5FCF7282A547E841A'
}
foreach ($file in $noticeFiles.Keys) { Assert-Digest $noticeFiles[$file] $noticeHashes[$file] }
$tools = Join-Path $project 'node_modules/@esbuild/win32-x64/esbuild.exe'
Assert-Digest $tools 'C7BEE37877D0AA6A046E52783FA0A2CF1A9CE5579D68BB3083BDA99D4BFF18EF'
foreach ($dll in $toolHashes.Keys) {
  Assert-Digest (Join-Path $PSHOME $dll) $toolHashes[$dll]
}
foreach ($dll in $toolHashes.Keys) {
  $file = Join-Path $PSHOME $dll
  Add-Type -LiteralPath $file
  $assemblyName = [IO.Path]::GetFileNameWithoutExtension($dll)
  $loaded = @([AppDomain]::CurrentDomain.GetAssemblies() | Where-Object { $_.GetName().Name -eq $assemblyName })
  if ($loaded.Count -ne 1 -or $loaded[0].Location -ne $file) { throw 'Unexpected compiler binding.' }
}
$framework = Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319'
[Microsoft.CodeAnalysis.MetadataReference[]]$references = foreach ($dll in $referenceHashes.Keys) {
  $file = Join-Path $framework $dll
  Assert-Digest $file $referenceHashes[$dll]
  [Microsoft.CodeAnalysis.MetadataReference]::CreateFromFile($file)
}
$logoPath = Join-Path $project 'images/pin_hive_logo_128.png'
Assert-Digest $logoPath '12A0966585F33A501B368B0583C08E38C7DBA4A83A5DAAC9769AB0114AA9E532'
$logo = [IO.File]::ReadAllBytes($logoPath)
foreach ($file in $nativeSources) { Assert-PlainPath (Join-Path $PSScriptRoot "native/$file") }
foreach ($file in $observerSources) { Assert-PlainPath (Join-Path $project $file) }
if ($IncludeWebsiteTrial) {
  foreach ($file in $websiteSources) { Assert-PlainPath (Join-Path $project $file) }
  # Re-review any change to provider destinations, activation or volume authority.
  if (!$OperationalCandidate) {
    Assert-Digest (Join-Path $PSScriptRoot 'native/OperationalAccess.cs') 'D96791857409EE5086765B05485DB8A3FCAA6F36E715DE942ADDC498AB1FB8BD'
    Assert-Digest (Join-Path $PSScriptRoot 'native/OperationalHost.cs') '1ACBE0647708E66A15AC3070857CCD8F5C0983E8ACD8CD039AD32497670BD375'
    Assert-Digest (Join-Path $PSScriptRoot 'observer/windows-host.mjs') 'E46F34F48D237628DDB615AD4D6250FE4BB7053D0FA217F0EBB7E7CACA9DA47E'
    Assert-Digest (Join-Path $PSScriptRoot 'observer/operations.mjs') 'F74CEFE517F0876933D2994AE1D7E7EB28B11030558E8DF31E3B215B8121F734'
  }
  Assert-Digest (Join-Path $PSScriptRoot 'native/StorageBinding.cs') '041EAAF5A07A3675CB418AD6945DF52FA54F697219FE80C127AD58E4B3A6BC2F'
  Assert-Digest (Join-Path $PSScriptRoot 'native/WebsiteConnection.cs') '4374278AD5314E886CA769F33E0DB4788E46F086ADCDCE9639F9561AB59644DB'
  Assert-Digest (Join-Path $PSScriptRoot 'native/PrivateStorage.cs') 'FE409913ECA541FBAC9165C66AF6F033D2C447428F51257FCDAAE825D3B83658'
  Assert-Digest (Join-Path $PSScriptRoot 'observer/review.mjs') 'A4562284FFB60DD04CA6264B2EF0CD62640A56FE9EE052BE65917DA1EA3508AB'
  $definition = Join-Path $PSScriptRoot 'packaging/operational.json'
  if (!$OperationalCandidate) { Assert-Digest $definition 'FD0FA6049FBBFD9F53D8220AEC6B37ABBB7265E0035B11E73BC4C3C51138B210' }
  Assert-PlainPath $definition
  $definitionBytes = [IO.File]::ReadAllBytes($definition)
  $operational = [Text.Encoding]::UTF8.GetString($definitionBytes) | ConvertFrom-Json
  $matrix = Join-Path $PSScriptRoot 'kubo-compatibility.json'
  if ($OperationalCandidate -or $DevelopmentCandidate) {
    Assert-PlainPath $matrix
    # Authenticate the policy before interpreting any of its source paths.
    $matrixBytes = [IO.File]::ReadAllBytes($matrix)
  }
  if ($OperationalCandidate) {
    $commit = 'PinHive.Operational.v1' + "`n" + (Bytes-Hash $definitionBytes) + "`n" + (Bytes-Hash $matrixBytes)
    if ((Bytes-Hash ([Text.Encoding]::UTF8.GetBytes($commit))) -cne $candidateCommitment) {
      throw 'Unreviewed operational policy or Desktop matrix.'
    }
    if ($operational.sourceHash -isnot [string] -or $operational.assetDigest -isnot [string] -or
        $operational.sourceHash -cnotmatch '\A[0-9A-F]{64}\z' -or
        $operational.assetDigest -cnotmatch '\A[0-9a-f]{64}\z' -or
        $operational.providersQualified -isnot [bool] -or $operational.production -isnot [bool] -or
        $operational.production -or $operational.entry -cne 'connect/observer/windows-worker.mjs' -or
        $operational.output -cne 'operations.cjs') { throw 'Invalid operational candidate policy' }
  }
  # Bind script imports and both compiler graphs before executing either bundler or packer.
  $inputs = [Collections.Generic.SortedSet[string]]::new([StringComparer]::Ordinal)
  foreach ($file in $nativeSources) { [void]$inputs.Add("connect/native/$file") }
  foreach ($file in ($observerSources + $websiteSources + $operational.sources + @(
    'connect/website/development.mjs','connect/website/package-local.mjs','tools/release.mjs',
    'package.json','package-lock.json'
  ))) { [void]$inputs.Add($file) }
  $rows = foreach ($file in $inputs) {
    $path = Join-Path $project $file
    Assert-PlainPath $path
    "$file $(File-Hash $path)"
  }
  $sourceHash = Bytes-Hash ([Text.Encoding]::UTF8.GetBytes(($rows -join "`n")))
  if ($OperationalCandidate) {
    if ($inputs.Count -ne 60 -or $sourceHash -cne $operational.sourceHash) { throw 'Unreviewed operational graph' }
  } elseif ($DevelopmentCandidate) {
    if ($inputs.Count -ne 60 -or $sourceHash -cne '5DC7F795F2058D696EF2FBDA648CA9D7EC7139A6CC2C844432BBD8CC87BCACD8') {
      throw 'Unreviewed development graph'
    }
    $operational.assembly = '0.9.40.52'
    $operational.assetDigest = '89608fb64b8510ee40c63404a612696ae3d474b7e6124264cde217db5e213660'
  } elseif ($sourceHash -cne '8FB49164C2431F555F9631A513F4A1026833413A07614950537997928B7FBCD1') {
    throw 'Unreviewed Connect source inputs.'
  }
}
$version = (Get-Content -LiteralPath (Join-Path $project 'package.json') -Raw | ConvertFrom-Json).version
$assemblyVersion = if ($DevelopmentCandidate) { "$version.52" }
  elseif (!$OperationalCandidate) { "$version.49" }
  elseif ($operational.providersQualified) { "$version.51" } else { "$version.50" }
if ($IncludeWebsiteTrial -and ($operational.assembly -cne $assemblyVersion -or $operational.production -ne $false)) { throw 'Unexpected operational policy' }
if ($version -cnotmatch '\A[0-9]+\.[0-9]+\.[0-9]+\z') { throw 'Unexpected application version.' }
$matrix = Join-Path $PSScriptRoot 'kubo-compatibility.json'
if (!$OperationalCandidate) { Assert-Digest $matrix '24581BBF8E5A447A59D23A4733C1DEDBF850E0584BE4F4C89D1450DB3170C2D4' }
if ($OperationalCandidate) {
  Assert-Digest $matrix (Bytes-Hash $matrixBytes)
  $compatibility = [Text.Encoding]::UTF8.GetString($matrixBytes) | ConvertFrom-Json
} else { $compatibility = Get-Content -LiteralPath $matrix -Raw | ConvertFrom-Json }
$desktop = $compatibility.windowsX64
if ($OperationalCandidate -and ($desktop.desktop -cne '0.50.1' -or $desktop.kubo -cne '0.43.1' -or
    $compatibility.versions.'0.43.1'.qualification -cne 'verified-car-v1')) {
  throw 'Unqualified operational Desktop tuple'
}
foreach ($restriction in 'cacheGrantEnforcesOffline','recursivePinRespectsOffline') {
  if ($desktop.$restriction -isnot [bool] -or $desktop.$restriction) { throw 'Requalify daemon behavior before changing content access' }
}
foreach ($flag in 'operationalQualified','ownerImportQualified','ownerLocalExportQualified') {
  if ($desktop.$flag -isnot [bool] -or $desktop.$flag -ne [bool]$OperationalCandidate) { throw 'Inconsistent Desktop authority' }
}
if ($desktop.sha256 -cnotmatch '\A[a-f0-9]{64}\z' -or
    $desktop.relativeImage -cnotmatch '\APrograms\\[a-zA-Z0-9. _\\-]+\\ipfs\.exe\z' -or $desktop.relativeImage.Contains('..')) {
  throw 'Review Desktop binding'
}
$observerProfiles = @($compatibility.versions.PSObject.Properties | Where-Object { $_.Value.profile -ceq 'desktop-rpc-v1' -and $_.Value.connectRead -is [bool] -and $_.Value.connectRead })
if ($observerProfiles.Count -ne 1 -or $observerProfiles[0].Name -cne $desktop.kubo) { throw 'Invalid Desktop version binding' }
$observerVersions = @($observerProfiles | ForEach-Object {
  if ($_.Name -cnotmatch '\A[0-9]{1,3}(\.[0-9]{1,3}){2}\z') { throw 'Unexpected qualified Kubo version.' }
  '"' + $_.Name + '"'
})
if (!$observerVersions.Count) { throw 'The observer requires a qualified version.' }
$legacyVersions = @($observerProfiles | Where-Object { $_.Value.qualification -ceq 'legacy-development' } | ForEach-Object { '"' + $_.Name + '"' })
# END: Explicit build inputs and retained runtime integrity

# START: Deterministic build and exact payload verification
function Assert-BundleGraph([string]$graph, [string[]]$sources, [string[]]$builtins) {
  $inputs = (Get-Content -LiteralPath $graph -Raw | ConvertFrom-Json).inputs
  if (Compare-Object -CaseSensitive $sources @($inputs.PSObject.Properties.Name)) {
    throw 'Unexpected source dependency.'
  }
  $externals = @($inputs.PSObject.Properties.Value | ForEach-Object imports | Where-Object external |
    ForEach-Object path | Sort-Object -Unique)
  if (Compare-Object -CaseSensitive $builtins $externals) {
    throw 'Unexpected built-in dependency.'
  }
}

function Build-Observer([string]$output, [string]$graph) {
  & $tools 'connect/observer/worker.mjs' '--bundle' '--platform=node' '--target=node26' '--format=cjs' '--minify' "--outfile=$output" "--metafile=$graph"
  if ($LASTEXITCODE) { throw 'Observer bundling failed.' }
  Assert-BundleGraph $graph $observerSources @('node:crypto','node:http','node:timers/promises')
}

function Get-VerifiedWebsiteAssets {
  $assets = & $runtimePath '--permission' '--allow-fs-read=.' '--no-addons' '--no-global-search-paths' 'connect/website/package-local.mjs' $operational.assetDigest
  if ($LASTEXITCODE -ne 0 -or $assets -isnot [string] -or $assets -cnotmatch '\A"[A-Za-z0-9+/=]+"\z') {
    throw 'PinHive asset preparation failed.'
  }
  return $assets
}

function Build-WebsiteTrial([string]$output, [string]$graph) {
  & $tools 'connect/website/worker.mjs' '--bundle' '--platform=node' '--target=node26' '--format=cjs' '--minify' '--loader:.html=text' '--loader:.css=text' '--loader:.txt=text' '--loader:.png=dataurl' "--outfile=$output" "--metafile=$graph"
  if ($LASTEXITCODE) { throw 'Website trial bundling failed.' }
  Assert-BundleGraph $graph $websiteSources @('node:crypto','node:events','node:http','node:zlib')
  $assets = Get-VerifiedWebsiteAssets
  $bundle = "const PINHIVE_LOCAL_SITE = $assets;`n" + [IO.File]::ReadAllText($output)
  if ([Text.Encoding]::UTF8.GetByteCount($bundle) -gt 1048576) { throw 'Website worker exceeds its verified size limit.' }
  [IO.File]::WriteAllText($output, $bundle)
}

function Build-OperationalWorker([string]$output, [string]$graph) {
  $development = ([bool]$DevelopmentCandidate).ToString().ToLowerInvariant()
  & $tools $operational.entry '--bundle' '--platform=node' '--target=node26' '--format=cjs' '--minify' '--tree-shaking=true' '--define:PINHIVE_PACKAGED=true' "--define:PINHIVE_DEVELOPMENT=$development" "--outfile=$output" "--metafile=$graph"
  if ($LASTEXITCODE) { throw 'Operational worker bundling failed.' }
  Assert-BundleGraph $graph $operational.sources $operational.builtins
  $assets = Get-VerifiedWebsiteAssets
  $code = [IO.File]::ReadAllText($output)
  if ($code -match 'node:child_process|node:fs|native\.ps1|pin-recursive-fixture|--repo-dir|pinQualification') { throw 'Unexpected worker capability' }
  $bundle = "const PINHIVE_LOCAL_SITE = $assets, PINHIVE_ASSET_DIGEST = '$($operational.assetDigest)';`n" + $code
  if ([Text.Encoding]::UTF8.GetByteCount($bundle) -gt 2097152) { throw 'Operational worker too large' }
  [IO.File]::WriteAllText($output,$bundle)
}

function Compile-Native([string]$observerHash, [string]$websiteHash) {
  $parse = [Microsoft.CodeAnalysis.CSharp.CSharpParseOptions]::Default.WithPreprocessorSymbols([string[]]@('REVIEWED_DESKTOP'))
  $identity = "internal static class BuildIdentity { internal const string Version = `"$version`", Runtime = `"$runtimeHash`", Observer = `"$observerHash`"; }"
  $identity = $identity.TrimEnd('}') + "internal static bool QualifiedKubo(string version) { return System.Array.IndexOf(new string[] { $($observerVersions -join ',') }, version) >= 0; } internal static bool LegacyKubo(string version) { return System.Array.IndexOf(new string[] { $($legacyVersions -join ',') }, version) >= 0; } }"
  $identity = $identity.TrimEnd('}') + ('internal const string DesktopImage = @"{0}", DesktopDigest = "{1}"; ' -f $desktop.relativeImage,$desktop.sha256) + '}'
  if ($websiteHash) {
    $policy = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'website/session-policy.json') | ConvertFrom-Json
    $parse = $parse.WithPreprocessorSymbols([string[]]@('WEBSITE_TRIAL','REVIEWED_DESKTOP'))
    $enabled = if ($OperationalAcceptance) { 'true' } else { 'false' }
    if ($OperationalCandidate) {
      $enabled = 'true'
      if ($operational.providersQualified) {
        $parse = $parse.WithPreprocessorSymbols([string[]]@('WEBSITE_TRIAL','REVIEWED_DESKTOP','REVIEWED_PROVIDERS'))
      }
    }
    if ($DevelopmentCandidate) {
      $enabled = 'true'
      $parse = $parse.WithPreprocessorSymbols([string[]]@('WEBSITE_TRIAL','REVIEWED_DESKTOP','DEVELOPMENT_CANDIDATE'))
    }
    $identity = $identity.TrimEnd('}') + "internal static readonly bool OwnerLocalExportQualified = $($desktop.ownerLocalExportQualified.ToString().ToLowerInvariant()), OwnerImportQualified = $($desktop.ownerImportQualified.ToString().ToLowerInvariant()); }"
    $identity = $identity.TrimEnd('}') + "internal const string Operations = `"$operationsHash`"; internal static readonly bool Operational = $enabled; }"
    $identity = $identity.TrimEnd('}') + "internal const string Website = `"$websiteHash`"; internal const int ApprovalMs = $([int]$policy.approvalMs); }"
  }
  [Microsoft.CodeAnalysis.SyntaxTree[]]$trees = @(
    $description = if ($OperationalAcceptance) { 'Private operational acceptance only' } else { 'Read-only local observer' }
    if ($DevelopmentCandidate) { $description = 'Private development candidate' }
    if ($OperationalCandidate) {
      $description = if ($operational.providersQualified) { 'PinHive Connect' } else { 'Contribution qualification only' }
    }
    $metadata = @"
[assembly: System.Reflection.AssemblyTitle("PinHive Connect")]
[assembly: System.Reflection.AssemblyDescription("$description")]
[assembly: System.Reflection.AssemblyProduct("PinHive Connect")]
[assembly: System.Reflection.AssemblyCopyright("Copyright (c) 2026 Geoff Stengel")]
[assembly: System.Reflection.AssemblyVersion("$assemblyVersion")]
[assembly: System.Reflection.AssemblyFileVersion("$assemblyVersion")]
[assembly: System.Reflection.AssemblyInformationalVersion("$assemblyVersion")]
"@
    [Microsoft.CodeAnalysis.CSharp.CSharpSyntaxTree]::ParseText($metadata, $parse, 'Product.cs', [Text.Encoding]::UTF8)
    foreach ($file in $nativeSources) {
      $content = [IO.File]::ReadAllText((Join-Path $PSScriptRoot "native/$file")).Replace("`r`n", "`n")
      [Microsoft.CodeAnalysis.CSharp.CSharpSyntaxTree]::ParseText($content, $parse, "native/$file", [Text.Encoding]::UTF8)
    }
    [Microsoft.CodeAnalysis.CSharp.CSharpSyntaxTree]::ParseText($identity, $parse, 'BuildIdentity.cs', [Text.Encoding]::UTF8)
  )
  $options = [Microsoft.CodeAnalysis.CSharp.CSharpCompilationOptions]::new([Microsoft.CodeAnalysis.OutputKind]::WindowsApplication).WithDeterministic($true).
    WithPlatform([Microsoft.CodeAnalysis.Platform]::X64).WithOptimizationLevel([Microsoft.CodeAnalysis.OptimizationLevel]::Release).
    WithMainTypeName('Launcher')
  $app = [Microsoft.CodeAnalysis.CSharp.CSharpCompilation]::Create('PinHiveConnect', $trees, $references, $options)
  $resource = [Microsoft.CodeAnalysis.ResourceDescription]::new('logo.png', [Func[IO.Stream]]{[IO.MemoryStream]::new($logo, $false)}, $true)
  $memory = [IO.MemoryStream]::new()
  $win32 = $app.CreateDefaultWin32Resources($true,$true,$null,$null)
  try {
    $result = $app.Emit($memory, $null, $null, $win32, [Microsoft.CodeAnalysis.ResourceDescription[]]@($resource))
    if (!$result.Success) {
      $result.Diagnostics | ForEach-Object { Write-Host $_.ToString() }
      throw 'Native compilation failed.'
    }
    return ,$memory.ToArray()
  } finally { $win32.Dispose(); $memory.Dispose() }
}

function Assert-Payload([string]$directory, $hashes) {
  Assert-PlainPath $directory $true
  $items = @(Get-ChildItem -LiteralPath $directory -Force)
  $rootEntries = @('runtime','notices') + @($hashes.Keys | Where-Object { !($_.Contains('/')) })
  if (Compare-Object -CaseSensitive $rootEntries @($items.Name)) {
    throw 'Unexpected application root contents.'
  }
  foreach ($folder in 'runtime','notices') {
    Assert-PlainPath (Join-Path $directory $folder) $true
    $children = @(Get-ChildItem -LiteralPath (Join-Path $directory $folder) -Force)
    $expected = @($hashes.Keys | Where-Object { $_.StartsWith("$folder/") } | ForEach-Object { $_.Split('/')[1] })
    if (Compare-Object -CaseSensitive $expected @($children.Name)) { throw 'Unexpected application directory contents.' }
  }
  foreach ($file in $hashes.Keys) { Assert-Digest (Join-Path $directory $file) $hashes[$file] }
}

$buildRoot = Join-Path $PSScriptRoot '.build'
if (!(Test-Path -LiteralPath $buildRoot)) { New-Item -ItemType Directory -Path $buildRoot | Out-Null }
Assert-PlainPath $buildRoot $true
if ($OperationalCandidate -or $DevelopmentCandidate) {
  # Independent compiler processes read the same verified checkout. Only
  # their output directories differ. Never reuse a previous pass.
  if ($OperationalCandidate) {
    $buildRoot = Join-Path $buildRoot 'qualified'
    if (!(Test-Path -LiteralPath $buildRoot)) { New-Item -ItemType Directory -Path $buildRoot | Out-Null }
    Assert-PlainPath $buildRoot $true
  }
  foreach ($part in @($assemblyVersion,$ComparedBuild)) {
    $buildRoot = Join-Path $buildRoot $part
    if (!(Test-Path -LiteralPath $buildRoot)) { New-Item -ItemType Directory -Path $buildRoot | Out-Null }
    Assert-PlainPath $buildRoot $true
  }
  # A changed development graph gets a different content-addressed folder.
  # Never overwrite an older pass or mix test outputs into release folders.
  if ($OperationalCandidate -and (Get-ChildItem -Force -LiteralPath $buildRoot)) { throw 'Operational pass directory is not empty.' }
}
$scratch = Join-Path $buildRoot ([Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $scratch | Out-Null
Push-Location -LiteralPath $project
$runtimeLock = $null
try {
  $runtimeLock = [IO.File]::OpenRead($runtimePath)
  Assert-Digest $runtimePath $runtimeHash
  $worker = Join-Path $scratch 'observer.cjs'
  Build-Observer $worker (Join-Path $scratch 'graph.json')
  $observerHash = File-Hash $worker
  $website = Join-Path $scratch 'website.cjs'
  $websiteHash = $null
  if ($IncludeWebsiteTrial) {
    Build-WebsiteTrial $website (Join-Path $scratch 'website-graph.json')
    $websiteHash = File-Hash $website
    $operations = Join-Path $scratch 'operations.cjs'
    Build-OperationalWorker $operations (Join-Path $scratch 'operations-graph.json')
    $operationsHash = File-Hash $operations
  }
  $launcher = Compile-Native $observerHash $websiteHash
  if ($OperationalCandidate -or $DevelopmentCandidate) {
    Assert-Digest $definition (Bytes-Hash $definitionBytes)
    Assert-Digest $matrix (Bytes-Hash $matrixBytes)
    foreach ($file in $inputs) {
      $row = "$file $(File-Hash (Join-Path $project $file))"
      if ($row -cnotin $rows) { throw 'Operational input changed during build' }
    }
  }
  $launcherHash = Bytes-Hash $launcher
  if ($VerifyReproducibility) {
    $repeat = Join-Path $scratch 'observer-repeat.cjs'
    Build-Observer $repeat (Join-Path $scratch 'graph-repeat.json')
    if ((File-Hash $repeat) -cne $observerHash -or (Bytes-Hash (Compile-Native $observerHash $websiteHash)) -cne $launcherHash) {
      throw 'Native or observer bytes were not reproducible.'
    }
    if ($IncludeWebsiteTrial) {
      $repeatWebsite = Join-Path $scratch 'website-repeat.cjs'
      Build-WebsiteTrial $repeatWebsite (Join-Path $scratch 'website-repeat-graph.json')
      if ((File-Hash $repeatWebsite) -cne $websiteHash) { throw 'Website trial bytes were not reproducible.' }
      $repeatOperations = Join-Path $scratch 'operations-repeat.cjs'
      Build-OperationalWorker $repeatOperations (Join-Path $scratch 'operations-repeat.json')
      if ((File-Hash $repeatOperations) -cne $operationsHash) { throw 'Operations bytes were not reproducible.' }
    }
    Write-Host 'PASS deterministic observer and launcher output'
  }

  $payload = Join-Path $buildRoot $launcherHash.Substring(0, 16).ToLowerInvariant()
  $hashes = $runtimeFiles + $noticeHashes + [ordered]@{'observer.cjs' = $observerHash; 'PinHiveConnect.exe' = $launcherHash}
  if ($IncludeWebsiteTrial) { $hashes['website.cjs'] = $websiteHash }
  if ($IncludeWebsiteTrial) { $hashes['operations.cjs'] = $operationsHash }
  if (($OperationalAcceptance -or $OperationalCandidate -or $DevelopmentCandidate) -and (Test-Path -LiteralPath $payload)) { throw 'Fresh private output required.' }
  if (!(Test-Path -LiteralPath $payload)) {
    $staging = Join-Path $scratch 'payload'
    New-Item -ItemType Directory -Path $staging | Out-Null
    foreach ($folder in 'runtime','notices') { New-Item -ItemType Directory -Path (Join-Path $staging $folder) | Out-Null }
    foreach ($file in $runtimeFiles.Keys) {
      Copy-Item -LiteralPath (Join-Path $RuntimeDirectory $file) -Destination (Join-Path $staging $file)
    }
    foreach ($file in $noticeFiles.Keys) {
      Copy-Item -LiteralPath $noticeFiles[$file] -Destination (Join-Path $staging $file)
    }
    Copy-Item -LiteralPath $worker -Destination (Join-Path $staging 'observer.cjs')
    if ($IncludeWebsiteTrial) { Copy-Item -LiteralPath $website -Destination (Join-Path $staging 'website.cjs') }
    if ($IncludeWebsiteTrial) { Copy-Item -LiteralPath $operations -Destination (Join-Path $staging 'operations.cjs') }
    [IO.File]::WriteAllBytes((Join-Path $staging 'PinHiveConnect.exe'), $launcher)
    Assert-Payload $staging $hashes
    [IO.Directory]::Move($staging, $payload)
  } else { Assert-Payload $payload $hashes }

  [pscustomobject]@{
    Launch = Join-Path $payload 'PinHiveConnect.exe'
    Bytes = ($hashes.Keys | ForEach-Object { (Get-Item -LiteralPath (Join-Path $payload $_)).Length } | Measure-Object -Sum).Sum
    LauncherSHA256 = $launcherHash
    ObserverSHA256 = $observerHash
    WebsiteTrialSHA256 = $websiteHash
    OperationsSHA256 = $operationsHash
    PrivateAcceptance = [bool]$OperationalAcceptance
    OperationalCandidate = [bool]$OperationalCandidate
    DevelopmentCandidate = [bool]$DevelopmentCandidate
    ExecutionAuthorized = $false
    AssemblyVersion = $assemblyVersion
    ProductionApproved = $false
  }
} catch {
  Write-Host ("Connect build stopped: " + $_.Exception.Message)
  throw
} finally {
  if ($runtimeLock) { $runtimeLock.Dispose() }
  Pop-Location
  Assert-PlainPath $scratch $true
  if ((Split-Path -Parent (Resolve-Path -LiteralPath $scratch).Path) -cne $buildRoot) { throw 'Unexpected scratch directory location.' }
  Remove-Item -LiteralPath $scratch -Recurse -Force
}
# END: Deterministic build and exact payload verification
