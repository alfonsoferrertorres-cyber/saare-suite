# Verificacion de cadena de custodia e integridad - S.A.A.R.E.
$ErrorActionPreference = "Stop"

Write-Host "=== VERIFICACION DE INTEGRIDAD Y CADENA DE CUSTODIA S.A.A.R.E. ===" -ForegroundColor Cyan

$scriptDir = $PSScriptRoot
$repoRoot = Split-Path -Parent $scriptDir
$rootDigestFile = Join-Path $scriptDir "root_digest.sha256"
$manifestFile = Join-Path $scriptDir "manifest.sha256"

if (-not (Test-Path -LiteralPath $rootDigestFile)) {
    Write-Host "[ERROR] No se encuentra root_digest.sha256" -ForegroundColor Red
    exit 1
}

$rootDigest = (Get-Content -LiteralPath $rootDigestFile -Raw).Trim()
Write-Host "[OK] Hash Raiz Registrado: $rootDigest" -ForegroundColor Green

if (Test-Path -LiteralPath $manifestFile) {
    $actualManifestHash = (Get-FileHash -LiteralPath $manifestFile -Algorithm SHA256).Hash.ToLowerInvariant()
    Write-Host "[OK] SHA-256 actual de manifest.sha256: $actualManifestHash" -ForegroundColor Cyan

    $errors = 0
    Get-Content -LiteralPath $manifestFile | ForEach-Object {
        $line = $_.Trim()
        if ([string]::IsNullOrWhiteSpace($line) -or $line.StartsWith("#")) { return }
        if ($line -match '^([0-9a-fA-F]{64})\s+(.+)$') {
            $expectedHash = $matches[1].ToLowerInvariant()
            $relPath = ($matches[2].Trim()) -replace '/', '\'
            $fullPath = Join-Path $repoRoot $relPath
            if (-not (Test-Path -LiteralPath $fullPath)) {
                Write-Host "[FALTA] $relPath" -ForegroundColor Red
                $errors++
                return
            }
            $actualHash = (Get-FileHash -LiteralPath $fullPath -Algorithm SHA256).Hash.ToLowerInvariant()
            if ($actualHash -eq $expectedHash) {
                Write-Host "[OK]    $relPath" -ForegroundColor Green
            } else {
                Write-Host "[CAMBIO] $relPath (esperado: $expectedHash | actual: $actualHash)" -ForegroundColor Yellow
                $errors++
            }
        }
    }
    if ($errors -gt 0) { exit 1 }
}
