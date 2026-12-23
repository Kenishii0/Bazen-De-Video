param(
    [string]$Version = "",
    [string]$Notes = ""
)

$ErrorActionPreference = "Stop"
$desktopDir = "C:\video_indirici_desktop"
$serverDownloads = "C:\video_indirici\downloads"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$tauriConfPath = Join-Path $desktopDir "tauri.conf.json"
$tauriConf = Get-Content $tauriConfPath -Raw -Encoding UTF8 | ConvertFrom-Json
Write-Host "Mevcut surum: v$($tauriConf.version)" -ForegroundColor Gray

if ([string]::IsNullOrWhiteSpace($Version)) {
    $newVer = (Read-Host "Yeni surum numarasi (orn: 1.4.0)").Trim().TrimStart('v')
} else {
    $newVer = $Version.Trim().TrimStart('v')
}
if ([string]::IsNullOrWhiteSpace($newVer)) { exit 1 }

if ([string]::IsNullOrWhiteSpace($Notes)) {
    $Notes = Read-Host "Surum notlari"
}
if ([string]::IsNullOrWhiteSpace($Notes)) { $Notes = "- Hata duzeltmeleri" }

$tauriConf.version = $newVer
$tauriJson = $tauriConf | ConvertTo-Json -Depth 10
[System.IO.File]::WriteAllText($tauriConfPath, $tauriJson, $utf8NoBom)

$cargoPath = Join-Path $desktopDir "Cargo.toml"
$cargoText = [System.IO.File]::ReadAllText($cargoPath, $utf8NoBom)
$cargoText = [regex]::Replace($cargoText, '(?m)^version\s*=\s*"[^"]+"', "version = `"$newVer`"", 1)
[System.IO.File]::WriteAllText($cargoPath, $cargoText, $utf8NoBom)

$mainRsPath = Join-Path $desktopDir "src\main.rs"
$mainRsText = [System.IO.File]::ReadAllText($mainRsPath, $utf8NoBom)
$mainRsText = [regex]::Replace($mainRsText, 'const CURRENT_VERSION: &str = "[^"]+";', "const CURRENT_VERSION: &str = `"$newVer`";")
[System.IO.File]::WriteAllText($mainRsPath, $mainRsText, $utf8NoBom)

Set-Location $desktopDir
cargo tauri build --bundles nsis
if ($LASTEXITCODE -ne 0) { exit 1 }

$nsisDir = Join-Path $desktopDir "target\release\bundle\nsis"
$setupFile = Get-ChildItem -Path $nsisDir -Filter "*-setup.exe" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $setupFile) { Write-Host "setup.exe bulunamadi." -ForegroundColor Red; exit 1 }

New-Item -ItemType Directory -Force -Path $serverDownloads | Out-Null
$destSetup = Join-Path $serverDownloads "VideoIndirici-Setup.exe"
Copy-Item -Path $setupFile.FullName -Destination $destSetup -Force

$verObj = [ordered]@{
    version = $newVer
    url     = "/download/setup"
    notes   = $Notes
}
$verJson = $verObj | ConvertTo-Json
[System.IO.File]::WriteAllText((Join-Path $serverDownloads "version.json"), $verJson, $utf8NoBom)

$sizeMb = [math]::Round(((Get-Item $destSetup).Length / 1MB), 2)
Write-Host "Tamam! v$newVer sunucuya atildi. Installer boyutu: $sizeMb MB" -ForegroundColor Green
