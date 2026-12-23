# Operates Chrome's share dialog: Entire screen, with system audio, Share. Prints what it finds.
param([int]$BrowserPid, [switch]$List)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [Windows.Automation.AutomationElement]
$byPid = [Windows.Automation.PropertyCondition]::new($A::ProcessIdProperty, $BrowserPid)
function Get-Elements { foreach ($w in $A::RootElement.FindAll('Children', $byPid)) { $w.FindAll('Descendants', [Windows.Automation.Condition]::TrueCondition) } }
function Find-Named($pattern, $types) {
  for ($i = 0; $i -lt 20; $i++) {
    $e = Get-Elements | Where-Object { $_.Current.Name -match $pattern -and $_.Current.ControlType.ProgrammaticName -match $types } | Select-Object -First 1
    if ($e) { return $e }
    Start-Sleep -Milliseconds 250
  }
  throw "not found: $pattern"
}
function Press($e) {
  $p = $null
  foreach ($k in 'SelectionItemPattern', 'TogglePattern', 'InvokePattern') {
    if ($e.TryGetCurrentPattern(("Windows.Automation.$k" -as [type])::Pattern, [ref]$p)) {
      if ($k -eq 'SelectionItemPattern') { $p.Select() } elseif ($k -eq 'TogglePattern') { if ("$($p.Current.ToggleState)" -ne 'On') { $p.Toggle() } } else { $p.Invoke() }
      Write-Output "$k -> $($e.Current.Name)"; return
    }
  }
  throw "cannot press $($e.Current.Name)"
}
$tab = Find-Named 'entire screen' 'TabItem|Tab$|Button'
Press $tab
Start-Sleep -Milliseconds 700
if ($List) { Get-Elements | Where-Object { $_.Current.Name } | ForEach-Object { "$($_.Current.ControlType.ProgrammaticName) | $($_.Current.Name)" }; }
Press (Find-Named 'system audio' 'Button|CheckBox')
Start-Sleep -Milliseconds 700
$share = Find-Named '^Share( with audio)?$' 'Button'
if (-not $share.Current.IsEnabled) {
  $tile = Find-Named '^(Entire screen|Screen 1)$' '\.Button$'
  $tile.SetFocus() # focusing a source selects it
  Start-Sleep -Milliseconds 400
  if (-not $share.Current.IsEnabled) { Press $tile; Start-Sleep -Milliseconds 400 }
}
Press $share
