# Actualizar y recuperar ClipForge en Windows

Versión vigente: **0.18.2**. Ejecuta todo en la carpeta ORIGINAL del proyecto, donde están `.env` y `compose.yaml`, con Docker Desktop abierto. Conserva el mismo nombre de proyecto Compose y los mismos volúmenes. Espera a que terminen importaciones y ediciones; termina o pausa el análisis de IA antes de reconstruir el motor.

## Actualizar

```powershell
git status --short
git switch main
git pull --ff-only
docker compose up -d --build
docker compose ps
```

Si hay cambios locales, consérvalos antes de cambiar de rama; no uses reset/clean para descartarlos. Si tienes el hook instalado con `instalar-git-pull-auto.ps1`, un pull con cambios ya reconstruye Docker. La reconstrucción manual también sirve si el hook no está instalado o el pull no trajo cambios. Abre http://localhost:8000 y pulsa Ctrl+F5: interfaz y motor deben mostrar 0.18.2.

`actualizar.bat` reconstruye el código ya descargado, conserva `.env` y muestra la versión desde VERSION. No descarga cambios Git ni agrega claves/orígenes a tu configuración. Si cambias `.env`, aplica `docker compose up -d --force-recreate`. No uses `docker compose down -v`.

## Respaldar datos antes de eliminar contenido

Esta actualización no migra datos ni elimina huérfanos automáticamente. Para guardar una copia consistente del volumen de datos (incluye videos y ediciones) y de `.env`, con todos los trabajos terminados:

```powershell
$clipBackup = Join-Path (Get-Location) ('backups\'+(Get-Date -Format yyyyMMdd-HHmmss))
New-Item -ItemType Directory -Force $clipBackup
Copy-Item .env (Join-Path $clipBackup '.env')
docker compose stop clipforge
docker compose run --rm --no-deps --user root --volume "${clipBackup}:/backup" --entrypoint tar clipforge -czf /backup/clipforge-data.tar.gz -C /data .
$clipBackupResult = $LASTEXITCODE
docker compose up -d
if ($clipBackupResult -ne 0) { throw 'El respaldo no terminó; no borres contenido.' }
```

Necesitas espacio suficiente. Comprueba que el archivo existe y puede listarse con `tar -tzf` antes de depender de él. Contiene material privado; no lo subas a GitHub. La caché de modelos no se incluye porque se puede descargar de nuevo. Estos comandos requieren validación en tu instalación Windows/Docker.

## Comprobar la fase 5

Conserva tus claves actuales. Abre **Crear clips → Velocidad y respaldos de IA**: el valor inicial es 10 s. El modo Rápido puede consumir cuota de dos solicitudes; Ahorro con 1 bloque evita la carrera. Los antiguos intervalos de 15/65 s ya no se usan para sacar clips. El límite es por intento, no para toda la transcripción/renderización del stream.

Analiza un tramo corto con criterio de IA y abre **Ver registro**. Debe mostrar los intentos y sus tiempos; un fallo de cuota debe omitir ese proveedor y conservar los bloques terminados. Puedes cerrar y volver desde Mis streams sin perder el registro. Si todos tienen fallos temporales, debe aparecer una cuenta atrás y seguir reintentando automáticamente. No cambies ni invalides claves reales solo para probar fallos.

## Recuperar un análisis detenido (0.18.2)

Actualiza, recarga con Ctrl+F5 y abre el stream en **Mis streams**. Si quedó detenido con una versión anterior, pulsa **Reintentar sin subir de nuevo** una sola vez. Conserva la transcripción y las selecciones anteriores. Desde 0.18.2, sobrecargas HTTP 503, cuotas HTTP 429, fallos de conexión y tiempos agotados dejan el trabajo pendiente con un próximo intento automático, sin el antiguo máximo de dos intentos/120 s. No necesitas cambiar `.env` ni borrar archivos de estado.

Comprueba lo siguiente:

1. En una pausa temporal, el análisis debe seguir activo y mostrar los bloques completados y una cuenta atrás. No debe pedir Reintentar.
2. Al recuperarse un proveedor, debe avanzar desde el bloque pendiente y exportar al completar todos los bloques. El registro identifica cada intento y su resultado.
3. Cierra y vuelve a abrir la página: debe conservar el análisis activo y su avance.
4. Pulsa **Pausar análisis** si quieres detenerlo tú. Después debe aparecer **Continuar análisis**; al pulsarlo, retoma el avance guardado sin omitir `Retry-After`.
5. Una clave/modelo/facturación rechazados en todos los respaldos siguen mostrando un error real que necesita corregirse. Esperar no arregla credenciales inválidas.

Si apagas o reconstruyes el motor durante un análisis activo, conserva los checkpoints, pero tendrás que reanudarlo desde Mis streams. La recuperación continua se refiere a fallos temporales de las IAs mientras el motor está funcionando.

Puedes volver al código 0.18.1 con `git switch --detach v0.18.1` y `docker compose up -d --build`, aunque reaparecerá el límite de recuperación anterior. Las etiquetas se conservan y los datos siguen siendo compatibles.

## Volver al selector anterior (0.17.0)

Con los trabajos terminados y tus cambios locales conservados:

```powershell
git fetch origin --tags
git switch --detach v0.17.0
docker compose up -d --build
```

Esto conserva los volúmenes. 0.18.0 añade estado y cachés de IA, sin migrar plantillas ni medios. Volver a 0.17.0 recupera el selector anterior (incluidas sus esperas largas) y conserva las funciones del editor y las plantillas de la fase 4. Los archivos nuevos de diagnóstico se ignoran en esa versión. Las ediciones MP4 permanecen disponibles. Al regresar a 0.18.0 se recupera el motor nuevo.

## Recuperación histórica del código 0.7.0

Históricamente, la 0.9.0 separa el modo skill, plantilla y manual; añade fondo de título, formato de mayúsculas de subtítulos y logo de hasta 100%. La versión anterior a 0.9.0 era v0.8.2. Para volver a 0.7.0, usa las recetas anteriores o incorporadas, porque las nuevas no son compatibles. Consulta EDICION-0.9.0.md. Las etiquetas de versión son inmutables; se crean tras aprobar las comprobaciones de main. Existe también la rama de recuperación `recovery/v0.7.0`. Antes de cambiar, termina los trabajos y comprueba que no tengas cambios locales sin guardar.

```powershell
git fetch origin --tags
git switch --detach v0.7.0
docker compose up -d --build
```

Si todavía no está disponible la etiqueta, usa el commit exacto de recuperación:

```powershell
git switch --detach 3bb12edd7e0dc8a487e6551a7aeb0878a1d0c2ee
docker compose up -d --build
```

Esto no modifica main ni borra los volúmenes. Recarga la web. Para regresar a la versión vigente:

```powershell
git switch main
git pull --ff-only
docker compose up -d --build
```

Cambiar de versión no recupera archivos borrados. Restaurar un respaldo de datos es una operación separada que debe planificarse para no sobrescribir trabajo posterior. Tampoco fija automáticamente las versiones de dependencias descargadas al reconstruir; si necesitas conservar el entorno Docker exacto, guarda además la imagen usada.

## Diagnóstico

```powershell
docker compose logs --tail=100 clipforge
docker compose exec clipforge python server/check_providers.py
```

El diagnóstico de proveedores sin `--test` no consume solicitudes. No compartas claves ni tu `.env`. Si no aparecen tus trabajos, comprueba `docker compose ls` y el nombre del proyecto; no borres volúmenes ni vuelvas a subir todo. Si falta RAM, considera `WHISPER_MODEL=base`; los bloques ya transcritos se reutilizan al reintentar.
