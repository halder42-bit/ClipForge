# Instala un hook local para reconstruir ClipForge después de cada git pull.
$ErrorActionPreference = "Stop"

$repoRoot = (& git rev-parse --show-toplevel 2>$null)
if ($LASTEXITCODE -ne 0 -or -not $repoRoot) {
    Write-Error "Abre PowerShell dentro de la carpeta del repositorio ClipForge y vuelve a ejecutar este archivo."
    exit 1
}
$repoRoot = $repoRoot.Trim()
Set-Location $repoRoot

$hooksDir = (& git rev-parse --git-path hooks).Trim()
if (-not [System.IO.Path]::IsPathRooted($hooksDir)) {
    $hooksDir = Join-Path $repoRoot $hooksDir
}
New-Item -ItemType Directory -Force -Path $hooksDir | Out-Null
$hookPath = Join-Path $hooksDir "post-merge"

if (Test-Path $hookPath) {
    $backupPath = "$hookPath.backup-$(Get-Date -Format yyyyMMdd-HHmmss)"
    Copy-Item $hookPath $backupPath
    Write-Host "Se guardó una copia del hook anterior en: $backupPath"
}

$hook = @'
#!/bin/sh
cd "$(git rev-parse --show-toplevel)" || exit 1
echo "[ClipForge] Pull completado. Reconstruyendo y reiniciando el motor..."
if ! command -v docker >/dev/null 2>&1; then
  echo "[ClipForge] ERROR: Docker no está disponible en PATH. Abre Docker Desktop y ejecuta: docker compose up -d --build"
  exit 1
fi
docker compose up -d --build
status=$?
if [ "$status" -ne 0 ]; then
  echo "[ClipForge] ERROR: la reconstrucción falló. Revisa Docker Desktop y ejecuta: docker compose up -d --build"
  exit "$status"
fi
echo "[ClipForge] Motor reconstruido y contenedor iniciado."
'@

# Git for Windows executes hooks through a POSIX shell; write LF line endings.
$hook = $hook -replace "`r`n", "`n"
[System.IO.File]::WriteAllText($hookPath, $hook, [System.Text.Encoding]::ASCII)

Write-Host ""
Write-Host "Hook instalado. Aplicando ahora el código que acabas de descargar..."
docker compose up -d --build
if ($LASTEXITCODE -ne 0) {
    Write-Error "No se pudo reconstruir el motor. Revisa que Docker Desktop esté abierto y vuelve a ejecutar: docker compose up -d --build"
    exit $LASTEXITCODE
}

Write-Host ""
Write-Host "Listo: la versión actual está aplicada."
Write-Host "A partir de ahora, cada git pull que incorpore cambios reconstruirá y reiniciará el motor automáticamente."
Write-Host "Requisitos: Docker Desktop abierto y ningún stream en procesamiento durante la actualización."
