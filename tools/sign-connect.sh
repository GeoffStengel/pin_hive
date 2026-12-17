#!/usr/bin/env bash
# START: Owner verification in Git Bash, including machines without pwsh on PATH.
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
if (( $# > 1 )); then echo 'Choose one release operation.' >&2; exit 2; fi
case "${1:--Identity}" in
  -Identity|-Review|-Inputs)
    runtime=connect/.build/67307f9192097c41/runtime/node.exe
    expected=0f5adbd4ce3862a1e2105a32f0eeef8343ce57292547ca2e41b2f82ffb86dc73
    printf '%s  %s\n' "$expected" "$runtime" | /usr/bin/sha256sum --check --status || {
      echo 'Reviewed Node runtime required.' >&2; exit 1;
    }
    if compgen -e | /usr/bin/grep -iE '^(NODE_OPTIONS|NODE_PATH|NODE_COMPILE_CACHE|NODE_V8_COVERAGE|NODE_EXTRA_CA_CERTS|OPENSSL_CONF|OPENSSL_MODULES)$' >/dev/null; then
      echo 'Use a clean runtime environment.' >&2; exit 1
    fi
    op=${1:--Identity}
    op=${op:1}
    exec "$runtime" --no-addons --no-global-search-paths tools/connect-release.mjs "${op,,}"
    ;;
  -Sign|-Downloads|-WindowsCheck|-WindowsSign|-PortableBuild|-PortableRenew|-PortableSign|-PortableDownloads|-PortableVerify)
    # Prefer the standard install. The fallback must match the already
    # reviewed Microsoft PowerShell binary, even if several packages exist.
    shell=$(/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe -NoProfile -NonInteractive -Command '
      $ErrorActionPreference="Stop"
      $standard="$env:ProgramFiles\PowerShell\7\pwsh.exe"
      if (Test-Path -LiteralPath $standard) { $standard; exit }
      foreach ($app in Get-AppxPackage -Name OpenAI.CodexPrimaryRuntime*) {
        $exe=$app.InstallLocation+"\dependencies\native\powershell\pwsh.exe"
        if (![IO.File]::Exists($exe)) {continue}
        $stream=[IO.File]::OpenRead($exe)
        $sha=[Security.Cryptography.SHA256]::Create()
        try {$hash=[BitConverter]::ToString($sha.ComputeHash($stream)).Replace("-","")}
        finally {$sha.Dispose();$stream.Dispose()}
        if ($hash -ceq "F2833E07A5A7D59153FFC63DB83BD6B62F6C63FFD8B5B5099A2FEADF6B605336") {$exe;exit}
      }
      throw "PowerShell 7.4+ required"
    ' | /usr/bin/tr -d '\r')
    case "$1" in
      -Windows*) script=windows-sign; action="-${1#-Windows}" ;;
      *) script=sign-connect; action="$1" ;;
    esac
    if [[ ( "$action" == *Sign || "$action" == -PortableRenew ) && -t 0 && -x /usr/bin/winpty.exe ]]; then
      exec /usr/bin/winpty.exe "$shell" -NoProfile -File "./tools/$script.ps1" "$action"
    fi
    exec "$shell" -NoProfile -File "./tools/$script.ps1" "$action"
    ;;
  *) echo 'Unknown release operation.' >&2; exit 2 ;;
esac
# END: Owner verification
