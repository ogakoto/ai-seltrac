$va = 'c:\Users\Timo\.cursor\projects\e-Workspace-Github-ai-seltrac\attachments\05294f6a-93c4-4e9c-bf5d-67b96aae21ec\TML_Vertical_Alignment.csv'
$ha = 'e:\Workspace\Github\ai-seltrac\poc\tml-track-sim\src\data\tml_alignment.csv'

function Get-EqnPrefixSeq([string]$path, [string]$alignFilter) {
  $lines = Get-Content -LiteralPath $path
  $seqs = @{}
  foreach ($line in $lines[1..($lines.Count - 1)]) {
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    $p = $line.Split(',')
    $an = $p[1]; $pt = $p[2]; $pref = $p[3]
    if ($alignFilter -and $an -ne $alignFilter) { continue }
    if ($pt -ne 'EQNBK' -and $pt -ne 'EQNAHD') { continue }
    if (-not $seqs.ContainsKey($an)) { $seqs[$an] = New-Object System.Collections.Generic.List[string] }
    $seqs[$an].Add("$pt->$pref")
  }
  return $seqs
}

Write-Host '=== EQN PREFIX SEQUENCE COMPARE (structural tokens only) ==='
foreach ($align in @('TML_Up', 'TML_Down')) {
  $vaSeq = (Get-EqnPrefixSeq $va $align)[$align]
  $haSeq = (Get-EqnPrefixSeq $ha $align)[$align]
  Write-Host ""
  Write-Host "--- $align ---"
  Write-Host ("VA EQN events: " + $vaSeq.Count)
  Write-Host ("HA EQN events: " + $haSeq.Count)
  $sameLen = $vaSeq.Count -eq $haSeq.Count
  Write-Host ("Same event count: " + $sameLen)
  $mismatches = 0
  $n = [math]::Min($vaSeq.Count, $haSeq.Count)
  for ($i = 0; $i -lt $n; $i++) {
    if ($vaSeq[$i] -ne $haSeq[$i]) {
      $mismatches++
      if ($mismatches -le 12) {
        Write-Host ("DIFF@$i VA=$($vaSeq[$i]) HA=$($haSeq[$i])")
      }
    }
  }
  Write-Host ("Token mismatches: " + $mismatches)
  Write-Host 'VA sequence:'
  Write-Host (($vaSeq | ForEach-Object { $_ }) -join ' | ')
  Write-Host 'HA sequence:'
  Write-Host (($haSeq | ForEach-Object { $_ }) -join ' | ')
}

# Characterize orphan PVI / mid-curve EQN without numbers
Write-Host ''
Write-Host '=== LOCAL WINDOW AROUND ANOMALIES (types only) ==='
$lines = Get-Content -LiteralPath $va
$rows = @()
foreach ($line in $lines[1..($lines.Count - 1)]) {
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  $p = $line.Split(',')
  $rows += [pscustomobject]@{ Align = $p[1]; Type = $p[2]; Pref = $p[3] }
}

for ($i = 0; $i -lt $rows.Count; $i++) {
  $r = $rows[$i]
  $flag = $false
  $why = ''
  # orphan-ish: PVI not preceded by PVC
  if ($r.Type -eq 'PVI' -and ($i -eq 0 -or $rows[$i - 1].Type -ne 'PVC' -or $rows[$i - 1].Align -ne $r.Align)) {
    $flag = $true; $why = 'PVI_not_after_PVC'
  }
  # PVT not after PVI
  if ($r.Type -eq 'PVT' -and ($i -eq 0 -or $rows[$i - 1].Type -ne 'PVI' -or $rows[$i - 1].Align -ne $r.Align)) {
    $flag = $true; $why = 'PVT_not_after_PVI'
  }
  # EQN after PVI (open vertical curve)
  if (($r.Type -eq 'EQNBK' -or $r.Type -eq 'EQNAHD') -and $i -gt 0 -and $rows[$i - 1].Align -eq $r.Align -and $rows[$i - 1].Type -eq 'PVI') {
    $flag = $true; $why = 'EQN_after_PVI'
  }
  # PVC after PVI (missing PVT)
  if ($r.Type -eq 'PVC' -and $i -gt 0 -and $rows[$i - 1].Align -eq $r.Align -and $rows[$i - 1].Type -eq 'PVI') {
    $flag = $true; $why = 'PVC_after_PVI_no_PVT'
  }

  if ($flag) {
    $from = [math]::Max(0, $i - 3)
    $to = [math]::Min($rows.Count - 1, $i + 3)
    $win = @()
    for ($j = $from; $j -le $to; $j++) {
      $mark = if ($j -eq $i) { '*' } else { '' }
      $win += "$mark$($rows[$j].Type)"
    }
    Write-Host ("$($r.Align) @$why window: " + ($win -join ' '))
  }
}

# Count how many PVI have neither Radius nor K nor CalcK (should be 0 from prior)
Write-Host ''
Write-Host '=== PVI CURVE PARAM COVERAGE ==='
$pviR = 0; $pviK = 0; $pviCK = 0; $pviAny = 0; $pviNone = 0; $pviTotal = 0
foreach ($line in $lines[1..($lines.Count - 1)]) {
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  $p = $line.Split(',')
  if ($p[2] -ne 'PVI') { continue }
  $pviTotal++
  $k = if ($p.Length -gt 10) { $p[10].Trim() } else { '' }
  $ck = if ($p.Length -gt 11) { $p[11].Trim() } else { '' }
  $rad = if ($p.Length -gt 12) { $p[12].Trim() } else { '' }
  if ($rad) { $pviR++ }
  if ($k) { $pviK++ }
  if ($ck) { $pviCK++ }
  if ($rad -or $k -or $ck) { $pviAny++ } else { $pviNone++ }
}
Write-Host "PVI total=$pviTotal withRadius=$pviR withK=$pviK withCalcK=$pviCK withAnyParam=$pviAny withNone=$pviNone"

# Grade presence pattern on PVC vs PVT vs PVI
Write-Host ''
Write-Host '=== BEGIN/END MARKERS PER ALIGN ==='
foreach ($a in @('TML_Up', 'TML_Down')) {
  $types = ($rows | Where-Object { $_.Align -eq $a } | Select-Object -ExpandProperty Type)
  Write-Host ("$a first3: " + (($types | Select-Object -First 3) -join ','))
  Write-Host ("$a last3: " + (($types | Select-Object -Last 3) -join ','))
}
