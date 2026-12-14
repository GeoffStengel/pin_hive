#Requires -Version 7.2
param(
  [Parameter(Mandatory)][string]$RuntimeDirectory,
  [switch]$VerifyReproducibility,
  [switch]$OperationalAcceptance,
  [switch]$IncludeWebsiteTrial = $true
)

$ErrorActionPreference = 'Stop'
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
if ($IncludeWebsiteTrial) { $nativeSources += @('OperationalHost.cs','OperationalAccess.cs','PrivateStorage.cs') }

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

$RuntimeDirectory = (Resolve-Path -LiteralPath $RuntimeDirectory).Path
foreach ($file in $runtimeFiles.Keys) { Assert-Digest (Join-Path $RuntimeDirectory $file) $runtimeFiles[$file] }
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
  'notices/Vendor-LICENSES.txt' = '6D24EEB4FEEC1D676BC65BB8EC1ACB7368EE5B8DD9DB516F592B36DF90B72A1D'
  'notices/PinHive-LICENSE.txt' = '2BDA8CD6128F8C491A11BA8192E5820814036D5C491806362976E2421C957AC2'
  'notices/ATTRIBUTION.txt' = '546A8726C4D254A62367ED806DE76A3152082642C6B44DA5FCF7282A547E841A'
}
foreach ($file in $noticeFiles.Keys) { Assert-Digest $noticeFiles[$file] $noticeHashes[$file] }
$tools = Join-Path $project 'node_modules/@esbuild/win32-x64/esbuild.exe'
Assert-Digest $tools 'C7BEE37877D0AA6A046E52783FA0A2CF1A9CE5579D68BB3083BDA99D4BFF18EF'
foreach ($dll in $toolHashes.Keys) {
  $file = Join-Path $PSHOME $dll
  Assert-Digest $file $toolHashes[$dll]
  Add-Type -Path $file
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
  $definition = Join-Path $PSScriptRoot 'packaging/operational.json'
  Assert-Digest $definition '6740F008931AF78F7FD41874FEF3DC5BA12B18D8BFEB6CFC98CEE1F550D76AFB'
  $operational = Get-Content -LiteralPath $definition -Raw | ConvertFrom-Json
  foreach ($file in $operational.sources) { Assert-PlainPath (Join-Path $project $file) }
}
$version = (Get-Content -LiteralPath (Join-Path $project 'package.json') -Raw | ConvertFrom-Json).version
if ($IncludeWebsiteTrial -and ($operational.assembly -cne "$version.41" -or $operational.production -ne $false)) { throw 'Unexpected operational policy' }
if ($version -cnotmatch '\A[0-9]+\.[0-9]+\.[0-9]+\z') { throw 'Unexpected application version.' }
$compatibility = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'kubo-compatibility.json') -Raw | ConvertFrom-Json
$observerProfiles = @($compatibility.versions.PSObject.Properties | Where-Object { $_.Value.profile -ceq 'desktop-rpc-v1' -and $_.Value.connectRead -is [bool] -and $_.Value.connectRead })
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

function Build-WebsiteTrial([string]$output, [string]$graph) {
  & $tools 'connect/website/worker.mjs' '--bundle' '--platform=node' '--target=node26' '--format=cjs' '--minify' '--loader:.html=text' '--loader:.css=text' '--loader:.txt=text' '--loader:.png=dataurl' "--outfile=$output" "--metafile=$graph"
  if ($LASTEXITCODE) { throw 'Website trial bundling failed.' }
  Assert-BundleGraph $graph $websiteSources @('node:crypto','node:events','node:http','node:zlib')
  $assets = & (Join-Path $RuntimeDirectory 'runtime/node.exe') 'connect/website/package-local.mjs'
  if ($LASTEXITCODE -ne 0 -or $assets -cnotmatch '\A"[A-Za-z0-9+/=]+"\z') {
    throw 'PinHive asset preparation failed.'
  }
  $bundle = "const PINHIVE_LOCAL_SITE = $assets;`n" + [IO.File]::ReadAllText($output)
  if ([Text.Encoding]::UTF8.GetByteCount($bundle) -gt 1048576) { throw 'Website worker exceeds its verified size limit.' }
  [IO.File]::WriteAllText($output, $bundle)
}

function Build-OperationalWorker([string]$output, [string]$graph) {
  & $tools $operational.entry '--bundle' '--platform=node' '--target=node26' '--format=cjs' '--minify' '--tree-shaking=true' '--define:PINHIVE_PACKAGED=true' "--outfile=$output" "--metafile=$graph"
  if ($LASTEXITCODE) { throw 'Operational worker bundling failed.' }
  Assert-BundleGraph $graph $operational.sources $operational.builtins
  $assets = & (Join-Path $RuntimeDirectory 'runtime/node.exe') 'connect/website/package-local.mjs' $operational.assetDigest
  if ($LASTEXITCODE -or $assets -cnotmatch '\A"[A-Za-z0-9+/=]+"\z') { throw 'Invalid embedded asset map' }
  $code = [IO.File]::ReadAllText($output)
  if ($code -match 'node:child_process|node:fs|native\.ps1|pin-recursive-fixture|--repo-dir|pinQualification') { throw 'Unexpected worker capability' }
  $bundle = "const PINHIVE_LOCAL_SITE = $assets, PINHIVE_ASSET_DIGEST = '$($operational.assetDigest)';`n" + $code
  if ([Text.Encoding]::UTF8.GetByteCount($bundle) -gt 2097152) { throw 'Operational worker too large' }
  [IO.File]::WriteAllText($output,$bundle)
}

function Compile-Native([string]$observerHash, [string]$websiteHash) {
  $parse = [Microsoft.CodeAnalysis.CSharp.CSharpParseOptions]::Default
  $identity = "internal static class BuildIdentity { internal const string Version = `"$version`", Runtime = `"$runtimeHash`", Observer = `"$observerHash`"; }"
  $identity = $identity.TrimEnd('}') + "internal static bool QualifiedKubo(string version) { return System.Array.IndexOf(new string[] { $($observerVersions -join ',') }, version) >= 0; } internal static bool LegacyKubo(string version) { return System.Array.IndexOf(new string[] { $($legacyVersions -join ',') }, version) >= 0; } }"
  if ($websiteHash) {
    $policy = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'website/session-policy.json') | ConvertFrom-Json
    $parse = $parse.WithPreprocessorSymbols([string[]]@('WEBSITE_TRIAL'))
    $enabled = if ($OperationalAcceptance) { 'true' } else { 'false' }
    $identity = $identity.TrimEnd('}') + "internal const string Operations = `"$operationsHash`"; internal static readonly bool Operational = $enabled; }"
    $identity = $identity.TrimEnd('}') + "internal const string Website = `"$websiteHash`"; internal const int ApprovalMs = $([int]$policy.approvalMs); }"
  }
  [Microsoft.CodeAnalysis.SyntaxTree[]]$trees = @(
    $description = if ($OperationalAcceptance) { 'Private operational acceptance only' } else { 'Read-only local observer' }
    $metadata = @"
[assembly: System.Reflection.AssemblyTitle("PinHive Connect")]
[assembly: System.Reflection.AssemblyDescription("$description")]
[assembly: System.Reflection.AssemblyProduct("PinHive Connect")]
[assembly: System.Reflection.AssemblyCopyright("Copyright (c) 2026 Geoff Stengel")]
[assembly: System.Reflection.AssemblyVersion("$version.41")]
[assembly: System.Reflection.AssemblyFileVersion("$version.41")]
[assembly: System.Reflection.AssemblyInformationalVersion("$version.41")]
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
$scratch = Join-Path $buildRoot ([Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $scratch | Out-Null
Push-Location -LiteralPath $project
try {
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
    ProductionApproved = $false
  }
} catch {
  Write-Host ("Connect build stopped: " + $_.Exception.Message)
  throw
} finally {
  Pop-Location
  Assert-PlainPath $scratch $true
  if ((Split-Path -Parent (Resolve-Path -LiteralPath $scratch).Path) -cne $buildRoot) { throw 'Unexpected scratch directory location.' }
  Remove-Item -LiteralPath $scratch -Recurse -Force
}
# END: Deterministic build and exact payload verification
