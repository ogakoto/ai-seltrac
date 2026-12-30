$va = 'c:\Users\Timo\.cursor\projects\e-Workspace-Github-ai-seltrac\attachments\05294f6a-93c4-4e9c-bf5d-67b96aae21ec\TML_Vertical_Alignment.csv'
$ha = 'e:\Workspace\Github\ai-seltrac\poc\tml-track-sim\src\data\tml_alignment.csv'

$vaLines = Get-Content -LiteralPath $va
$header = $vaLines[0]
Write-Host '=== VA HEADER ==='
Write-Host $header
Write-Host ("VA total data rows: " + ($vaLines.Count - 1))

$alignCounts = @{}
$typeCounts = @{}
$alignTypes = @{}
$radiusByType = @{}
$kByType = @{}
$calcKByType = @{}
$gradeOnTypes = @{}
$gradeClass = @{ blank = 0; zero = 0; abs_lt_0_05 = 0; abs_0_05_to_1 = 0; abs_gt_1 = 0; nonnumeric = 0 }
$eqnRows = New-Object System.Collections.Generic.List[string]
$seqAnomalies = New-Object System.Collections.Generic.List[string]
$prefixByAlign = @{}
$alignOrder = New-Object System.Collections.Generic.List[string]
$tripletIssues = New-Object System.Collections.Generic.List[string]

$prevAlign = $null
$prevType = $null
$pvcOpen = $false
$expect = 'any'  # after PVC expect PVI, after PVI expect PVT

function Ensure-Map([hashtable]$map, [string]$key) {
  if (-not $map.ContainsKey($key)) { $map[$key] = @{ filled = 0; empty = 0 } }
}

foreach ($line in $vaLines[1..($vaLines.Count - 1)]) {
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  $p = $line.Split(',')
  $an = $p[1]
  $pt = $p[2]
  $pref = $p[3]
  $grade = if ($p.Length -gt 9) { $p[9].Trim() } else { '' }
  $k = if ($p.Length -gt 10) { $p[10].Trim() } else { '' }
  $ck = if ($p.Length -gt 11) { $p[11].Trim() } else { '' }
  $rad = if ($p.Length -gt 12) { $p[12].Trim() } else { '' }

  if (-not $alignCounts.ContainsKey($an)) {
    $alignCounts[$an] = 0
    $alignOrder.Add($an)
  }
  $alignCounts[$an]++

  if (-not $typeCounts.ContainsKey($pt)) { $typeCounts[$pt] = 0 }
  $typeCounts[$pt]++

  if (-not $alignTypes.ContainsKey($an)) { $alignTypes[$an] = @{} }
  if (-not $alignTypes[$an].ContainsKey($pt)) { $alignTypes[$an][$pt] = 0 }
  $alignTypes[$an][$pt]++

  if (-not $prefixByAlign.ContainsKey($an)) { $prefixByAlign[$an] = @{} }
  if ($pref) {
    if (-not $prefixByAlign[$an].ContainsKey($pref)) { $prefixByAlign[$an][$pref] = 0 }
    $prefixByAlign[$an][$pref]++
  }

  Ensure-Map $radiusByType $pt
  if ($rad) { $radiusByType[$pt].filled++ } else { $radiusByType[$pt].empty++ }
  Ensure-Map $kByType $pt
  if ($k) { $kByType[$pt].filled++ } else { $kByType[$pt].empty++ }
  Ensure-Map $calcKByType $pt
  if ($ck) { $calcKByType[$pt].filled++ } else { $calcKByType[$pt].empty++ }
  Ensure-Map $gradeOnTypes $pt
  if ($grade) { $gradeOnTypes[$pt].filled++ } else { $gradeOnTypes[$pt].empty++ }

  if ($grade) {
    $n = 0.0
    if (-not [double]::TryParse($grade, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$n)) {
      $gradeClass.nonnumeric++
    } else {
      $a = [math]::Abs($n)
      if ($a -eq 0) { $gradeClass.zero++ }
      elseif ($a -lt 0.05) { $gradeClass.abs_lt_0_05++ }
      elseif ($a -le 1) { $gradeClass.abs_0_05_to_1++ }
      else { $gradeClass.abs_gt_1++ }
    }
  } else {
    $gradeClass.blank++
  }

  if ($pt -match 'EQN') {
    $eqnRows.Add("$an|$pt|prefix=$pref")
  }

  if ($an -ne $prevAlign) {
    if ($pvcOpen -and $prevAlign) {
      $seqAnomalies.Add("ALIGN_END_OPEN_CURVE|$prevAlign|last=$prevType")
    }
    $pvcOpen = $false
    $expect = 'any'
    $prevAlign = $an
    $prevType = $null
  }

  if ($pt -eq 'PVC') {
    if ($pvcOpen) { $seqAnomalies.Add("PVC_WHILE_OPEN|$an|prev=$prevType") }
    if ($expect -eq 'PVI' -or $expect -eq 'PVT') {
      $seqAnomalies.Add("PVC_UNEXPECTED_EXPECT_$expect|$an|prev=$prevType")
    }
    $pvcOpen = $true
    $expect = 'PVI'
  }
  elseif ($pt -eq 'PVI') {
    if ($expect -ne 'PVI') { $seqAnomalies.Add("PVI_UNEXPECTED_EXPECT_$expect|$an|prev=$prevType") }
    $expect = 'PVT'
  }
  elseif ($pt -eq 'PVT') {
    if ($expect -ne 'PVT') { $seqAnomalies.Add("PVT_UNEXPECTED_EXPECT_$expect|$an|prev=$prevType") }
    $pvcOpen = $false
    $expect = 'any'
  }
  elseif ($pt -eq 'POB' -or $pt -eq 'POE') {
    if ($pvcOpen) { $seqAnomalies.Add("PO_INSIDE_OPEN_CURVE|$an|$pt|prev=$prevType") }
  }
  elseif ($pt -match 'EQN') {
    if ($pvcOpen) { $seqAnomalies.Add("EQN_INSIDE_OPEN_CURVE|$an|$pt|prev=$prevType") }
  }

  $prevType = $pt
}
if ($pvcOpen) { $seqAnomalies.Add("FILE_END_OPEN_CURVE|$prevAlign|last=$prevType") }

Write-Host ''
Write-Host '=== VA POINT TYPES ==='
$typeCounts.GetEnumerator() | Sort-Object Name | ForEach-Object { Write-Host ("$($_.Key): $($_.Value)") }

Write-Host ''
Write-Host '=== VA ALIGNMENTS (row counts, file order) ==='
foreach ($a in $alignOrder) { Write-Host ("$a : $($alignCounts[$a])") }

Write-Host ''
Write-Host '=== VA ALIGN TYPE BREAKDOWN ==='
foreach ($a in $alignOrder) {
  $parts = @($alignTypes[$a].GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Key)=$($_.Value)" }) -join ', '
  Write-Host ("$a : $parts")
}

Write-Host ''
Write-Host '=== RADIUS by point type (filled/empty) ==='
foreach ($t in ($radiusByType.Keys | Sort-Object)) {
  Write-Host ("$t : filled=$($radiusByType[$t].filled) empty=$($radiusByType[$t].empty)")
}
Write-Host '=== K-Value by point type ==='
foreach ($t in ($kByType.Keys | Sort-Object)) {
  Write-Host ("$t : filled=$($kByType[$t].filled) empty=$($kByType[$t].empty)")
}
Write-Host '=== Calculated K-Value by point type ==='
foreach ($t in ($calcKByType.Keys | Sort-Object)) {
  Write-Host ("$t : filled=$($calcKByType[$t].filled) empty=$($calcKByType[$t].empty)")
}

Write-Host ''
Write-Host '=== GRADE magnitude classes (no values) ==='
$gradeClass.GetEnumerator() | Sort-Object Name | ForEach-Object { Write-Host ("$($_.Key): $($_.Value)") }
Write-Host 'Grade filled by type:'
foreach ($t in ($gradeOnTypes.Keys | Sort-Object)) {
  Write-Host ("$t : filled=$($gradeOnTypes[$t].filled) empty=$($gradeOnTypes[$t].empty)")
}

Write-Host ''
Write-Host '=== EQN in VA ==='
Write-Host ("count: " + $eqnRows.Count)
$eqnByType = $eqnRows | ForEach-Object { ($_ -split '\|')[1] } | Group-Object | Sort-Object Name
foreach ($g in $eqnByType) { Write-Host ("$($g.Name): $($g.Count)") }
$eqnByAlign = $eqnRows | ForEach-Object { ($_ -split '\|')[0] } | Group-Object | Sort-Object Name
Write-Host 'EQN rows by alignment:'
foreach ($g in $eqnByAlign) { Write-Host ("$($g.Name): $($g.Count)") }
Write-Host 'EQN sample labels (no chainage):'
$eqnRows | Select-Object -First 30 | ForEach-Object { Write-Host $_ }

Write-Host ''
Write-Host '=== SEQ ANOMALIES ==='
Write-Host ("count: " + $seqAnomalies.Count)
$seqAnomalies | Group-Object | Sort-Object Count -Descending | ForEach-Object {
  Write-Host ("$($_.Count) x pattern-like: $($_.Name)")
}

Write-Host ''
Write-Host '=== PREFIXES BY ALIGN ==='
foreach ($a in $alignOrder) {
  $parts = @($prefixByAlign[$a].GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Key)=$($_.Value)" }) -join ', '
  Write-Host ("$a : $parts")
}

# PVC/PVI/PVT balance per alignment
Write-Host ''
Write-Host '=== PVC/PVI/PVT BALANCE ==='
foreach ($a in $alignOrder) {
  $pvc = if ($alignTypes[$a].ContainsKey('PVC')) { $alignTypes[$a]['PVC'] } else { 0 }
  $pvi = if ($alignTypes[$a].ContainsKey('PVI')) { $alignTypes[$a]['PVI'] } else { 0 }
  $pvt = if ($alignTypes[$a].ContainsKey('PVT')) { $alignTypes[$a]['PVT'] } else { 0 }
  $bal = if ($pvc -eq $pvi -and $pvi -eq $pvt) { 'OK' } else { 'IMBALANCE' }
  Write-Host ("$a : PVC=$pvc PVI=$pvi PVT=$pvt $bal")
}

# Horizontal name join analysis (names only)
Write-Host ''
Write-Host '=== HA NAMES vs VA NAMES ==='
$haLines = Get-Content -LiteralPath $ha
$haAligns = @{}
$haTypes = @{}
$haEqn = New-Object System.Collections.Generic.List[string]
foreach ($line in $haLines[1..($haLines.Count - 1)]) {
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  $p = $line.Split(',')
  $an = $p[1]
  $pt = $p[2]
  if (-not $haAligns.ContainsKey($an)) { $haAligns[$an] = 0 }
  $haAligns[$an]++
  if (-not $haTypes.ContainsKey($pt)) { $haTypes[$pt] = 0 }
  $haTypes[$pt]++
  if ($pt -match 'EQN') { $haEqn.Add("$an|$pt") }
}
Write-Host ("HA header: " + $haLines[0])
Write-Host ("HA alignments: " + $haAligns.Count)
Write-Host ("VA alignments: " + $alignCounts.Count)

$vaNames = @($alignCounts.Keys)
$haNames = @($haAligns.Keys)
$both = $vaNames | Where-Object { $haAligns.ContainsKey($_) } | Sort-Object
$vaOnly = $vaNames | Where-Object { -not $haAligns.ContainsKey($_) } | Sort-Object
$haOnlySample = $haNames | Where-Object { -not $alignCounts.ContainsKey($_) } | Sort-Object

Write-Host ("Exact name matches: " + @($both).Count)
Write-Host 'Matched names:'
$both | ForEach-Object { Write-Host $_ }
Write-Host ("VA-only names: " + @($vaOnly).Count)
$vaOnly | ForEach-Object { Write-Host $_ }
Write-Host ("HA-only count: " + @($haOnlySample).Count)
Write-Host 'HA-only sample (first 40):'
$haOnlySample | Select-Object -First 40 | ForEach-Object { Write-Host $_ }

# fuzzy: case / underscore variants
Write-Host ''
Write-Host '=== NAME NORMALIZE CHECK ==='
$haNorm = @{}
foreach ($n in $haNames) { $haNorm[$n.ToUpperInvariant()] = $n }
foreach ($n in $vaOnly) {
  $u = $n.ToUpperInvariant()
  if ($haNorm.ContainsKey($u)) {
    Write-Host ("CASE_MATCH VA=$n HA=$($haNorm[$u])")
  }
}

Write-Host ''
Write-Host '=== HA EQN ==='
Write-Host ("HA EQN rows: " + $haEqn.Count)
$haEqn | ForEach-Object { ($_ -split '\|')[1] } | Group-Object | Sort-Object Name | ForEach-Object {
  Write-Host ("$($_.Name): $($_.Count)")
}
Write-Host 'HA EQN by align (counts):'
$haEqn | ForEach-Object { ($_ -split '\|')[0] } | Group-Object | Sort-Object Name | ForEach-Object {
  Write-Host ("$($_.Name): $($_.Count)")
}

Write-Host ''
Write-Host '=== HA POINT TYPES (for compare) ==='
$haTypes.GetEnumerator() | Sort-Object Name | ForEach-Object { Write-Host ("$($_.Key): $($_.Value)") }
