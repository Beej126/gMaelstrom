# Requires PowerShell 7+
$ErrorActionPreference = 'Stop'

# --- HELPERS ---
function Assert-Tool ([string]$Name, [ScriptBlock]$Install, [string]$MinVer) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        Write-Host "Installing $Name..." -ForegroundColor Yellow
        & $Install
        # Keep session entries (notably fnm's active Node path) when refreshing PATH.
        $env:Path += ";" + [Environment]::GetEnvironmentVariable("Path","User") + ";" + [Environment]::GetEnvironmentVariable("Path","Machine")
        if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
            throw "$Name is still unavailable after installation. Check the installer output and PATH."
        }
    }
    if ($MinVer) {
        $curVer = ([regex]::Match((& $Name --version 2>&1), '\d+(\.\d+)+')).Value
        if ([version]$curVer -lt [version]$MinVer) { throw "$Name version $curVer is lower than required $MinVer" }
    }
}

# --- DEPENDENCY CHECKS & INSTALLS ---
Assert-Tool "fnm"   { winget install Schniz.fnm --accept-source-agreements --accept-package-agreements }
Assert-Tool "git"   { winget install Git.Git --accept-source-agreements --accept-package-agreements }
Assert-Tool "gsudo" { winget install gerardog.gsudo --accept-source-agreements --accept-package-agreements }

# Initialize fnm for current session
if (-not $env:FNM_MULTISHELL_PATH) {
    fnm env --use-on-cd | Out-String | Invoke-Expression
}

# Use the version pinned by the project, even if another Node is on PATH.
$nodeVersion = (Get-Content -LiteralPath (Join-Path $PSScriptRoot '.node-version') -Raw).Trim()
if (-not $nodeVersion) { throw '.node-version is empty.' }
fnm use --install-if-missing $nodeVersion
if ($LASTEXITCODE -ne 0) { throw "Could not install or select Node $nodeVersion with fnm." }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node $nodeVersion is not available on PATH after fnm initialization." }

# Ensure pnpm via the native installer.
Assert-Tool "pnpm"  { iwr https://get.pnpm.io/install.ps1 | iex }

# --- SSL DEV CERTIFICATES ---
if (-not (Test-Path "localhost-key.pem")) {
    Write-Host "Generating HTTPS dev certs..." -ForegroundColor Cyan
    openssl req -x509 -newkey rsa:4096 -sha256 -days 825 -nodes -keyout localhost-key.pem -out localhost-cert.pem -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost"
}

$cert = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new("localhost-cert.pem")
if (-not (Get-ChildItem Cert:\LocalMachine\Root | Where-Object Thumbprint -eq $cert.Thumbprint)) {
    Write-Host "Trusting dev cert (Elevated)..." -ForegroundColor Cyan
    gsudo Import-Certificate -FilePath .\localhost-cert.pem -CertStoreLocation Cert:\LocalMachine\Root
}

# --- PROJECT BOOTSTRAP ---
$pkg = Get-Item "package.json" -ErrorAction SilentlyContinue
$lock = Get-Item "pnpm-lock.yaml" -ErrorAction SilentlyContinue

if (-not (Test-Path "node_modules") -or -not $lock -or ($pkg.LastWriteTime -gt $lock.LastWriteTime)) {
    Write-Host "Updating dependencies..." -ForegroundColor Cyan
    pnpm install
    (Get-Item "pnpm-lock.yaml").LastWriteTime = Get-Date
}

Write-Host "Environment ready! Starting dev server..." -ForegroundColor Green
pnpm run dev
