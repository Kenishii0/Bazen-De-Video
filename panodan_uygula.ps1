$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$clip = Get-Clipboard -Raw

if ([string]::IsNullOrWhiteSpace($clip)) {
    Write-Host "[HATA] Pano bos! Once sohbetten kod blogunu kopyala." -ForegroundColor Red
    exit 1
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$rootPrefix = [System.IO.Path]::GetFullPath($root).TrimEnd('\') + '\'
$invalidPathChars = [System.IO.Path]::GetInvalidPathChars()

function Resolve-SafeTarget([string]$RawPath) {
    $rel = $RawPath.Trim().Replace('/', '\')
    if ([string]::IsNullOrWhiteSpace($rel)) { return $null }
    if ([System.IO.Path]::IsPathRooted($rel)) { return $null }
    if ($rel -match '[:*?"<>|]') { return $null }
    if ($rel -match '(^|\\)\.\.(\\|$)') { return $null }
    if ($rel.IndexOfAny($invalidPathChars) -ge 0) { return $null }
    $full = [System.IO.Path]::GetFullPath((Join-Path $root $rel))
    if (-not $full.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) { return $null }
    return @{
        Full = $full
        Rel  = $full.Substring($rootPrefix.Length)
    }
}

function Get-PreferredEol([string]$RawText, [string]$RelPath) {
    if ($null -ne $RawText) {
        if ($RawText.Contains("`r`n")) { return "`r`n" }
        if ($RawText.Contains("`n")) { return "`n" }
    }
    if ($RelPath -match '\.(sh|bash)$') { return "`n" }
    return "`r`n"
}

function Count-Literal([string]$Haystack, [string]$Needle) {
    $count = 0
    $idx = 0
    while (($pos = $Haystack.IndexOf($Needle, $idx, [System.StringComparison]::Ordinal)) -ge 0) {
        $count++
        $idx = $pos + $Needle.Length
    }
    return $count
}

# --- 1) Panoyu satir satir ayristir ---
$reFile    = '^<<<BDV_FILE:\s*([^>]+?)\s*>>>$'
$rePatch   = '^<<<BDV_PATCH:\s*([^>]+?)\s*>>>$'
$reEnd     = '^<<<BDV_END>>>$'
$reFind    = '^<<<BDV_FIND>>>$'
$reReplace = '^<<<BDV_REPLACE>>>$'

$lines = $clip -split '\r?\n'
$ops = New-Object System.Collections.Generic.List[object]
$parseErrors = New-Object System.Collections.Generic.List[string]

$state = "IDLE"
$currentOp = $null
$currentHunk = $null
$lineNum = 0

foreach ($line in $lines) {
    $lineNum++
    $tagLine = $line.TrimEnd()

    switch ($state) {
        "IDLE" {
            if ($tagLine -match $reFile) {
                $currentOp = @{
                    Kind    = "FILE"
                    RawPath = $Matches[1].Trim()
                    Lines   = (New-Object System.Collections.Generic.List[string])
                    LineNum = $lineNum
                }
                $state = "IN_FILE"
            } elseif ($tagLine -match $rePatch) {
                $currentOp = @{
                    Kind    = "PATCH"
                    RawPath = $Matches[1].Trim()
                    Hunks   = (New-Object System.Collections.Generic.List[object])
                    LineNum = $lineNum
                }
                $state = "IN_PATCH_EXPECT_FIND"
            } elseif ($tagLine -match $reEnd -or $tagLine -match $reFind -or $tagLine -match $reReplace) {
                $parseErrors.Add("Satir ${lineNum}: Blok disinda beklenmeyen etiket ($tagLine).")
            }
        }
        "IN_FILE" {
            if ($tagLine -match $reEnd) {
                $ops.Add($currentOp)
                $currentOp = $null
                $state = "IDLE"
            } elseif ($tagLine -match $reFile -or $tagLine -match $rePatch) {
                $parseErrors.Add("Satir ${lineNum}: $($currentOp.RawPath) blogu <<<BDV_END>>> ile kapanmamis.")
                break
            } else {
                $currentOp.Lines.Add($line)
            }
        }
        "IN_PATCH_EXPECT_FIND" {
            if ($tagLine -match $reFind) {
                $currentHunk = @{
                    Find    = (New-Object System.Collections.Generic.List[string])
                    Replace = (New-Object System.Collections.Generic.List[string])
                }
                $state = "IN_PATCH_FIND"
            } elseif ($tagLine -match $reEnd) {
                if ($currentOp.Hunks.Count -eq 0) {
                    $parseErrors.Add("Satir ${lineNum}: $($currentOp.RawPath) yama blogunda hic <<<BDV_FIND>>> yok.")
                } else {
                    $ops.Add($currentOp)
                }
                $currentOp = $null
                $state = "IDLE"
            } elseif (-not [string]::IsNullOrWhiteSpace($tagLine)) {
                $parseErrors.Add("Satir ${lineNum}: Yama blogunda <<<BDV_FIND>>> veya <<<BDV_END>>> bekleniyordu.")
                break
            }
        }
        "IN_PATCH_FIND" {
            if ($tagLine -match $reReplace) {
                if ($currentHunk.Find.Count -eq 0) {
                    $parseErrors.Add("Satir ${lineNum}: $($currentOp.RawPath) icin <<<BDV_FIND>>> blogu bos olamaz.")
                    break
                }
                $state = "IN_PATCH_REPLACE"
            } elseif ($tagLine -match $reEnd -or $tagLine -match $reFind -or $tagLine -match $reFile -or $tagLine -match $rePatch) {
                $parseErrors.Add("Satir ${lineNum}: $($currentOp.RawPath) icin <<<BDV_REPLACE>>> eksik.")
                break
            } else {
                $currentHunk.Find.Add($line)
            }
        }
        "IN_PATCH_REPLACE" {
            if ($tagLine -match $reFind) {
                $currentOp.Hunks.Add($currentHunk)
                $currentHunk = @{
                    Find    = (New-Object System.Collections.Generic.List[string])
                    Replace = (New-Object System.Collections.Generic.List[string])
                }
                $state = "IN_PATCH_FIND"
            } elseif ($tagLine -match $reEnd) {
                $currentOp.Hunks.Add($currentHunk)
                $ops.Add($currentOp)
                $currentHunk = $null
                $currentOp = $null
                $state = "IDLE"
            } elseif ($tagLine -match $reFile -or $tagLine -match $rePatch) {
                $parseErrors.Add("Satir ${lineNum}: $($currentOp.RawPath) yama blogu <<<BDV_END>>> ile kapanmamis.")
                break
            } else {
                $currentHunk.Replace.Add($line)
            }
        }
    }

    if ($parseErrors.Count -gt 0) { break }
}

if ($parseErrors.Count -eq 0 -and $state -ne "IDLE") {
    $parseErrors.Add("Pano icerigi eksik/kesilmis: $($currentOp.RawPath) blogu kapanmamis (<<<BDV_END>>> bulunamadi).")
}

if ($parseErrors.Count -gt 0) {
    foreach ($err in $parseErrors) {
        Write-Host "[HATA] $err" -ForegroundColor Red
    }
    Write-Host "[IPTAL] Hicbir dosya degistirilmedi." -ForegroundColor Yellow
    exit 1
}

if ($ops.Count -eq 0) {
    Write-Host "[HATA] Panoda <<<BDV_FILE:...>>> veya <<<BDV_PATCH:...>>> blogu bulunamadi." -ForegroundColor Red
    exit 1
}

# --- 2) Disk yazmadan once tum islemleri bellekte dogrula ---
$virtual = @{}
$orderedKeys = New-Object System.Collections.Generic.List[string]
$valErrors = New-Object System.Collections.Generic.List[string]

foreach ($op in $ops) {
    $resolved = Resolve-SafeTarget $op.RawPath
    if ($null -eq $resolved) {
        $valErrors.Add("Guvensiz veya gecersiz yol: $($op.RawPath)")
        continue
    }

    $full = $resolved.Full
    $rel = $resolved.Rel
    $key = $full.ToLowerInvariant()

    if (-not $virtual.ContainsKey($key)) {
        $existed = Test-Path -LiteralPath $full
        $rawExisting = $null
        if ($existed) {
            $rawExisting = [System.IO.File]::ReadAllText($full, $utf8NoBom).TrimStart([char]0xFEFF)
        }
        $eol = Get-PreferredEol $rawExisting $rel
        $normExisting = if ($null -ne $rawExisting) { $rawExisting.Replace("`r`n", "`n").Replace("`r", "`n") } else { $null }
        $virtual[$key] = @{
            Full      = $full
            Rel       = $rel
            Existed   = $existed
            Eol       = $eol
            NormText  = $normExisting
            FileCount = 0
            HunkCount = 0
        }
        $orderedKeys.Add($key)
    }

    $entry = $virtual[$key]
    if ($op.Kind -eq "FILE") {
        $entry.NormText = ($op.Lines -join "`n")
        $entry.FileCount++
    } else {
        if ($null -eq $entry.NormText) {
            $valErrors.Add("Yama hedefi bulunamadi: $rel")
            continue
        }
        $hIdx = 0
        foreach ($h in $op.Hunks) {
            $hIdx++
            $findNorm = ($h.Find -join "`n")
            $repNorm = ($h.Replace -join "`n")
            if ($findNorm.Length -eq 0) {
                $valErrors.Add("$rel (yama #$hIdx): FIND blogu bos olamaz.")
                continue
            }
            $cnt = Count-Literal $entry.NormText $findNorm
            if ($cnt -eq 0) {
                $preview = $h.Find[0].Trim()
                if ($preview.Length -gt 60) { $preview = $preview.Substring(0, 60) + "..." }
                $valErrors.Add("$rel (yama #$hIdx): FIND blogu bulunamadi. (ilk satir: $preview)")
                continue
            }
            if ($cnt -gt 1) {
                $preview = $h.Find[0].Trim()
                if ($preview.Length -gt 60) { $preview = $preview.Substring(0, 60) + "..." }
                $valErrors.Add("$rel (yama #$hIdx): FIND blogu $cnt kez bulundu (tekil olmali). (ilk satir: $preview)")
                continue
            }
            $pos = $entry.NormText.IndexOf($findNorm, [System.StringComparison]::Ordinal)
            $entry.NormText = $entry.NormText.Substring(0, $pos) + $repNorm + $entry.NormText.Substring($pos + $findNorm.Length)
            $entry.HunkCount++
        }
    }
}

if ($valErrors.Count -gt 0) {
    foreach ($err in $valErrors) {
        Write-Host "[HATA] $err" -ForegroundColor Red
    }
    Write-Host "[IPTAL] Dogrulama basarisiz oldu, hicbir dosya degistirilmedi." -ForegroundColor Yellow
    exit 1
}

# --- 3) Yedek al ve diske yaz ---
$stamp = Get-Date -Format "yyyyMMdd_HHmmss"
$backupRoot = Join-Path $root "_yedek\$stamp"
$backedUpCount = 0
$writtenFiles = 0
$patchedFiles = 0
$extChanged = $false
$rustChanged = $false
$jsonKeys = New-Object System.Collections.Generic.List[string]

foreach ($key in $orderedKeys) {
    $entry = $virtual[$key]
    $full = $entry.Full
    $rel = $entry.Rel

    if ($entry.Existed) {
        $backupPath = Join-Path $backupRoot $rel
        $backupDir = Split-Path -Parent $backupPath
        if (-not (Test-Path -LiteralPath $backupDir)) {
            New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
        }
        Copy-Item -LiteralPath $full -Destination $backupPath -Force
        $backedUpCount++
    }

    $targetDir = Split-Path -Parent $full
    if (-not (Test-Path -LiteralPath $targetDir)) {
        New-Item -ItemType Directory -Path $targetDir -Force | Out-Null
    }

    $outText = if ($entry.Eol -eq "`r`n") { $entry.NormText.Replace("`n", "`r`n") } else { $entry.NormText }
    [System.IO.File]::WriteAllText($full, $outText, $utf8NoBom)

    if ($entry.FileCount -gt 0 -and $entry.HunkCount -gt 0) {
        Write-Host "[YAZ+YAMA] $rel ($($entry.HunkCount) yama)" -ForegroundColor Green
        $writtenFiles++
    } elseif ($entry.FileCount -gt 0) {
        Write-Host "[YAZILDI] $rel" -ForegroundColor Green
        $writtenFiles++
    } else {
        Write-Host "[YAMALANDI] $rel ($($entry.HunkCount) yama)" -ForegroundColor Green
        $patchedFiles++
    }

    if ($rel.StartsWith("extension\", [System.StringComparison]::OrdinalIgnoreCase)) {
        $extChanged = $true
    }
    $fileName = [System.IO.Path]::GetFileName($rel)
    if ($fileName -ieq "Cargo.toml" -or $fileName -ieq "Cargo.lock" -or $fileName -match '\.rs$') {
        $rustChanged = $true
    }
    if ($fileName -match '\.json$') {
        $jsonKeys.Add($key)
    }
}

foreach ($jKey in $jsonKeys) {
    $entry = $virtual[$jKey]
    try {
        $null = $entry.NormText | ConvertFrom-Json
    } catch {
        Write-Host "[UYARI] JSON sozdizimi kontrol edilmeli: $($entry.Rel) -> $($_.Exception.Message)" -ForegroundColor Yellow
    }
}

$backupInfo = if ($backedUpCount -gt 0) { "_yedek\$stamp" } else { "(yeni dosya)" }
Write-Host ""
Write-Host "Tamamlandi! Tam yazilan: $writtenFiles | Yamalanan: $patchedFiles | Yedek: $backupInfo" -ForegroundColor Cyan

$extDest = Join-Path $env:USERPROFILE "Downloads\BazenDeVideo-Eklenti"
if ($extChanged -and (Test-Path -LiteralPath $extDest)) {
    Copy-Item -Path (Join-Path $root "extension\*") -Destination $extDest -Recurse -Force
    Write-Host "[SENKRON] Eklenti Indirilenler\BazenDeVideo-Eklenti klasorune kopyalandi." -ForegroundColor Yellow
}

$cargoCheckOk = $true
if ($rustChanged) {
    $cargoDir = $null
    if (Test-Path -LiteralPath (Join-Path $root "Cargo.toml")) {
        $cargoDir = $root
    } elseif (Test-Path -LiteralPath (Join-Path $root "src-tauri\Cargo.toml")) {
        $cargoDir = Join-Path $root "src-tauri"
    }

    if ($cargoDir -and (Get-Command cargo -ErrorAction SilentlyContinue)) {
        Write-Host ""
        Write-Host "[KONTROL] cargo check calistiriliyor ($cargoDir)..." -ForegroundColor Cyan
        $prevEap = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        Push-Location $cargoDir
        try {
            & cargo check
            $exitCode = $LASTEXITCODE
        } finally {
            Pop-Location
            $ErrorActionPreference = $prevEap
        }
        if ($exitCode -ne 0) {
            $cargoCheckOk = $false
            Write-Host "[HATA] cargo check basarisiz oldu (kod: $exitCode). Yedek: $backupInfo" -ForegroundColor Red
        } else {
            Write-Host "[TAMAM] cargo check hatasiz gecti." -ForegroundColor Green
        }
    }
}

if (-not $cargoCheckOk) {
    Write-Host "[BILGI] Derleme hatasi oldugu icin yayinla.bat sorusu atlandi." -ForegroundColor Yellow
    exit 1
}

$runBuild = Read-Host "yayinla.bat calistirilsin mi? (E/H)"
if ($runBuild -match '^[Ee]$' -and (Test-Path -LiteralPath (Join-Path $root "yayinla.bat"))) {
    Start-Process -FilePath (Join-Path $root "yayinla.bat") -WorkingDirectory $root
}
