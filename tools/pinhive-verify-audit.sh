#!/bin/sh
set -eu
export PATH=/usr/local/bin:/usr/bin:/bin
export LC_ALL=C
unset IPFS_PATH

# Enrollment is two literal lines in a root-owned file. Never source it or parse a client command as shell code.
{
  IFS= read -r cid
  IFS= read -r peer
  extra=
  if IFS= read -r extra || [ -n "$extra" ]; then exit 1; fi
} < /etc/pinhive-renewal/enrollment
case "$cid" in bafkrei*) ;; *) exit 1 ;; esac
case "$cid" in *[!a-z2-7]*) exit 1 ;; esac
case "$peer" in *[!1-9A-HJ-NP-Za-km-z]*) exit 1 ;; esac
test "${#cid}" -eq 59 && test "${#peer}" -ge 32 && test "${#peer}" -le 80 || exit 1
test -z "${SSH_TTY-}" && test "${SSH_ORIGINAL_COMMAND-}" = "pinhive-audit-v1 $cid $peer" || exit 1

kubo() { ipfs --api=/ip4/127.0.0.1/tcp/5001 --offline --timeout=4s "$@"; }
identity() { test "$(kubo id -f='<id>')" = "$peer"; }
identity
if pin=$(kubo pin ls --type=all "$cid" 2>&1); then
  case "$pin" in
    "$cid recursive") ;;
    "$cid direct"|"$cid indirect"|"$cid indirect through "*) identity; printf 'absent\n'; exit 0 ;;
    *) exit 1 ;;
  esac
else
  case "$pin" in
    "Error: path '$cid' is not pinned"|"Error: path '/ipfs/$cid' is not pinned")
      identity; printf 'absent\n'; exit 0 ;;
    *) exit 1 ;;
  esac
fi
printf 'present\n'
kubo block get "$cid"
test "$(kubo pin ls --type=recursive --quiet "$cid")" = "$cid"
identity
