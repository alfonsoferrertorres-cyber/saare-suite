$ErrorActionPreference = "Stop"

$repoRoot = "C:\Users\alfon\Desktop\CLOUD_ISV_DESARROLLO_AGOSTO"
$extDir   = "$repoRoot\apps\l7-proxy-extension"
$webDir   = "$repoRoot\apps\saare-console"
$stageDir = "$env:TEMP\saare_l7_proxy_extension_stage"

Write-Host "==> 1/4 Verificando archivos requeridos de la extension L7 agnostica..." -ForegroundColor Cyan
$requiredFiles = @(
  "manifest.json",
  "schema.json",
  "src\background\background.js",
  "src\content\contentScript.js",
  "src\content\universalLlmInterceptor.js",
  "src\content\alarmOverlay.js",
  "src\popup\popup.html",
  "src\popup\popup.js",
  "assets\icon.png"
)

if (Test-Path $stageDir) { Remove-Item -Recurse -Force $stageDir }
New-Item -ItemType Directory -Force -Path $stageDir | Out-Null

foreach ($rel in $requiredFiles) {
  $srcFile = Join-Path $extDir $rel
  if (-not (Test-Path $srcFile)) {
    throw "Falta el archivo obligatorio de la extension: $srcFile"
  }
  $dstFile = Join-Path $stageDir $rel
  New-Item -ItemType Directory -Force -Path (Split-Path $dstFile) | Out-Null
  Copy-Item -Path $srcFile -Destination $dstFile -Force
}

Write-Host "==> 2/4 Generando saare_l7_proxy_extension.zip..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path "$webDir\public\deploy" | Out-Null
Compress-Archive -Path "$stageDir\*" -DestinationPath "$webDir\public\deploy\saare_l7_proxy_extension.zip" -Force

$sidecarDir = "$repoRoot\apps\native-sidecar"
if (Test-Path $sidecarDir) {
  Compress-Archive -Path "$sidecarDir\*" -DestinationPath "$webDir\public\deploy\saare_native_sidecar.zip" -Force
}

Write-Host "==> 3/4 Compilando saare-console..." -ForegroundColor Cyan
Set-Location $webDir
pnpm run build
if ($LASTEXITCODE -ne 0) {
  throw "Error durante pnpm run build en saare-console."
}

New-Item -ItemType Directory -Force -Path "$webDir\dist\deploy" | Out-Null
Copy-Item -Path "$webDir\public\deploy\*" -Destination "$webDir\dist\deploy\" -Force

Write-Host "==> 4/4 Desplegando a Cloudflare Pages..." -ForegroundColor Cyan
npx wrangler pages deploy dist --project-name=saare-console --branch=main --commit-dirty=true
if ($LASTEXITCODE -ne 0) {
  throw "Error durante el despliegue a Cloudflare Pages."
}

Write-Host "Todo compilado, empaquetado y desplegado correctamente." -ForegroundColor Green