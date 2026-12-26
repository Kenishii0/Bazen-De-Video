$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
Set-Location -LiteralPath $root

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$defaultRepo = "Kenishii0/Sipsak"

function Has-Cmd([string]$Name) {
    return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Test-GhAuth {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $null = & gh auth status 2>&1
    $code = $LASTEXITCODE
    $ErrorActionPreference = $prev
    return ($code -eq 0)
}

function Test-GhReleaseExists([string]$Tag, [string]$Repo) {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $null = & gh release view $Tag --repo $Repo 2>&1
    $code = $LASTEXITCODE
    $ErrorActionPreference = $prev
    return ($code -eq 0)
}

function Restore-VersionFiles {
    param(
        [string]$MainPath,
        [string]$TauriPath,
        [string]$CargoPath,
        [string]$OrigMain,
        [string]$OrigTauri,
        [string]$OrigCargo
    )
    [System.IO.File]::WriteAllText($MainPath, $OrigMain, $utf8NoBom)
    [System.IO.File]::WriteAllText($TauriPath, $OrigTauri, $utf8NoBom)
    if ($null -ne $OrigCargo -and (Test-Path -LiteralPath $CargoPath)) {
        [System.IO.File]::WriteAllText($CargoPath, $OrigCargo, $utf8NoBom)
    }
}

Write-Host "=== Sipsak - Derle & GitHub Release Yayinla ===" -ForegroundColor Cyan

if (-not (Has-Cmd "cargo")) {
    Write-Host "[HATA] cargo bulunamadi." -ForegroundColor Red
    exit 1
}
if (-not (Has-Cmd "git")) {
    Write-Host "[HATA] git bulunamadi." -ForegroundColor Red
    exit 1
}
if (-not (Has-Cmd "vpk")) {
    Write-Host "[HATA] vpk bulunamadi. Kurmak icin: dotnet tool install -g vpk" -ForegroundColor Red
    exit 1
}

# 1. Gomulu arac kontrolu
$binDir = Join-Path $root "resources\bin"
$missingBins = @()
foreach ($exe in @("yt-dlp.exe", "ffmpeg.exe", "ffprobe.exe")) {
    if (-not (Test-Path -LiteralPath (Join-Path $binDir $exe))) {
        $missingBins += $exe
    }
}
if ($missingBins.Count -gt 0) {
    Write-Host "[HATA] resources\bin icinde eksik dosya var: $($missingBins -join ', ')" -ForegroundColor Red
    Write-Host "Kurulum dosyasinin bozuk cikmamasi icin once bu dosyalari resources\bin icine koy." -ForegroundColor Yellow
    exit 1
}
if (Test-Path -LiteralPath (Join-Path $binDir "deno.exe")) {
    Write-Host "[BILGI] Opsiyonel deno.exe de pakete dahil edilecek." -ForegroundColor DarkGray
}

# 2. Acik uygulama kontrolu
$running = Get-Process -Name "$([char]0x015E)ip$([char]0x015F)ak","video_indirici_desktop" -ErrorAction SilentlyContinue
if ($running) {
    $killAns = Read-Host "Sipsak su an acik (dosya kilidi olabilir). Kapatilsin mi? (E/H)"
    if ($killAns -match '^[Ee]$') {
        $running | Stop-Process -Force
        Start-Sleep -Milliseconds 500
    }
}

# 3. GitHub CLI kontrolu
$canUpload = $false
if (-not (Has-Cmd "gh")) {
    Write-Host "[UYARI] GitHub CLI (gh) kurulu degil. Kurmak icin: winget install --id GitHub.cli -e --source winget" -ForegroundColor Yellow
} elseif (-not (Test-GhAuth)) {
    Write-Host "[UYARI] GitHub CLI girisi yapilmamis. Once 'gh auth login' calistir." -ForegroundColor Yellow
} else {
    $canUpload = $true
}

if (-not $canUpload) {
    $cont = Read-Host "GitHub'a yuklemeden sadece derleme yapilsin mi? (E/H)"
    if ($cont -notmatch '^[Ee]$') {
        exit 1
    }
}

# 4. Dosyalari ve surumleri oku
$mainPath = Join-Path $root "src\main.rs"
$tauriPath = Join-Path $root "tauri.conf.json"
$cargoPath = Join-Path $root "Cargo.toml"

if (-not (Test-Path -LiteralPath $mainPath) -or -not (Test-Path -LiteralPath $tauriPath)) {
    Write-Host "[HATA] src\main.rs veya tauri.conf.json bulunamadi." -ForegroundColor Red
    exit 1
}

$origMain = [System.IO.File]::ReadAllText($mainPath, $utf8NoBom)
$origTauri = [System.IO.File]::ReadAllText($tauriPath, $utf8NoBom)
$origCargo = if (Test-Path -LiteralPath $cargoPath) { [System.IO.File]::ReadAllText($cargoPath, $utf8NoBom) } else { $null }

$mRepo = [regex]::Match($origMain, '(?m)const\s+GITHUB_REPO\s*:\s*&str\s*=\s*"([^"]+)";')
$repo = if ($mRepo.Success -and $mRepo.Groups[1].Value -match '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') {
    $mRepo.Groups[1].Value
} else {
    $defaultRepo
}

$mMainVer = [regex]::Match($origMain, '(?m)(const\s+CURRENT_VERSION\s*:\s*&str\s*=\s*")([^"]+)(";)')
$mTauriVer = [regex]::Match($origTauri, '(?m)(^\s*"version"\s*:\s*")([^"]+)(")')
$mPkg = $null
$mCargoVer = $null
if ($null -ne $origCargo) {
    $mPkg = [regex]::Match($origCargo, '(?ms)^\[package\]\r?\n(.*?)(?=^\[[A-Za-z0-9_.\-"]+\]|\z)')
    if ($mPkg.Success) {
        $mCargoVer = [regex]::Match($mPkg.Groups[1].Value, '(?m)^(\s*version\s*=\s*")([^"]+)(")')
    }
}

$verCandidates = @()
if ($mMainVer.Success) { $verCandidates += $mMainVer.Groups[2].Value }
if ($mTauriVer.Success) { $verCandidates += $mTauriVer.Groups[2].Value }
if ($mCargoVer -and $mCargoVer.Success) { $verCandidates += $mCargoVer.Groups[2].Value }

$validVers = $verCandidates | Where-Object { $_ -match '^\d+\.\d+\.\d+$' } | Sort-Object { [version]$_ }
if (-not $validVers) {
    Write-Host "[HATA] Mevcut surum okunamadi (X.Y.Z)." -ForegroundColor Red
    exit 1
}

$curVer = $validVers | Select-Object -Last 1
$vObj = [version]$curVer
$nextPatch = "$($vObj.Major).$($vObj.Minor).$($vObj.Build + 1)"

Write-Host ""
Write-Host "Repo         : $repo" -ForegroundColor DarkGray
Write-Host "Mevcut surum : $curVer" -ForegroundColor Cyan
$verInput = (Read-Host "Yeni surum (Enter = $nextPatch | mevcut icin 'k' | ozel orn: 1.13.0)").Trim()

if ([string]::IsNullOrWhiteSpace($verInput)) {
    $newVer = $nextPatch
} elseif ($verInput -match '^[Kk]$') {
    $newVer = $curVer
} else {
    $clean = $verInput.TrimStart('v', 'V')
    if ($clean -notmatch '^\d+\.\d+\.\d+$') {
        Write-Host "[HATA] Gecersiz surum formati: $verInput (ornek: 1.12.4)" -ForegroundColor Red
        exit 1
    }
    $newVer = $clean
}

$tag = "v$newVer"
$updateExisting = $false
if ($canUpload -and (Test-GhReleaseExists -Tag $tag -Repo $repo)) {
    Write-Host "[UYARI] GitHub'da $tag surumu zaten yayinlanmis." -ForegroundColor Yellow
    $ow = Read-Host "Var olan Release icindeki Velopack paketleri guncellensin mi? (E/H)"
    if ($ow -match '^[Ee]$') {
        $updateExisting = $true
    } else {
        Write-Host "Iptal edildi." -ForegroundColor DarkGray
        exit 0
    }
}

$notesInput = Read-Host "Surum notu (bos birakilirsa varsayilan metin yazilir)"
$notesText = if ([string]::IsNullOrWhiteSpace($notesInput)) {
    "$([char]0x015E)ip$([char]0x015F)ak $tag - G$([char]0x00FC)ncel s$([char]0x00FC)r$([char]0x00FC)m."
} else {
    $notesInput.Trim()
}

# 5. Surum dosyalarini guncelle
$bumped = $false
if ($newVer -ne $curVer -or ($mMainVer.Success -and $mMainVer.Groups[2].Value -ne $newVer) -or ($mTauriVer.Success -and $mTauriVer.Groups[2].Value -ne $newVer) -or ($mCargoVer -and $mCargoVer.Success -and $mCargoVer.Groups[2].Value -ne $newVer)) {
    if ($mMainVer.Success) {
        $newMain = $origMain.Remove($mMainVer.Index, $mMainVer.Length).Insert($mMainVer.Index, "$($mMainVer.Groups[1].Value)$newVer$($mMainVer.Groups[3].Value)")
        [System.IO.File]::WriteAllText($mainPath, $newMain, $utf8NoBom)
    }
    if ($mTauriVer.Success) {
        $newTauri = $origTauri.Remove($mTauriVer.Index, $mTauriVer.Length).Insert($mTauriVer.Index, "$($mTauriVer.Groups[1].Value)$newVer$($mTauriVer.Groups[3].Value)")
        [System.IO.File]::WriteAllText($tauriPath, $newTauri, $utf8NoBom)
    }
    if ($mPkg -and $mPkg.Success -and $mCargoVer -and $mCargoVer.Success) {
        $pkgBody = $mPkg.Groups[1].Value
        $newPkgBody = $pkgBody.Remove($mCargoVer.Index, $mCargoVer.Length).Insert($mCargoVer.Index, "$($mCargoVer.Groups[1].Value)$newVer$($mCargoVer.Groups[3].Value)")
        $newCargo = $origCargo.Remove($mPkg.Groups[1].Index, $mPkg.Groups[1].Length).Insert($mPkg.Groups[1].Index, $newPkgBody)
        [System.IO.File]::WriteAllText($cargoPath, $newCargo, $utf8NoBom)
    }
    $bumped = $true
    Write-Host "[SURUM] $curVer -> $newVer guncellendi." -ForegroundColor Green
} else {
    Write-Host "[SURUM] $newVer ile devam ediliyor." -ForegroundColor Cyan
}

# 6. Derle (--no-bundle: paketleme Velopack ile yapilir)
Write-Host ""
Write-Host "[DERLEME] cargo tauri build --no-bundle baslatiliyor (LTO asamasinda birkac dakika sessiz bekleyebilir)..." -ForegroundColor Cyan
$prevEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
& cargo tauri build --no-bundle
$buildCode = $LASTEXITCODE
$ErrorActionPreference = $prevEap

if ($buildCode -ne 0) {
    Write-Host "[HATA] cargo tauri build --no-bundle basarisiz oldu (kod: $buildCode)." -ForegroundColor Red
    if ($bumped) {
        Restore-VersionFiles -MainPath $mainPath -TauriPath $tauriPath -CargoPath $cargoPath -OrigMain $origMain -OrigTauri $origTauri -OrigCargo $origCargo
        Write-Host "[GERI ALINDI] Surum dosyalari eski haline donduruldu ($curVer)." -ForegroundColor Yellow
    }
    exit 1
}

# 7. Velopack sahneleme ve paketleme
$exePath = Join-Path $root "target\release\video_indirici_desktop.exe"
if (-not (Test-Path -LiteralPath $exePath)) {
    Write-Host "[HATA] $exePath bulunamadi." -ForegroundColor Red
    exit 1
}

$stageDir = Join-Path $root "target\velopack-stage"
$vpOut = Join-Path $root "target\velopack-releases"
if (Test-Path -LiteralPath $stageDir) { Remove-Item -LiteralPath $stageDir -Recurse -Force }
if (Test-Path -LiteralPath $vpOut) { Remove-Item -LiteralPath $vpOut -Recurse -Force }
New-Item -ItemType Directory -Path (Join-Path $stageDir "resources\bin") -Force | Out-Null
New-Item -ItemType Directory -Path $vpOut -Force | Out-Null

Copy-Item -LiteralPath $exePath -Destination (Join-Path $stageDir "video_indirici_desktop.exe") -Force
Copy-Item -Path (Join-Path $binDir "*") -Destination (Join-Path $stageDir "resources\bin") -Recurse -Force

if (-not $updateExisting) {
    Write-Host "[VELOPACK] Delta icin onceki Velopack surumu indiriliyor..." -ForegroundColor Cyan
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    & vpk download github --repoUrl "https://github.com/$repo" --outputDir $vpOut --channel win
    $dlCode = $LASTEXITCODE
    $ErrorActionPreference = $prevEap
    if ($dlCode -ne 0) {
        Write-Host "[BILGI] Onceki Velopack surumu bulunamadi (ilk Velopack surumu olabilir); tam paket uretilecek." -ForegroundColor DarkGray
    }
    Get-ChildItem -LiteralPath $vpOut -Filter "*Setup.exe" -File -ErrorAction SilentlyContinue | Remove-Item -Force
}

$notesFile = Join-Path ([System.IO.Path]::GetTempPath()) ("bdv_notes_{0}.txt" -f $tag)
[System.IO.File]::WriteAllText($notesFile, $notesText, $utf8NoBom)

$packId = "Sipsak"
$packTitle = "$([char]0x015E)ip$([char]0x015F)ak"
$iconPath = Join-Path $root "icons\icon.ico"
$vpkArgs = @(
    "pack",
    "--packId", $packId,
    "--packVersion", $newVer,
    "--packDir", $stageDir,
    "--mainExe", "video_indirici_desktop.exe",
    "--outputDir", $vpOut,
    "--channel", "win",
    "--packTitle", $packTitle,
    "--packAuthors", "Kenishii0",
    "--delta", "BestSpeed",
    "--releaseNotes", $notesFile
)
if (Test-Path -LiteralPath $iconPath) {
    $vpkArgs += @("--icon", $iconPath)
}

Write-Host "[VELOPACK] Paket olusturuluyor ($packId v$newVer)..." -ForegroundColor Cyan
$prevEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
& vpk @vpkArgs
$vpkCode = $LASTEXITCODE
$ErrorActionPreference = $prevEap

if ($vpkCode -ne 0) {
    Write-Host "[HATA] vpk pack basarisiz oldu (kod: $vpkCode)." -ForegroundColor Red
    if ($bumped) {
        Restore-VersionFiles -MainPath $mainPath -TauriPath $tauriPath -CargoPath $cargoPath -OrigMain $origMain -OrigTauri $origTauri -OrigCargo $origCargo
        Write-Host "[GERI ALINDI] Surum dosyalari eski haline donduruldu ($curVer)." -ForegroundColor Yellow
    }
    if (Test-Path -LiteralPath $notesFile) { Remove-Item -LiteralPath $notesFile -Force -ErrorAction SilentlyContinue }
    exit 1
}

$uploadItems = @(Get-ChildItem -LiteralPath $vpOut -File | Where-Object {
    $_.Name -match '^(RELEASES|releases\..*\.json|assets\..*\.json)$' -or
    $_.Name -match '-Setup\.exe$' -or
    ($_.Name -match '\.nupkg$' -and $_.Name -like "*-$newVer-*")
})
$uploadFiles = @($uploadItems | ForEach-Object { $_.FullName })

if ($uploadItems.Count -eq 0) {
    Write-Host "[HATA] $vpOut icinde yuklenecek Velopack dosyasi bulunamadi." -ForegroundColor Red
    if (Test-Path -LiteralPath $notesFile) { Remove-Item -LiteralPath $notesFile -Force -ErrorAction SilentlyContinue }
    exit 1
}

Write-Host "[HAZIR] Velopack ciktilari:" -ForegroundColor Green
foreach ($f in $uploadItems) {
    Write-Host ("  - {0} ({1} MB)" -f $f.Name, [math]::Round($f.Length / 1MB, 1)) -ForegroundColor DarkGray
}

if (-not $canUpload) {
    Write-Host ""
    Write-Host "[DERLEME TAMAM] Yukleme atlandi. Klasor: $vpOut" -ForegroundColor Yellow
    Write-Host "GitHub CLI kurup giris yaptiktan sonra tekrar yayinla.bat calistirip 'k' secerek yukleyebilirsin." -ForegroundColor DarkGray
    if (Test-Path -LiteralPath $notesFile) { Remove-Item -LiteralPath $notesFile -Force -ErrorAction SilentlyContinue }
    exit 0
}

# 8. Git commit & push
$prevEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$branch = "$(& git branch --show-current)".Trim()
if ([string]::IsNullOrWhiteSpace($branch)) { $branch = "main" }

Write-Host ""
Write-Host "[GIT] Degisiklikler gonderiliyor ($branch)..." -ForegroundColor Cyan
& git add -A
if ($LASTEXITCODE -ne 0) {
    $ErrorActionPreference = $prevEap
    Write-Host "[HATA] git add basarisiz." -ForegroundColor Red
    exit 1
}

& git diff --cached --quiet
$hasChanges = ($LASTEXITCODE -ne 0)
if ($hasChanges) {
    & git commit -m "Release $tag"
    if ($LASTEXITCODE -ne 0) {
        $ErrorActionPreference = $prevEap
        Write-Host "[HATA] git commit basarisiz." -ForegroundColor Red
        exit 1
    }
} else {
    Write-Host "[GIT] Commit edilecek yeni kod degisikligi yok." -ForegroundColor DarkGray
}

& git push origin $branch
$pushCode = $LASTEXITCODE
$ErrorActionPreference = $prevEap
if ($pushCode -ne 0) {
    Write-Host "[HATA] git push basarisiz oldu. Release olusturulmadi." -ForegroundColor Red
    exit 1
}

# 9. GitHub Release olustur / guncelle
$ghCode = 1
try {
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    if ($updateExisting) {
        Write-Host "[GITHUB] $tag icindeki Velopack dosyalari guncelleniyor..." -ForegroundColor Cyan
        & gh release upload $tag @uploadFiles --repo $repo --clobber
        $ghCode = $LASTEXITCODE
        if ($ghCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($notesInput)) {
            & gh release edit $tag --repo $repo --notes-file $notesFile
        }
    } else {
        Write-Host "[GITHUB] $tag Release olusturuluyor ($($uploadFiles.Count) dosya yukleniyor)..." -ForegroundColor Cyan
        & gh release create $tag @uploadFiles --repo $repo --title "$([char]0x015E)ip$([char]0x015F)ak $tag" --notes-file $notesFile --target $branch --latest
        $ghCode = $LASTEXITCODE
    }
    $ErrorActionPreference = $prevEap
} finally {
    if (Test-Path -LiteralPath $notesFile) {
        Remove-Item -LiteralPath $notesFile -Force -ErrorAction SilentlyContinue
    }
}

if ($ghCode -ne 0) {
    Write-Host "[HATA] GitHub Release yukleme basarisiz (kod: $ghCode). Dosyalar hazir: $vpOut" -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "[BASARILI] $tag GitHub'da yayinlandi!" -ForegroundColor Green
Write-Host "https://github.com/$repo/releases/tag/$tag" -ForegroundColor Cyan