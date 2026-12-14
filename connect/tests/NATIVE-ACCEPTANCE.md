# Operator-led native acceptance

**Gate B on hold.** The approved build step ended with [67307f9192097c41](../DEVELOPMENT.md#gate-a-result-67307f9192097c41). No permission to build, launch, provision credentials or change profiles is implied. Do not use the live repository. Keep antivirus protection active. Stop immediately on a new detection, an unexpected endpoint, a credential disclosure or an unexplained file change. Preserve existing evidence. Do not retry or change protections.

### Preflight and confirmation

#### Same-PC isolation

**Hold before launch.** December 13, 2026, after the operator gracefully closed Desktop, the repeat check found zero matching processes and no listeners on 5001, 49768 or 49770. The operator confirmed Bitdefender active with no new detections. Both services were running. All eight original files passed the [Gate A comparison](../DEVELOPMENT.md#gate-a-result-67307f9192097c41). Two non-loopback interfaces and two default routes remained active. External isolation and separation from live profiles are unverified. This later snapshot supersedes the occupied-port observations below. Leave `ipfsvc.exe`, quarantined files and antivirus settings alone.

Use the physical console. Keep this procedure available offline. Do not disconnect a remote session to attempt this. **Preparation requires explicit operator approval** for each needed account, staging copy, sign-out, disk disconnection, network change and later cleanup. No such changes were made by this review. No launch approval follows from a successful check.

1. **Prepare a separate identity.** Prefer an existing unused, local Standard account without special rights, synced data, mapped drives or stored credentials. If none exists and approved, follow [Windows account setup](https://support.microsoft.com/en-us/windows/security/identity-signin/manage-user-accounts-in-windows) in Settings → Accounts → Other users → Add account → I don't have this person's sign-in information → Add a user without a Microsoft account. Use `PinHiveGateB`, keep it Standard and keep the password private. For an existing account substitute its approved local name below. Never add it to Administrators or Backup Operators.
2. **Establish profile exclusion before using that account.** The owner must account for every live repository, Desktop profile, alternative `IPFS_PATH`, external datastore, backup and shared copy from their existing inventory. Include each owner's `%USERPROFILE%\.ipfs` and `%APPDATA%\IPFS Desktop`. Prefer storage already offline or physically detached with approval. For on-disk data require independently verified permissions as described below. Do not share the owner's Desktop or grant the account access to the project.
3. **Stage only if approved.** Use an existing trusted read-only location if available. Otherwise the administrator can use Explorer to **copy** the reviewed `connect\.build\67307f9192097c41` folder from the project into a fresh `C:\Program Files\PinHiveGateB` on this PC. Use only the approved administrator session for copying. Stop on a merge, overwrite, security warning or detection. Use normal protected destination inheritance. No installer, build, shortcut, link, archive, copy to another host or permission edits. Keep a reviewed plain-text copy of this preflight through the Stop instruction outside the eight-file folder, accessible offline without exposing the project. If that requires a local copy, include it in staging approval.
4. **Physically isolate.** Disconnect hardware wallets and keep them disconnected. With approval, unplug Ethernet including dock connections, tethered phones, USB network devices and other uplinks. Turn off Wi-Fi, mobile broadband, Bluetooth and hotspot radios using hardware switches or Windows Quick Settings. Check each individually. Airplane mode alone is insufficient. Do not modify firewall rules, virtual networking, services or antivirus. Sign out all other sessions after saving work. Sign in locally as the test user. Decline sync, restore and app setup. Leave Desktop, Kubo, Connect and browsers closed.
5. **Independently check.** Confirm physical separation at the console and compare it with the independent Windows readings below. If available, have a second observer verify both and the profile evidence. Check Bitdefender's protection and notifications in its console. In Win+R use `pwsh.exe -NoLogo -NoProfile` without elevation. Run A, B, then A again after at least 30 seconds. Keep isolation under observation. No ping, DNS lookup, gateway, external probe, wallet or node query. If any check errors, disagrees, returns incomplete data or reports a detection, **stop**. Do not change the system to make a check pass.

##### Profile evidence

Use previously approved security records or a separately approved owner-side review of Windows **permission metadata only**. For each mounted location use Properties → Security → Advanced → Effective Access → Select a user → enter the computer name followed by `\PinHiveGateB` → View effective access. Require no list, read, write, delete, ownership or permissions change rights through any group or alias. Check the parent for replacement rights. Require evidence covering files and subfolders, including any explicit grants, broken inheritance, alternate paths and redirected storage. Do not open files, enumerate live data, test credentials, follow links, accept a prompt to gain access or change permissions.

A denied root listing, a new user, an empty environment variable and `Test-Path` cannot establish this. Windows [can traverse a parent to reach an individually readable child](https://learn.microsoft.com/en-us/windows/security/threat-protection/security-policy-settings/bypass-traverse-checking). If the owner cannot account for the whole tree, or a shared copy is reachable, **keep Gate B blocked**. Do not scan the live profile to compensate. Check A only screens the test account's own environment.

##### A · Identity, network and quiet host

The physical check and these independent Windows readings must agree. Use [adapter state](https://learn.microsoft.com/en-us/powershell/module/netadapter/get-netadapter?view=windowsserver2025-ps), all up non-loopback interfaces and [active IPv4 and IPv6 routes](https://learn.microsoft.com/en-us/powershell/module/nettcpip/get-netroute?view=windowsserver2025-ps). A residual virtual interface also holds this conservative check. Leave it untouched.

```powershell
& {
  $ErrorActionPreference = 'Stop'
  $user = 'PinHiveGateB'
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  if ($PSVersionTable.PSVersion.Major -lt 7 -or
      [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64' -or
      $id.Name -ne "$env:COMPUTERNAME\$user" -or $env:SESSIONNAME -ne 'Console' -or
      $id.Groups.Value -contains 'S-1-5-32-544' -or $id.Groups.Value -contains 'S-1-5-32-551') {
    throw 'Hold for account, console or platform review'
  }
  foreach ($scope in 'Process','User','Machine') {
    if ([Environment]::GetEnvironmentVariable('IPFS_PATH',$scope)) { throw 'Unexpected IPFS_PATH' }
  }
  if (!$env:USERPROFILE -or !$env:APPDATA) { throw 'Missing test account paths' }
  foreach ($path in "$env:USERPROFILE\.ipfs","$env:APPDATA\IPFS Desktop") {
    if ($path -notmatch '^[A-Za-z]:\\' -or [IO.DriveInfo]::new([IO.Path]::GetPathRoot($path)).DriveType -ne 'Fixed') {
      throw 'Review profile location'
    }
    try {
      $null = Get-Item -LiteralPath $path -Force
      throw 'Unexpected local profile'
    } catch [System.Management.Automation.ItemNotFoundException] { }
  }
  $physical = @(Get-NetAdapter -Physical -IncludeHidden)
  $interfaces = @([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces())
  $routes = @(Get-NetRoute -PolicyStore ActiveStore -IncludeAllCompartments)
  if (!$physical.Count -or !$routes.Count -or !($interfaces | Where-Object NetworkInterfaceType -eq Loopback)) {
    throw 'Incomplete network evidence'
  }
  $linked = @($physical | Where-Object { $_.Status -notin 'Disconnected','Disabled','Not Present' })
  $up = @($interfaces | Where-Object { $_.NetworkInterfaceType -ne 'Loopback' -and $_.OperationalStatus -eq 'Up' })
  $defaults = @($routes | Where-Object { $_.DestinationPrefix -in '0.0.0.0/0','::/0' })
  $busy = @(Get-Process | Where-Object { $_.ProcessName -in 'IPFS Desktop','ipfs-desktop','ipfs','kubo','PinHiveConnect' })
  $tcp = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
  $ports = @($tcp | Where-Object { $_.Port -in 5001,49768,49770 })
  $av = @(Get-Service -Name VSSERV,BDProtSrv | Where-Object Status -eq Running)
  "Physical conflicts $($linked.Count) | up $($up.Count) | defaults $($defaults.Count)"
  "Processes $($busy.Count) | listeners $($ports.Count) | AV services $($av.Count)/2"
  if ($linked.Count -or $up.Count -or $defaults.Count -or $busy.Count -or $ports.Count -or $av.Count -ne 2) {
    throw 'Hold for isolation or host status'
  }
  'A PASS - snapshot only'
}
```

Expect five zero counts, AV 2/2 and A PASS both times. Service status alone cannot establish protection. Do not report usernames, profile paths, addresses, adapter names, keys or raw errors.

##### B · Exact destination

Use the actual staged directory. Verify the constants against the separately retained [eight-file record](../DEVELOPMENT.md#gate-a-result-67307f9192097c41). This checks the folder, runtime, notices, files and parent replacement permissions. Only SYSTEM, built-in Administrators and TrustedInstaller are accepted as owners or privileged writers here. A named owner or unknown ACL requires review. Do not take ownership or relax the checks.

```powershell
& {
  $ErrorActionPreference='Stop'
  $expected=[ordered]@{
   'PinHiveConnect.exe'=@(115200,'67307F9192097C410C4FD7DA634F0C1D1A6D62855377025BE05FD97453026EAF')
   'observer.cjs'=@(188694,'D268B20D1C59BBDE946C7C7657631C07F2AB8DBF103ED5909DB3C6BA4DA74D78')
   'website.cjs'=@(850977,'A958BB249B64C86DDBB0A4F3B6238F872E2D4473788AFA5BAB6A6D8D46DCA9C9')
   'runtime/node.exe'=@(99943752,'0F5ADBD4CE3862A1E2105A32F0EEEF8343CE57292547CA2E41B2F82FFB86DC73')
   'notices/Node-LICENSE.txt'=@(159309,'CBC91DBA25C546898544155E1C0FCE897F00E3F1DF0AFC795B8DA891D38F92D9')
   'notices/PinHive-LICENSE.txt'=@(1070,'2BDA8CD6128F8C491A11BA8192E5820814036D5C491806362976E2421C957AC2')
   'notices/Vendor-LICENSES.txt'=@(11239,'6D24EEB4FEEC1D676BC65BB8EC1ACB7368EE5B8DD9DB516F592B36DF90B72A1D')
   'notices/ATTRIBUTION.txt'=@(1490,'546A8726C4D254A62367ED806DE76A3152082642C6B44DA5FCF7282A547E841A')
  }
  $candidate = 'C:\Program Files\PinHiveGateB\67307f9192097c41'
  if ($candidate -notmatch '^[A-Za-z]:\\') { throw 'Use a local absolute path' }
  if ($PSVersionTable.PSVersion.Major -lt 7) {throw 'Use PowerShell 7'}
  if ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($candidate)).DriveType -ne 'Fixed') {throw 'Not a fixed local volume'}
  $trusted=@('S-1-5-18','S-1-5-32-544','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')
  $replace=[Security.AccessControl.FileSystemRights]'Delete,DeleteSubdirectoriesAndFiles,ChangePermissions,TakeOwnership'
  $write=$replace -bor [Security.AccessControl.FileSystemRights]'Write'
  function Measure-PayloadPermissions($item,$mask) {
   $acl=Get-Acl -LiteralPath $item.FullName
   $owner=$acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
   $rules=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
   $unknown=@($rules | Where-Object { $_.AccessControlType -eq 'Allow' -and -not ($_.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) -and $_.IdentityReference.Value -notin $trusted -and ($_.FileSystemRights -band $mask) })
   if (!$rules.Count -or $owner -notin $trusted -or $unknown.Count) {
     throw 'Check owner and permissions'
   }
  }
  $parent=Get-Item -LiteralPath $candidate -Force
  while ($parent) {
   if(!$parent.PSIsContainer -or $parent.LinkType -or ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Redirected path' }
   Measure-PayloadPermissions $parent $replace
   $parent=if($parent.Parent) { Get-Item -LiteralPath $parent.Parent.FullName -Force } else { $null }
  }
  foreach($folder in '.','runtime','notices') {
   $dir=Get-Item -LiteralPath (Join-Path $candidate $folder) -Force
   if(!$dir.PSIsContainer -or $dir.LinkType -or ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint)) {throw 'Unexpected directory type'}
   Measure-PayloadPermissions $dir $write
   $entries=@(Get-ChildItem -LiteralPath $dir.FullName -Force)
   $allowed=if ($folder -eq '.') { @('PinHiveConnect.exe','observer.cjs','website.cjs','runtime','notices') } else { $expected.Keys | Where-Object { $_.StartsWith("$folder/") } | ForEach-Object { $_.Split('/')[1] } }
   if(Compare-Object -CaseSensitive @($allowed) @($entries.Name)) {throw 'Directory inventory mismatch'}
   foreach ($entry in $entries) {
     if ($entry.LinkType -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) {throw 'Unexpected link'}
     Measure-PayloadPermissions $entry $write
   }
  }
  $total=0
  foreach($file in $expected.Keys) {
   $path=Join-Path $candidate $file
   $entry=Get-Item -LiteralPath $path -Force
   if($entry.PSIsContainer -or $entry.Length -ne $expected[$file][0]) {throw 'Length or type mismatch'}
   $streams=@(Get-Item -LiteralPath $path -Stream '*' -Force)
   if($streams.Count -ne 1 -or $streams[0].Stream -cne ':$DATA'){throw 'Unreviewed data stream'}
   $sha=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
   if($sha -cne $expected[$file][1]){throw 'Digest mismatch'}
   $again=Get-Item -LiteralPath $path -Force
   if($again.Length -ne $entry.Length -or $again.LastWriteTimeUtc -ne $entry.LastWriteTimeUtc -or $again.LinkType) {throw 'File changed during review'}
   $total+=$entry.Length
   "$file | $($entry.Length) | SHA-256 PASS"
  }
  if($total -ne 101271731) {throw 'Total mismatch'}
  "B PASS | 8 files | $total bytes | inventory, streams, permissions and hashes reviewed"
}
```

Expect eight SHA-256 PASS lines and B PASS for 101,271,731 bytes. An error, extra item, link, alternate file stream or unexpected permission is a hold. This is a static check, separate from trusted signing or proof of upstream origin.

**Stop here.** Record only the build, case, time, A/B/A counts and confirmation of physical isolation, profile exclusion, detached wallets and active clean protection. Seek separate operator approval for no-node startup. Repeat A and B immediately before any separately authorized start, with the same user and directory. Offline checks expire on sign-out, reconnection, any state change or delay. If approval requires reconnecting, end the session first and repeat the entire preflight offline before any authorized launch. Keep all controls in place through confirmed worker and listener shutdown. Only after the session ends may the operator restore approved connections and separately review cleanup of temporary staging and the account. Do not remove an account with data to preserve.

#### Earlier observations

**Earlier aggregate snapshot, December 13, 2026.** The documented check returned five matching processes, port 5001 occupied, 49768 and 49770 free and two of two antivirus services running. The restricted shell could not read the TCP table. The authorized read-only status check obtained these counts outside that sandbox. No service was identified, contacted or stopped. All eight original hashes and lengths matched again. This fails the no-node prerequisite. No launch was attempted. Use a fresh snapshot in the approved isolated environment.

December 13, 2026. A fresh check of the retained candidate matched the recorded lengths and SHA-256 values for all eight files (101,271,731 bytes). No unexpected entries or redirected paths. Windows reported both Bitdefender services running, no Connect process and no listeners on 49768 or 49770. **Port 5001 was occupied.** No connection or owner identification was attempted. Do not run the no-node case on this workstation in this state. An account change alone does not isolate the machine's listeners.

#### Git Bash status check

After manually quitting IPFS Desktop through its tray menu, wait for shutdown. Run this in Git Bash on the intended Windows host as a standard user. It reads process names, the local TCP listener table for all interfaces and both service states. It makes no connection, stops nothing and launches no candidate.

```bash
powershell.exe -NoLogo -NoProfile -NonInteractive -Command '
$ErrorActionPreference = "Stop"
$busy = @(Get-Process | Where-Object { $_.ProcessName -in "IPFS Desktop","ipfs-desktop","ipfs","kubo","PinHiveConnect" })
$tcp = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
$ports = @($tcp | Where-Object { $_.Port -in 5001,49768,49770 } | Select-Object -ExpandProperty Port -Unique)
$av = @(Get-Service -Name VSSERV,BDProtSrv | Where-Object Status -eq "Running")
"Matching processes: $($busy.Count) | Occupied ports: $($ports -join ",") | Running AV services: $($av.Count)/2"
if ($busy.Count -or $ports.Count -or $av.Count -ne 2) { exit 1 }
"PASS - snapshot only"
'
```

Require the PASS line, zero matching processes, no occupied ports and both services running. Stop on errors, a missing result, any conflict or an antivirus alert. Do not probe or terminate a listener. This snapshot cannot identify renamed processes, prove network isolation or verify that protection is enabled. Check the Bitdefender console and all isolation conditions separately. Repeat immediately before any later authorized start.

#### Separate approval required

1. Use an already authorized, isolated Windows x64 environment with antivirus enabled, non-admin execution, no live profile access, no attached wallet and no external connectivity. For startup only, require no Desktop or Kubo process and no listener on 5001, 49768 or 49770. Do not stop another service or reconfigure a host to meet the check. No profile provisioning, copy to another system or VM is approved here.
2. In the isolated environment use a trusted local directory. Check the actual destination immediately before launch. Use the [payload review](../DEVELOPMENT.md#payload-review-for-both-gates), compare every byte length and hash against the independent Gate A record and require no other entries, links, untrusted writers or Connect instance. Do not use a newly compiled substitute.
3. Record the prerequisite results and obtain explicit operator confirmation for the **no-node startup case only**. With PowerShell's current directory set to the verified `67307f9192097c41` candidate folder, the entire launch command is below. No arguments or credentials.

```powershell
& '.\PinHiveConnect.exe'
```

Use the first case below, then stop. Confirm the Connect process, bundled site worker and 49770 listener exit. A browser launch, 49768 grant service, Kubo request, prompt for credentials, activity record or surviving listener is unexpected in this case. The offline public website browser approval does not extend to Connect.

See the [build and launch gates](../DEVELOPMENT.md#controlled-read-only-candidate). Require a separately approved isolated Windows account and disposable Desktop profile with no path to any live repository or external peers. Verify the whole payload first. Prepare only an independently scoped synthetic read key. No wallet, real token, clipboard, command-line secret, debugger, test driver or injected input. Record only case, build, result, timing and aggregate counts. No keys, raw frames, headers, node IDs, profile paths or screenshots of entry.

### Native only

1. With no Desktop listener, launch once. Expect **Welcome**, local detection only, no identity match, key request, browser, Kubo RPC or grant. The packaged site worker starts automatically on IPv4 loopback port 49770. **Open as guest** launches a browser. Leave that and both connect actions alone. Choose tray **Exit and stop** and confirm worker and listener termination.
2. Stop there unless the operator separately approved the disposable fixture and local history writes. Require the pinned Desktop Kubo 0.43.1 image, a private peerless daemon on 127.0.0.1:5001, denied anonymous reads and the [five reviewed paths](../DEVELOPMENT.md#stage-40-shared-kubo-read-access). No route to a live profile, gateway, discovery or public network. Offline-mode stats/bw returned 400 in earlier tests. That fixture cannot establish a successful traffic measurement. No fallback to another daemon.
3. Recheck the payload and launch. Use the following cases in order. Compare aggregate counts only where independently observable on the fixture. Count Connect requests separately from Desktop activity.

| Operator action | Expected result |
|---|---|
| **Set up my node**. Check the disposable public identity independently, confirm and choose **Verify my node**. | One denied version request. No automatic retry. Settings offers **Kubo key** after proven denial only. Resources disabled. |
| Cancel key entry. Try incomplete input. Manually type the synthetic key format (`bearer:` and 64 lowercase hex digits). Check consent, then backspace. | Masked entry. Incomplete input cannot be accepted. Edit clears consent. Neither editing nor Cancel issues a request. |
| Use a deliberately incorrect synthetic key and **Use this session**. Choose **Verify again**. Repeat with the correct synthetic key. Allow 2.5 seconds between checks. | Saving alone sends nothing. Wrong key fails once with no fallback. Correct key permits version and offline identity only. Fresh identity match enables activity. No website grant. |
| **Settings → Resources**. Change warning and cancel. Reopen, choose a small decimal MB warning, enable saving and **Apply**. | Dialog actually opens after verification. Cancel preserves original values and creates no history. Apply confirms local saving. Only this step authorizes encrypted local preferences for the fixture. |
| **View node activity → Check for 60 seconds** with pinned count off. Cancel during measurement. Verify again. Wait for the 60-second start-to-start cooldown and complete a fresh check. | Cancel adds no sample. A successful check uses five proofs for version, ID, traffic twice and ID. Resources shows one additional saved check. Exact received plus sent equals combined. A measured zero is valid. Warnings are advisory. |
| **Clear key**. Verify again. In separate approved cases forget the node and use **Exit and stop**, then relaunch. | Resources is unavailable until a fresh match. Anonymous access is denied again. No credential reuse. Earlier activity is historical at most. Restart restores neither a key nor a saving grant. |
| Reverify the same fixture and reopen Resources after restart. | Confirmed warning and samples survive with saving off. Unconfirmed saves must pause saving. No keys or contribution totals in history. Stop with **Exit and stop**. |

### Separate approvals

Only after browser clearance, confirm guest access has no bridge grant. Compare the local address and codes, decline once, then authorize counts alone on a fresh comparison. Expect no disclosure on decline and no CID list, activity, credential, preservation or credit by default. Test affirmative activity sharing with a fresh completed check. Then verify again without taking a new sample and reauthorize activity within 90 seconds of that check. A retired sample must not reach the new grant. At 90 seconds retained data can only be historical. Clearing the key must end the grant. Do not copy launch links. Keep external access blocked.

Run expiration separately only with approval for the elapsed time. Confirm the eight-hour limit at use even between UI timer ticks. Expiration alone must not require forgetting a changed node. Expiry while Resources is open must prevent Apply. Actual owner mismatch still blocks reuse. Do not adjust the clock. Defer daemon replacement, key revocation, delayed-timer, clock-rollback, cross-account DPAPI, tamper, interrupted-save and cleanup cases until separately approved. A manual check cannot prove memory erasure or durable rollback resistance.

**Review rules.** Require a working positive control, the specific refusal or error, and zero unauthorized effects. A broken fixture or generic exception is inconclusive. Compare only permitted aggregate evidence. If proof of an outcome is unavailable, mark the case unverified. Retain the operator decision and independent review gates before any release.
