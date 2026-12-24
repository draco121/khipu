# Vigill native Windows PowerShell installer (PowerShell 5.1+ & PowerShell 7+)
# Supports: x86_64 (AMD64) and ARM64 (aarch64) Windows
#
# Usage:
#   irm https://vigill.dev/install.ps1 | iex
#
# Environment overrides:
#   VIGILL_DOWNLOAD_URL   Release download base URL (default: https://vigill.dev/releases)
#   VIGILL_REPO           GitHub owner/repo (default: draco121/khipu; used for cargo fallback or custom GitHub mirror)
#   VIGILL_VERSION        Release tag or "latest" (default: latest)
#   VIGILL_INSTALL_DIR    Destination directory (default: %LOCALAPPDATA%\Vigill\bin)
#   VIGILL_ARCH           Override architecture detection (x86_64|aarch64)
#   VIGILL_NO_MODIFY_PATH Set to 1 to skip updating User PATH
#   VIGILL_FORCE_SOURCE   Set to 1 to skip prebuilt archives and build via cargo
#   VIGILL_DRY_RUN        Set to 1 to print detected target & URL without installing

$ErrorActionPreference = 'Stop'

# Ensure TLS 1.2+ on Windows PowerShell 5.1
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch {
    # PowerShell 7+ manages TLS versions automatically
}

$Repo = if ($env:VIGILL_REPO) { $env:VIGILL_REPO } elseif ($env:KHIPU_REPO) { $env:KHIPU_REPO } else { 'draco121/khipu' }
$Version = if ($env:VIGILL_VERSION) { $env:VIGILL_VERSION } elseif ($env:KHIPU_VERSION) { $env:KHIPU_VERSION } else { 'latest' }
$HasCustomRepo = [bool](($env:VIGILL_REPO -or $env:KHIPU_REPO) -and ($Repo -ne 'draco121/khipu'))
$DownloadBase = if ($env:VIGILL_DOWNLOAD_URL) {
    $env:VIGILL_DOWNLOAD_URL.TrimEnd('/')
} elseif ($HasCustomRepo) {
    "https://github.com/$Repo/releases"
} else {
    'https://vigill.dev/releases'
}
$DefaultInstallDir = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'Vigill\bin' } else { Join-Path $HOME '.local\bin' }
$InstallDir = if ($env:VIGILL_INSTALL_DIR) { $env:VIGILL_INSTALL_DIR } elseif ($env:KHIPU_INSTALL_DIR) { $env:KHIPU_INSTALL_DIR } else { $DefaultInstallDir }
$DryRun = ($env:VIGILL_DRY_RUN -eq '1')
$ForceSource = ($env:VIGILL_FORCE_SOURCE -eq '1')
$NoModifyPath = ($env:VIGILL_NO_MODIFY_PATH -eq '1')

function Resolve-VigillArch {
    if ($env:VIGILL_ARCH) {
        $raw = $env:VIGILL_ARCH
    } else {
        $raw = $null
        try {
            $raw = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
        } catch {
            $raw = $null
        }
        if (-not $raw) {
            if ($env:PROCESSOR_ARCHITEW6432) {
                $raw = $env:PROCESSOR_ARCHITEW6432
            } elseif ($env:PROCESSOR_ARCHITECTURE) {
                $raw = $env:PROCESSOR_ARCHITECTURE
            } else {
                $raw = 'AMD64'
            }
        }
    }

    switch ($raw.ToLowerInvariant()) {
        'arm64'   { return 'aarch64' }
        'aarch64' { return 'aarch64' }
        'x64'     { return 'x86_64' }
        'amd64'   { return 'x86_64' }
        'x86_64'  { return 'x86_64' }
        default   { return $raw.ToLowerInvariant() }
    }
}

function Install-BinarySafe {
    param(
        [Parameter(Mandatory = $true)][string]$SourcePath,
        [Parameter(Mandatory = $true)][string]$DestPath
    )
    $oldPath = "$DestPath.old"
    if (Test-Path -LiteralPath $oldPath) {
        try { Remove-Item -LiteralPath $oldPath -Force -ErrorAction Stop } catch { }
    }
    if (Test-Path -LiteralPath $DestPath) {
        try {
            Move-Item -LiteralPath $DestPath -Destination $oldPath -Force -ErrorAction Stop
        } catch {
            # If the running binary cannot be renamed to .old, attempt direct overwrite
        }
    }
    Copy-Item -LiteralPath $SourcePath -Destination $DestPath -Force
}

function Add-ToUserPath {
    param([Parameter(Mandatory = $true)][string]$Dir)
    $normalized = $Dir.TrimEnd('\')
    $currentUserPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    $entries = @()
    if ($currentUserPath) {
        $entries = $currentUserPath -split ';' | Where-Object { $_ -and $_.Trim() -ne '' }
    }
    $alreadyPresent = $false
    foreach ($entry in $entries) {
        if ($entry.Trim().TrimEnd('\').Equals($normalized, [System.StringComparison]::OrdinalIgnoreCase)) {
            $alreadyPresent = $true
            break
        }
    }
    if (-not $alreadyPresent) {
        $newPath = if ($entries.Count -gt 0) { ($entries + $normalized) -join ';' } else { $normalized }
        [Environment]::SetEnvironmentVariable('Path', $newPath, 'User')
        Write-Host "Added $normalized to your User PATH."
    }

    $sessionEntries = ($env:Path -split ';') | Where-Object { $_ -and $_.Trim() -ne '' }
    $inSession = $false
    foreach ($entry in $sessionEntries) {
        if ($entry.Trim().TrimEnd('\').Equals($normalized, [System.StringComparison]::OrdinalIgnoreCase)) {
            $inSession = $true
            break
        }
    }
    if (-not $inSession) {
        $env:Path = "$normalized;$env:Path"
    }
}

$Arch = Resolve-VigillArch
$Target = if ($Arch -eq 'aarch64' -or $Arch -eq 'x86_64') { "$Arch-pc-windows-msvc" } else { '' }
$BaseUrl = if ($Version -eq 'latest') {
    "$DownloadBase/latest/download"
} else {
    "$DownloadBase/download/$Version"
}

if ($DryRun) {
    Write-Host 'Vigill installer dry run:'
    Write-Host '  OS:          windows'
    Write-Host "  Arch:        $Arch"
    if ($Target) {
        Write-Host "  Target:      $Target"
    } else {
        Write-Host '  Target:      (none - will fall back to cargo source build)'
    }
    Write-Host '  Archive ext: .zip'
    Write-Host "  Base URL:    $BaseUrl"
    Write-Host "  Install dir: $InstallDir"
    return
}

New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null

$Installed = $false
$HasCargo = [bool](Get-Command cargo -ErrorAction SilentlyContinue)

# Local source checkout fast path
if ((Test-Path -LiteralPath '.\Cargo.toml') -and $HasCargo) {
    $cargoToml = Get-Content -LiteralPath '.\Cargo.toml' -Raw -ErrorAction SilentlyContinue
    if ($cargoToml -match 'name\s*=\s*"(vigill|khipu)"') {
        Write-Host 'Building vigill release binary from local source...'
        & cargo build --release --locked --bin vigill
        if ($LASTEXITCODE -ne 0) { throw 'cargo build failed' }
        Install-BinarySafe -SourcePath '.\target\release\vigill.exe' -DestPath (Join-Path $InstallDir 'vigill.exe')
        Install-BinarySafe -SourcePath (Join-Path $InstallDir 'vigill.exe') -DestPath (Join-Path $InstallDir 'khipu.exe')
        Write-Host "Installed vigill to $(Join-Path $InstallDir 'vigill.exe') (with legacy khipu.exe alias)"
        $Installed = $true
    }
}

$TempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("vigill-install-" + [Guid]::NewGuid().ToString('N'))
try {
    if (-not $Installed -and -not $ForceSource -and $Target) {
        New-Item -ItemType Directory -Path $TempDir -Force | Out-Null

        $ArchiveName = $null
        $ZipPath = $null
        foreach ($prefix in @('vigill', 'khipu')) {
            $candidate = "$prefix-$Target.zip"
            $candidateUrl = "$BaseUrl/$candidate"
            $candidatePath = Join-Path $TempDir $candidate
            Write-Host "Downloading $candidate from $BaseUrl..."
            try {
                Invoke-WebRequest -Uri $candidateUrl -OutFile $candidatePath -UseBasicParsing -ErrorAction Stop
                $ArchiveName = $candidate
                $ZipPath = $candidatePath
                break
            } catch {
                Write-Host "Could not download $candidate." -ForegroundColor Yellow
            }
        }

        if ($ArchiveName -and $ZipPath) {
            # Verify SHA-256 if SHA256SUMS manifest is published
            $SumsPath = Join-Path $TempDir 'SHA256SUMS'
            try {
                Invoke-WebRequest -Uri "$BaseUrl/SHA256SUMS" -OutFile $SumsPath -UseBasicParsing -ErrorAction Stop
                $expected = $null
                foreach ($line in Get-Content -LiteralPath $SumsPath) {
                    if ($line -match "^\s*([0-9a-fA-F]{64})\s+\*?$([regex]::Escape($ArchiveName))\s*$") {
                        $expected = $Matches[1].ToLowerInvariant()
                        break
                    }
                }
                if ($expected) {
                    $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $ZipPath).Hash.ToLowerInvariant()
                    if ($actual -ne $expected) {
                        throw "Checksum mismatch for $ArchiveName (expected $expected, got $actual)"
                    }
                    Write-Host 'SHA-256 checksum verified.'
                }
            } catch {
                if ($_.Exception.Message -like 'Checksum mismatch*') { throw }
                Write-Host 'Warning: SHA256SUMS unavailable; skipping checksum verification.' -ForegroundColor Yellow
            }

            $ExtractDir = Join-Path $TempDir 'extract'
            New-Item -ItemType Directory -Path $ExtractDir -Force | Out-Null
            Expand-Archive -LiteralPath $ZipPath -DestinationPath $ExtractDir -Force

            $BinFile = Get-ChildItem -LiteralPath $ExtractDir -Recurse -File |
                Where-Object { $_.Name -eq 'vigill.exe' -or $_.Name -eq 'khipu.exe' } |
                Sort-Object { if ($_.Name -eq 'vigill.exe') { 0 } else { 1 } } |
                Select-Object -First 1

            if (-not $BinFile) {
                throw "Could not locate vigill.exe inside $ArchiveName"
            }

            $VigillDest = Join-Path $InstallDir 'vigill.exe'
            $KhipuDest = Join-Path $InstallDir 'khipu.exe'
            Install-BinarySafe -SourcePath $BinFile.FullName -DestPath $VigillDest
            Install-BinarySafe -SourcePath $VigillDest -DestPath $KhipuDest
            Write-Host "Installed vigill ($Target) to $VigillDest (with legacy khipu.exe alias)"
            $Installed = $true
        }
    }

    if (-not $Installed) {
        if ($HasCargo) {
            $CargoRoot = Join-Path $TempDir 'cargo-root'
            New-Item -ItemType Directory -Path $CargoRoot -Force | Out-Null
            $GitUrl = "https://github.com/$Repo.git"
            Write-Host "Building and installing vigill from source ($GitUrl) via cargo..."
            $cargoArgs = @('install', '--git', $GitUrl, '--locked', '--bin', 'vigill', '--root', $CargoRoot, '--force')
            if ($Version -ne 'latest') {
                $cargoArgs += @('--tag', $Version)
            }
            & cargo @cargoArgs
            if ($LASTEXITCODE -ne 0) { throw 'cargo install failed' }
            $BuiltExe = Join-Path $CargoRoot 'bin\vigill.exe'
            $VigillDest = Join-Path $InstallDir 'vigill.exe'
            $KhipuDest = Join-Path $InstallDir 'khipu.exe'
            Install-BinarySafe -SourcePath $BuiltExe -DestPath $VigillDest
            Install-BinarySafe -SourcePath $VigillDest -DestPath $KhipuDest
            Write-Host "Installed vigill to $VigillDest (with legacy khipu.exe alias)"
            $Installed = $true
        } else {
            Write-Host ''
            Write-Host "Could not install a prebuilt Vigill binary for windows/$Arch." -ForegroundColor Red
            Write-Host 'Install Rust (https://rustup.rs) and build from source:'
            Write-Host "  cargo install --git https://github.com/$Repo.git --locked --bin vigill"
            throw 'Vigill installation aborted.'
        }
    }
} finally {
    if (Test-Path -LiteralPath $TempDir) {
        Remove-Item -LiteralPath $TempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

if (-not $NoModifyPath) {
    Add-ToUserPath -Dir $InstallDir
}

Write-Host ''
Write-Host 'Next step (all-in-one wizard: AI tools, repo hooks, browser login, cloud sync & daemon):'
Write-Host '  vigill setup'
Write-Host '  (Or pass `vigill setup --local-only` for offline-only mode.)'
