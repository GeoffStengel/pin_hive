#Requires -Version 7.2
$ErrorActionPreference = 'Stop'
# START: Compile only the qualification shell with the existing pinned toolchain.
$connect = Split-Path -Parent $PSScriptRoot
$build = Get-Content -Raw -LiteralPath (Join-Path $connect 'build.ps1')
function Get-PinnedReference([string]$directory, [string]$name) {
  $file = Join-Path $directory $name
  $hash = (Get-FileHash -LiteralPath $file).Hash
  if (!$build.Contains("'$name' = '$hash'")) { throw "Unrecognized lab reference $name" }
  return $file
}
foreach ($name in 'Microsoft.CodeAnalysis.dll','Microsoft.CodeAnalysis.CSharp.dll') {
  Add-Type -Path (Get-PinnedReference $PSHOME $name)
}
$framework = Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319'
[Microsoft.CodeAnalysis.MetadataReference[]]$references = foreach ($name in 'mscorlib.dll','System.dll','System.Core.dll','System.Security.dll','System.Windows.Forms.dll','System.Drawing.dll') {
  [Microsoft.CodeAnalysis.MetadataReference]::CreateFromFile((Get-PinnedReference $framework $name))
}
$parse = [Microsoft.CodeAnalysis.CSharp.CSharpParseOptions]::Default.WithPreprocessorSymbols([string[]]@('QUALIFICATION','PIN_LAB','WEBSITE_TRIAL'))
[Microsoft.CodeAnalysis.SyntaxTree[]]$trees = foreach ($source in 'native/LocalWindow.cs','native/Setup.cs','native/Desktop.cs','native/ConnectedOwner.cs','native/ActivityHistory.cs','native/ReadAccess.cs','native/Resources.cs','native/WebsiteConnection.cs','tests/PinLab.cs') {
  $text = [IO.File]::ReadAllText((Join-Path $connect $source)).Replace("`r`n", "`n")
  [Microsoft.CodeAnalysis.CSharp.CSharpSyntaxTree]::ParseText($text, $parse, $source, [Text.Encoding]::UTF8)
}
$options = [Microsoft.CodeAnalysis.CSharp.CSharpCompilationOptions]::new([Microsoft.CodeAnalysis.OutputKind]::WindowsApplication).WithDeterministic($true).WithPlatform([Microsoft.CodeAnalysis.Platform]::X64)
$app = [Microsoft.CodeAnalysis.CSharp.CSharpCompilation]::Create('PinHiveOfflineLab', $trees, $references, $options)
$logoPath = Join-Path (Split-Path -Parent $connect) 'images/pin_hive_logo_128.png'
if ((Get-FileHash -LiteralPath $logoPath).Hash -ne '12A0966585F33A501B368B0583C08E38C7DBA4A83A5DAAC9769AB0114AA9E532') { throw 'Unexpected logo' }
$resource = [Microsoft.CodeAnalysis.ResourceDescription]::new('logo.png', [Func[IO.Stream]]{[IO.File]::OpenRead($logoPath)}, $true)
$memory = [IO.MemoryStream]::new()
try {
  $result = $app.Emit($memory, $null, $null, $null, [Microsoft.CodeAnalysis.ResourceDescription[]]@($resource))
  if (!$result.Success) { $result.Diagnostics | ForEach-Object { Write-Host $_.ToString() }; throw 'Lab compilation failed' }
  $bytes = $memory.ToArray()
  $hash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes))
  $folder = [IO.Directory]::CreateDirectory((Join-Path $connect '.build/pin-lab'))
  if ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Redirected lab output' }
  $path = Join-Path $folder.FullName "$hash.exe"
  if (!(Test-Path -LiteralPath $path)) {
    $stream = [IO.File]::Open($path,'CreateNew','Write','None')
    try { $stream.Write($bytes,0,$bytes.Length) } finally { $stream.Dispose() }
  }
  if ((Get-FileHash -LiteralPath $path).Hash -ne $hash) { throw 'Unexpected lab output' }
  $hash
} finally { $memory.Dispose() }
# END: Compile only the qualification shell
