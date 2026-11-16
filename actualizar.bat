@echo off
setlocal
cd /d "%~dp0"
if not exist VERSION goto error
set /p CLIPFORGE_VERSION=<VERSION
echo ClipForge %CLIPFORGE_VERSION% - Reconstruir motor local
if not exist .env (
  echo ERROR: Ejecuta este archivo en la carpeta ORIGINAL que contiene tu .env.
  pause
  exit /b 1
)
echo Espera a que terminen TODOS los analisis, importaciones y ediciones.
echo Se conserva tu .env y tus volumenes. Este script no descarga cambios Git.
pause
docker info >nul 2>&1
if errorlevel 1 goto docker_error
docker compose config --quiet
if errorlevel 1 goto error
docker compose up -d --build
if errorlevel 1 goto error
echo.
echo Motor %CLIPFORGE_VERSION% reconstruido. Abre http://localhost:8000 y pulsa Ctrl+F5.
pause
exit /b 0
:docker_error
echo Abre Docker Desktop y espera a que termine de iniciar.
pause
exit /b 1
:error
echo La actualizacion no termino. Revisa el error mostrado arriba.
echo Consulta ACTUALIZAR-WINDOWS.md para diagnostico o recuperacion.
pause
exit /b 1
