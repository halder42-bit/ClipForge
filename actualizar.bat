@echo off
setlocal
cd /d "%~dp0"
echo ClipForge 0.3.1 - Actualizar motor local
if not exist .env (
  echo ERROR: Copia estos archivos dentro de la carpeta ORIGINAL del motor, donde esta tu .env.
  echo No se modifico nada. No crees otro proyecto Docker para actualizar.
  pause
  exit /b 1
)
echo Antes de continuar, espera a que no haya videos procesandose.
echo Se conservaran tu .env y los volumenes de Docker. No se borraran videos.
pause
docker info >nul 2>&1
if errorlevel 1 goto docker_error
copy /y .env .env.backup >nul
if errorlevel 1 goto error
powershell -NoProfile -Command "$p=Join-Path (Get-Location) '.env'; $lines=[IO.File]::ReadAllLines($p); $origin='https://clipforge-online.navypoppy512.chatgpt.site'; $found=$false; $lines=@($lines | ForEach-Object { if ($_ -match '^ALLOWED_ORIGINS=') { $found=$true; $v=$_.Substring(16).Trim().Trim([char]34).Trim([char]39); $items=@($v.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ }); if ($items -notcontains $origin) { $items += $origin }; 'ALLOWED_ORIGINS='+($items -join ',') } else { $_ } }); if (-not $found) { $lines += 'ALLOWED_ORIGINS=http://localhost:8000,'+$origin }; [IO.File]::WriteAllLines($p,$lines,(New-Object Text.UTF8Encoding($false)))"
if errorlevel 1 goto error
echo.>>.env
findstr /b /c:"AI_PROVIDER=" .env >nul || echo AI_PROVIDER=gemini>>.env
findstr /b /c:"GEMINI_API_KEY=" .env >nul || echo GEMINI_API_KEY=>>.env
findstr /b /c:"GEMINI_MODEL=" .env >nul || echo GEMINI_MODEL=gemini-2.5-flash>>.env
findstr /b /c:"GEMINI_REQUEST_INTERVAL=" .env >nul || echo GEMINI_REQUEST_INTERVAL=15>>.env
findstr /b /c:"AI_FALLBACK_PROVIDER=" .env >nul || echo AI_FALLBACK_PROVIDER=groq>>.env
findstr /b /c:"GROQ_API_KEY=" .env >nul || echo GROQ_API_KEY=>>.env
findstr /b /c:"GROQ_MODEL=" .env >nul || echo GROQ_MODEL=openai/gpt-oss-120b>>.env
findstr /b /c:"GROQ_REQUEST_INTERVAL=" .env >nul || echo GROQ_REQUEST_INTERVAL=65>>.env
docker compose config --quiet
if errorlevel 1 goto error
docker compose build
if errorlevel 1 goto error
docker compose stop clipforge
if errorlevel 1 goto error
docker compose run --rm --no-deps --user root --entrypoint sh clipforge -c "mkdir -p /home/clipper/.cache /data && chown -R clipper:clipper /home/clipper/.cache /data"
if errorlevel 1 goto error
docker compose up -d --force-recreate clipforge
if errorlevel 1 goto error
echo.
echo Actualizacion 0.3.1 terminada. Abre https://clipforge-online.navypoppy512.chatgpt.site y pulsa Ctrl+F5.
echo Para Gemini: edita .env, configura AI_PROVIDER=gemini y GEMINI_API_KEY.
echo Despues ejecuta: docker compose up -d --force-recreate
pause
exit /b 0
:docker_error
echo Abre Docker Desktop y espera a que termine de iniciar.
pause
exit /b 1
:error
echo La actualizacion no termino. Revisa el error mostrado arriba.
echo Para intentar iniciar el motor: docker compose up -d
pause
exit /b 1
