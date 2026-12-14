param([ValidateSet('create','check','check-profile','append','approve','disposable','reject-check')][string]$Action)
$ErrorActionPreference = 'Stop'

# START: Qualification-only native boundary. Input travels over inherited stdin.
try {
  $inputLine = [Console]::ReadLine()
  if ($Action -in 'approve','disposable','reject-check') {
    if ($inputLine -cnotmatch '\A([a-f0-9]{64}) (bafkrei[a-z2-7]{52}|bafybei[a-z2-7]{52}) ([1-9][0-9]{0,7}) ([a-f0-9]{64}) ([0-9]{13}) ([158]|49|[1-9][0-9]{2})\z') { throw 'Invalid intent' }
    $id, $cid, $bytes, $node, $expires, $blocks = $Matches[1..6]
    $siteProfiles = @{
      'bafybeibedlkzwr4dyfgw2zd7dul6mom4zyi7p2yg7z4x2pknfvpk2ru7zu' = @(99643438, 563, 99665290, 150)
      'bafybeidzhlnovfwi5kyac5j3ct2jymylpckuf37qexeaeozmknujrepbtm' = @(24917422, 181, 24924458, 75)
      'bafybeicfeuhuf7j4zsnkdyyijvre2geu5xx7s24zrajt3o6x7c3lonj65u' = @(9972181, 104, 9976230, 60)
    }
    $site = $siteProfiles[$cid]
    $showLimits = $blocks -in '8','49' -or $null -ne $site
    if (!$site -and $blocks -ne '49' -and [int]$bytes -gt 262144) { throw 'Invalid size' }
    $summary = "One raw block, $bytes bytes."
    if ($site) {
      if ($Action -notin 'disposable','reject-check' -or [int]$bytes -ne $site[0] -or [int]$blocks -ne $site[1]) { throw 'Invalid site graph' }
      $readBytes = 3 * $site[2]
      $summary = "Generated offline website. $($site[3]) files, $blocks blocks, $bytes encoded bytes. One $($site[2])-byte CAR import."
      if ($site[1] -eq 563) {
        $summary += " Approval and reservation must finish within the countdown. One execution may then take up to 45 seconds, including up to 12 seconds for import."
      }
    } elseif ($blocks -eq '5') {
      if ($Action -ne 'disposable' -or $cid -cne 'bafybeihh4aoc3zpfu7taq546veotwj35rbbxy3ssnzjtrde7ft3g2kl4xa' -or $bytes -ne '317') { throw 'Invalid graph' }
      $summary = 'Directory with chunks.txt and note.txt. Five blocks, 317 encoded bytes.'
    } elseif ($blocks -eq '8') {
      if ($Action -notin 'disposable','reject-check' -or $cid -cne 'bafybeidhyduvzffrpyu555cqlsmmnfadj4pcaz73nikjrzkckilohnzv7y' -or $bytes -ne '6258') { throw 'Invalid nested graph' }
      $summary = 'Directory with docs/chunks.txt, docs/note.txt and index.txt. Eight blocks, 6258 encoded bytes.'
      $readBytes = 19863
    } elseif ($blocks -eq '49') {
      if ($Action -notin 'disposable','reject-check' -or $cid -cne 'bafybeiazzveujcvweazlnxbzixdt636mi74rvolly7gesw7db7ndsqh5qq' -or $bytes -ne '989562') { throw 'Invalid import graph' }
      $summary = '48 generated files, 49 blocks. One 991529-byte CAR import before recursive pinning. May be interrupted for recovery testing.'
      $readBytes = 2974587
    } elseif ($blocks -ne '1' -or !$cid.StartsWith('bafkrei')) { throw 'Unexpected root' }
    Add-Type -AssemblyName System.Windows.Forms
    $question = if ($Action -eq 'disposable') {
      'Pin this CID recursively in a disposable offline Kubo repository? The test repository will be deleted afterward.'
    } else { 'Simulate one recursive pin on this node? No live write will occur.' }
    $message = $question + [Environment]::NewLine +
      "`nCID`n$cid`n`nNode ID (SHA-256)`n$node`n`n$summary Content has not been scanned."
    if ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge [long]$expires) {
      [Console]::WriteLine('expired')
      exit 0
    }
    # A separate unowned MessageBox can be obscured by Edge or Connect.
    # Keep this decision visible and focus No. Enter never submits Yes by default.
    $dialog = [Windows.Forms.Form]::new()
    $timer = [Windows.Forms.Timer]::new()
    try {
      $dialog.Text = 'PinHive Connect - isolated pin approval'
      $dialog.StartPosition = 'CenterScreen'
      $dialog.FormBorderStyle = 'FixedDialog'
      $dialog.MaximizeBox = $false
      $dialog.MinimizeBox = $false
      $dialog.TopMost = $true
      $dialog.ShowInTaskbar = $true
      $dialog.AutoSize = $true
      $dialog.AutoSizeMode = 'GrowAndShrink'
      $dialog.Padding = [Windows.Forms.Padding]::new(16)
      $layout = [Windows.Forms.FlowLayoutPanel]::new()
      $layout.AutoSize = $true
      $layout.FlowDirection = 'TopDown'
      $layout.WrapContents = $false
      $dialog.Controls.Add($layout)
      $details = [Windows.Forms.Label]::new()
      $details.AutoSize = $true
      $details.UseMnemonic = $false
      $details.MaximumSize = [Drawing.Size]::new(600, 0)
      $details.Text = $message
      $layout.Controls.Add($details)
      if ($showLimits) {
        # Caps are local vetoes for this exact operation. They cannot expand
        # the worker reservations, change the CID or create a future grant.
        function Add-ByteLimit([string]$label, [string]$initial) {
          $row = [Windows.Forms.FlowLayoutPanel]::new()
          $row.AutoSize = $true
          $row.WrapContents = $false
          $caption = [Windows.Forms.Label]::new()
          $caption.AutoSize = $true
          $caption.Text = $label
          $row.Controls.Add($caption)
          $box = [Windows.Forms.TextBox]::new()
          $box.AccessibleName = $label
          $box.Text = $initial
          $row.Controls.Add($box)
          $layout.Controls.Add($row)
          return $box
        }
        $payloadLimit = Add-ByteLimit "Staging limit in bytes ($bytes required)" $bytes
        $readLimit = Add-ByteLimit "Three verification exports in bytes ($readBytes required)" $readBytes
        $budgetNote = [Windows.Forms.Label]::new()
        $budgetNote.AutoSize = $true
        $layout.Controls.Add($budgetNote)
        $withinLimits = {
          $payloadLimit.Text -cmatch '\A[1-9][0-9]{0,7}\z' -and [int]$payloadLimit.Text -ge [int]$bytes -and
            $readLimit.Text -cmatch '\A[1-9][0-9]{0,8}\z' -and [int]$readLimit.Text -ge $readBytes
        }
      }
      $remaining = [Windows.Forms.Label]::new()
      $remaining.AutoSize = $true
      $remaining.AccessibleName = 'Approval time remaining'
      $layout.Controls.Add($remaining)
      $buttons = [Windows.Forms.FlowLayoutPanel]::new()
      $buttons.AutoSize = $true
      $buttons.WrapContents = $false
      $layout.Controls.Add($buttons)
      $no = [Windows.Forms.Button]::new()
      $no.Text = 'No'
      $no.DialogResult = 'No'
      $buttons.Controls.Add($no)
      $yes = [Windows.Forms.Button]::new()
      $yes.Text = 'Yes'
      $yes.DialogResult = 'Yes'
      $buttons.Controls.Add($yes)
      $dialog.CancelButton = $no
      $dialog.AcceptButton = $no
      if ($showLimits) {
        $updateLimits = {
          $yes.Enabled = (& $withinLimits) -and $Action -eq 'disposable'
          $budgetNote.Text = if (& $withinLimits) { 'Application limits only. Disk use and network traffic can differ.' }
            else { 'Approval unavailable. Enter whole bytes covering both requirements.' }
        }
        $payloadLimit.Add_TextChanged($updateLimits)
        $readLimit.Add_TextChanged($updateLimits)
        & $updateLimits
        if ($Action -eq 'reject-check') {
          if (!(& $withinLimits)) { throw 'Exact limits' }
          $payloadLimit.Text = [string]([int]$bytes - 1)
          if (& $withinLimits) { throw 'Staging limit' }
          $payloadLimit.Text = $bytes
          $readLimit.Text = [string]($readBytes - 1)
          if (& $withinLimits) { throw 'Readback limit' }
        }
      }
      $tick = {
        $left = [long]$expires - [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        if ($left -le 0) { $dialog.DialogResult = 'No' }
        else { $remaining.Text = [string][Math]::Ceiling($left / 1000.0) + ' seconds left' }
      }
      $timer.Interval = 200
      $timer.Add_Tick($tick)
      if ($Action -eq 'disposable') {
        $dialog.Add_Shown({ [Console]::Error.WriteLine('shown') })
        $yes.Add_Click({ [Console]::Error.WriteLine('clicked') })
        $dialog.Add_FormClosed({ [Console]::Error.WriteLine('closed') })
      }
      $dialog.Add_Shown({ $dialog.Activate(); [void]$no.Focus(); & $tick; $timer.Start() })
      if ($Action -eq 'reject-check') {
        # Negative self-test only. This path can never return an approval ID.
        $dialog.ShowInTaskbar = $false
        $dialog.TopMost = $false
        $dialog.Opacity = 0
        $yes.Enabled = $false
        $timer.Add_Tick({ $no.PerformClick() })
      }
      $choice = $dialog.ShowDialog()
      if ($showLimits -and !(& $withinLimits)) { $choice = 'No' }
    } finally { $timer.Dispose(); $dialog.Dispose() }
    if ($Action -eq 'reject-check') {
      if ($choice -ne 'No') { throw 'Rejection failed' }
      [Console]::WriteLine('rejected')
      exit 0
    }
    if ($choice -eq 'Yes' -and [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -lt [long]$expires) {
      [Console]::WriteLine($id)
    }
    exit 0
  }

  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
  if ($Action -eq 'append') {
    if ($inputLine.Length -gt 8192 -or $inputLine -cnotmatch '\A([A-Za-z0-9+/=]+) ((?:[0-9]|1[0-5])\.intent(?:\.verified)?) ([A-Za-z0-9+/=]+)\z') { throw 'Invalid record' }
    $inputLine, $name, $encoded = $Matches[1..3]
  }
  $path = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($inputLine))
  if ($Action -eq 'create') {
    if ([IO.Directory]::Exists($path)) { throw 'Already exists' }
    $acl = New-Object Security.AccessControl.DirectorySecurity
    $acl.SetOwner($sid)
    $acl.SetAccessRuleProtection($true, $false)
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
    [void][IO.Directory]::CreateDirectory($path, $acl)
  }
  function Assert-PrivateItem($item) {
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Reparse point' }
    $acl = $item.GetAccessControl()
    $rules = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
    if ($acl.GetOwner([Security.Principal.SecurityIdentifier]) -ne $sid -or $rules.Count -ne 1 -or
        $rules[0].IdentityReference -ne $sid -or $rules[0].AccessControlType -ne 'Allow' -or
        $rules[0].FileSystemRights -ne 'FullControl') { throw 'Unexpected access' }
    if ($item -is [IO.DirectoryInfo] -and (!$acl.AreAccessRulesProtected -or
        [int]$rules[0].InheritanceFlags -ne 3 -or [int]$rules[0].PropagationFlags -ne 0)) { throw 'Missing inheritance' }
  }
  # Reopen and enumerate at each barrier. No permission result is cached.
  $checks = if ($Action -eq 'check-profile') { 4 } else { 1 }
  for ($step = 1; $step -le $checks; $step++) {
    if ($checks -gt 1 -and [Console]::ReadLine() -cne "check-$step") { throw 'Invalid check' }
    $root = [IO.DirectoryInfo]::new($path)
    Assert-PrivateItem $root
    $count = 0
    foreach ($item in $root.EnumerateFileSystemInfos()) {
      if (++$count -gt 32 -or $item -isnot [IO.FileInfo]) { throw 'Invalid contents' }
      Assert-PrivateItem $item
    }
    if ($checks -gt 1) { [Console]::WriteLine("private-$step") }
  }
  if ($Action -eq 'append') {
    $bytes = [Convert]::FromBase64String($encoded)
    if (!$bytes.Length -or $bytes.Length -gt 2048 -or $count -ge 32) { throw 'Record budget' }
    $target = [IO.Path]::Combine($root.FullName, $name)
    $file = [IO.FileStream]::new($target, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write,
      [IO.FileShare]::None, 4096, [IO.FileOptions]::WriteThrough)
    try {
      $file.Write($bytes, 0, $bytes.Length)
      $file.Flush($true)
    } finally { $file.Dispose() }
    Assert-PrivateItem ([IO.FileInfo]::new($target))
  }
  [Console]::WriteLine('private')
} catch { exit 1 }
# END: Qualification-only native boundary
