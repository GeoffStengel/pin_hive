#!/usr/bin/env bash
# Operator-only, local synthetic Edge preview. Run with Git Bash.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
options=()
if [[ "${1-}" == themes ]]; then
  options=(--themes)
  shift
  if (( $# == 0 )); then set -- viewer; fi
fi
if (( $# > 1 )); then echo 'Choose one preview.' >&2; exit 2; fi
case "${1-guest}" in
  guest|insufficient|verified) mode=("${1-guest}");;
  personal) mode=(guest);;
  opening) mode=(guest opening);;
  check) mode=(check);;
  qualify) mode=(qualify);;
  viewer|directory|PinHive|MOOP) mode=(verified "$1");;
  *) echo 'Choose themes or a preview: guest, insufficient, verified, personal, opening, viewer, directory, PinHive or MOOP.' >&2; exit 2;;
esac
runtime=./connect/.build/67307f9192097c41/runtime/node.exe
if [[ -n "${NODE_OPTIONS-}${NODE_PATH-}${PWDEBUG-}${PINHIVE_BROWSER-}${PINHIVE_TEST_EDGE-}${NODE_INSPECT_RESUME_ON_START-}" ]]; then
  echo 'Stop and check runtime overrides.' >&2; exit 1
fi
digest=$(sha256sum "$runtime")
[[ "${digest%% *}" == 0f5adbd4ce3862a1e2105a32f0eeef8343ce57292547ca2e41b2f82ffb86dc73 ]] || { echo 'Runtime mismatch.' >&2; exit 1; }
check_protection() {
  /c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe -NoProfile -NonInteractive -Command '
    $ErrorActionPreference = "Stop"
    if (@(Get-Service -Name VSSERV,BDProtSrv | Where-Object Status -eq Running).Count -ne 2) { throw "Check protection" }
    if (Get-Process -Name "IPFS Desktop","ipfs","kubo","PinHiveConnect" -ErrorAction SilentlyContinue) { throw "Stop Connect and IPFS normally before preview" }
    exit 0'
}
if [[ "${mode[0]}" == qualify && ${#options[@]} == 0 ]]; then
  check_protection
  exec "$runtime" tools/qualify-offline.mjs --edge
fi
check_protection
if [[ "${mode[0]}" == check ]]; then echo 'Runtime and service preflight passed.'; exit 0; fi
echo 'Offline preview only. Keep wallets disconnected and protection active. Stop on any alert.'
"$runtime" ./tools/preview-access.mjs "${options[@]}" "${mode[@]}"
check_protection
