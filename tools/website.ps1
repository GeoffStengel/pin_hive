[CmdletBinding(DefaultParameterSetName='Prepare')]
param(
  [Parameter(ParameterSetName='Preview',Mandatory)][switch]$Preview,
  [Parameter(ParameterSetName='LiveServer',Mandatory)][switch]$LiveServer,
  [Parameter(ParameterSetName='Preview')]
  [Parameter(ParameterSetName='LiveServer')]
  [switch]$SimulatedWallet,
  [Parameter(ParameterSetName='Review',Mandatory)][switch]$Review,
  [Parameter(ParameterSetName='Check',Mandatory)][switch]$Check,
  [Parameter(ParameterSetName='Rollback',Mandatory)][switch]$Rollback
)
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
  $runtime = '.\connect\.build\67307f9192097c41\runtime\node.exe'
  if (Get-ChildItem Env: | Where-Object {
      $_.Name -match '^(NODE_OPTIONS|NODE_PATH|NODE_COMPILE_CACHE|NODE_EXTRA_CA_CERTS|NODE_V8_COVERAGE|NODE_INSPECT_RESUME_ON_START|ESBUILD_BINARY_PATH|OPENSSL_CONF|PWDEBUG|GIT_(DIR|COMMON_DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|GRAFT_FILE|SHALLOW_FILE))$'
    }) { throw 'Remove runtime or repository overrides first.' }
  # Windows PowerShell launched by Git Bash may lack the Get-FileHash module.
  $file = [IO.File]::OpenRead((Join-Path (Get-Location).Path $runtime))
  $sha = [Security.Cryptography.SHA256]::Create()
  try { $digest = [BitConverter]::ToString($sha.ComputeHash($file)).Replace('-','') }
  finally { $sha.Dispose() }
  if ($digest -ne '0f5adbd4ce3862a1e2105a32f0eeef8343ce57292547ca2e41b2f82ffb86dc73') {
    throw 'Reviewed Node runtime required.'
  }
  if (@(Get-Service VSSERV,BDProtSrv | Where-Object Status -eq Running).Count -ne 2) { throw 'Check Bitdefender.' }
  if ($Preview -or $LiveServer) {
    # The preview uses the public transport with self-only connections. Native
    # approvals stay in the separate tab launched by PinHive Connect.
    $previewArguments = @()
    if ($LiveServer) { $previewArguments += '--live-server' }
    if ($SimulatedWallet) { $previewArguments += '--simulated-wallet' }
    & $runtime tools/live.mjs @previewArguments
  } else {
    & $runtime tools/website.mjs $PSCmdlet.ParameterSetName
  }
  if ($LASTEXITCODE -ne 0) { throw 'Website task stopped. Do not publish.' }
} finally {
  if ($file) { $file.Dispose() }
  Pop-Location
}
