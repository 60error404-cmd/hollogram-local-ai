$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

$node = Get-Command node -ErrorAction SilentlyContinue
$npm = Get-Command npm -ErrorAction SilentlyContinue
if (-not $node -or -not $npm) {
    Write-Error "Node.js 20 or newer (including npm) is required. Install it from https://nodejs.org/ and reopen PowerShell."
    exit 1
}

$nodeMajor = [int]((& node -p "process.versions.node.split('.')[0]").Trim())
if ($nodeMajor -lt 20) {
    Write-Error "Node.js 20 or newer is required. Detected: $(& node --version)"
    exit 1
}

if (-not (Test-Path -LiteralPath '.env')) {
    Copy-Item -LiteralPath '.env.example' -Destination '.env'
    Write-Host "Created .env from .env.example."
    Write-Host "Edit .env only if you need to change your Ollama URL or preferred model."
}

& npm install
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& npm start
exit $LASTEXITCODE
