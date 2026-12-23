$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$clip = Get-Clipboard -Raw

if ([string]::IsNullOrWhiteSpace($clip)) {
    Write-Host "[HATA] Pano bos! Once sohbetten kod blogunu kopyala." -ForegroundColor Red
    exit 1
}

$pattern = '(?s)<<<BDV_FILE:\s*([^\r\n>]+?)\s*>>>\r?\n(.*?)(?:\r?\n)?<<<BDV_END>>>'
$matchesList = [regex]::Matches($clip, $pattern)

if ($matchesList.Count -eq 0) {
    Write-Host "[HATA] Panoda <<<BDV_FILE:...>>> blogu bulunamadi." -ForegroundColor Red
    exit 1
}

$stamp = Get-Date -Format "yyyyMMdd_HHmmss"
$backupRoot = Join-Path $root "_yedek\$stamp"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$rootPrefix = [System.IO.Path]::GetFullPath($root).TrimEnd('\') + '\'
$written = 0
$extChanged = $false

foreach ($m in $matchesList) {
    $relRaw = $m.Groups[1].Value.Trim().Replace('/', '\')
    if ([System.IO.Path]::IsPathRooted($relRaw) -or $relRaw -match '(^|\\)\.\.(\\|$)') {
        Write-Host "[ATLANDI] Guvensiz yol: $relRaw" -ForegroundColor Yellow
        continue
    }

    $content = $m.Groups[2].Value
    $targetPath = [System.IO.Path]::GetFullPath((Join-Path $root $relRaw))
    if (-not $targetPath.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        Write-Host "[ATLANDI] Proje disi yol: $relRaw" -ForegroundColor Yellow
        continue
    }

    if (Test-Path -LiteralPath $targetPath) {
        $backupPath = Join-Path $backupRoot $relRaw
        $backupDir = Split-Path -Parent $backupPath
        if (-not (Test-Path -LiteralPath $backupDir)) {
            New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
        }
        Copy-Item -LiteralPath $targetPath -Destination $backupPath -Force
    }

    $targetDir = Split-Path -Parent $targetPath
    if (-not (Test-Path -LiteralPath $targetDir)) {
        New-Item -ItemType Directory -Path $targetDir -Force | Out-Null
    }

    [System.IO.File]::WriteAllText($targetPath, $content, $utf8NoBom)
    Write-Host "[YAZILDI] $relRaw" -ForegroundColor Green
    $written++
    if ($relRaw.StartsWith("extension\", [System.StringComparison]::OrdinalIgnoreCase)) {
        $extChanged = $true
    }
}

Write-Host ""
Write-Host "Tamamlandi! Yazilan dosya: $written | Yedek: _yedek\$stamp" -ForegroundColor Cyan

$extDest = Join-Path $env:USERPROFILE "Downloads\BazenDeVideo-Eklenti"
if ($extChanged -and (Test-Path -LiteralPath $extDest)) {
    Copy-Item -Path (Join-Path $root "extension\*") -Destination $extDest -Force
    Write-Host "[SENKRON] Eklenti Indirilenler\BazenDeVideo-Eklenti klasorune de kopyalandi." -ForegroundColor Yellow
}

$runBuild = Read-Host "yayinla.bat calistirilsin mi? (E/H)"
if ($runBuild -match '^[Ee]$' -and (Test-Path -LiteralPath (Join-Path $root "yayinla.bat"))) {
    Start-Process -FilePath (Join-Path $root "yayinla.bat") -WorkingDirectory $root
}
