> Archivo histórico de 0.7.0. No usar como guía de actualización vigente. Consulta [README actual](../../README.md).

# ClipForge 0.6.0 — configuración en Windows

Esta actualización se ejecuta en **http://localhost:8000**, desde Docker Desktop. No publica cambios en chatgpt.site. No cambia el puerto ni elimina los trabajos guardados.

## 1. Actualizar el proyecto

Espera a que termine cualquier análisis y abre Docker Desktop. En PowerShell:

```powershell
cd C:\PROYECTOS\clipforge-source\clipforge
git pull
notepad .env
```

Si instalaste el hook, git pull reconstruye Docker. Aun así, al editar .env debes recrear el contenedor en el paso 4. No copies .env.example encima de tu .env: perderías tus claves y APP_TOKEN. Conserva tus valores de Gemini, Groq, APP_TOKEN, WHISPER_MODEL y ALLOWED_ORIGINS. No uses `docker compose down -v`.

## 2. Obtener las nuevas claves gratuitas

**Mistral:** entra en https://console.mistral.ai/ y mantén la organización en **Free mode** (sin activar pago por uso). En API Keys → Create new key, crea una clave para ClipForge y cópiala. Su disponibilidad y límites dependen de tu cuenta; Free no significa ilimitado. Documentación: https://docs.mistral.ai/getting-started/quickstarts/studio/activate-and-generate-api-key

**Cloudflare:** entra en https://dash.cloudflare.com/ y usa **Workers Free**. Abre Workers AI → Use REST API → Create a Workers AI API Token. Guarda el token y el Account ID que muestra esa pantalla (32 caracteres hexadecimales). Usa la plantilla de Workers AI; si haces un token personalizado necesita Workers AI Read y Edit para esa cuenta. No hace falta comprar un dominio ni desplegar un Worker. La cuota gratuita se mide en neuronas, no en tokens. Workers Paid puede cobrar excedentes; no lo actives si quieres mantenerlo gratuito. Guía: https://developers.cloudflare.com/workers-ai/get-started/rest-api/ . Precios: https://developers.cloudflare.com/workers-ai/platform/pricing/

**OpenRouter:** entra en https://openrouter.ai/settings/keys y crea una API key. No necesitas comprar créditos para usar los modelos gratuitos disponibles. Mantén `OPENROUTER_MODEL=openrouter/free`; el motor restringe este respaldo a rutas gratuitas y precio máximo cero. No elijas modelos de pago. La disponibilidad y los límites gratuitos pueden variar. Router: https://openrouter.ai/openrouter/free

Guarda las claves solo en tu .env local; no las pegues en la web ni en GitHub. APP_TOKEN es la clave de conexión de ClipForge, distinta de estas claves.

## 3. Editar .env

Añade o modifica **una sola línea por variable**. Sustituye las claves de ejemplo; si aún no tienes una, deja su valor vacío. Conserva las claves actuales de Gemini y Groq.

```dotenv
AI_PROVIDER=gemini
AI_FALLBACK_PROVIDERS=groq,mistral,cloudflare,openrouter

MISTRAL_API_KEY=TU_CLAVE_MISTRAL
MISTRAL_MODEL=mistral-small-latest
MISTRAL_REQUEST_INTERVAL=2

CLOUDFLARE_ACCOUNT_ID=TU_ID_DE_CUENTA
CLOUDFLARE_API_TOKEN=TU_TOKEN_WORKERS_AI
CLOUDFLARE_MODEL=@cf/mistralai/mistral-small-3.1-24b-instruct
CLOUDFLARE_REQUEST_INTERVAL=2

OPENROUTER_API_KEY=TU_CLAVE_OPENROUTER
OPENROUTER_MODEL=openrouter/free
OPENROUTER_REQUEST_INTERVAL=4
```

Puedes eliminar la línea antigua `AI_FALLBACK_PROVIDER=groq`: la nueva plural tiene prioridad. Para desactivar todos los respaldos, define `AI_FALLBACK_PROVIDERS=`. Una clave vacía omite ese proveedor. Cloudflare requiere tanto token como Account ID. Guarda y cierra el bloc de notas.

El orden es Gemini → Groq → Mistral → Cloudflare → OpenRouter. Solo entra el siguiente cuando el anterior agota cuota o no está disponible temporalmente; no se ejecutan juntos. Un error de clave/permisos se muestra para corregirlo. Si todos agotan cuota, se guarda el avance para Reintentar. El programa no compra saldo ni activa planes; no puede impedir la facturación de una cuenta que tú hayas configurado previamente como de pago.

## 4. Reconstruir y aplicar las claves

En la misma carpeta:

```powershell
docker compose up -d --build --force-recreate
docker compose ps
docker compose exec clipforge python server/check_providers.py
```

Debe aparecer el servicio clipforge activo con puerto 8000. El diagnóstico muestra orden y modelos, nunca las claves. «Configurado» confirma que existe una clave, **no** que el proveedor la acepte.

Opcionalmente puedes validar ahora todas las claves con una solicitud pequeña por proveedor:

```powershell
docker compose exec clipforge python server/check_providers.py --test
```

Esta prueba sí consume una petición de cada API configurada, incluso de los respaldos. No cambia su prioridad. Debe decir «API verificada» para cada una; si muestra cuota agotada, espera su renovación; si muestra clave/permisos, corrige ese proveedor. Durante el uso normal los respaldos no reciben solicitudes hasta que hacen falta.

Abre http://localhost:8000 y pulsa Ctrl+F5. La web y el motor deben indicar **0.6.0**. Conecta usando tu APP_TOKEN habitual. El texto de criterio IA muestra los respaldos configurados y Consumo de IA muestra los cinco proveedores.

## 5. Crear clips desde un enlace

1. En Añade tu stream, selecciona **Pegar enlace**.
2. Pega el enlace de un video público de YouTube o de un directo ya guardado de Twitch/Kick.
3. Pulsa **Importar video**. El motor descarga el video completo (hasta 1080p) y prepara la vista previa; la duración depende del tamaño, conexión y plataforma. Puedes cancelar la importación.
4. Cuando diga Listo, pulsa **Editar** y mueve los marcadores de inicio y final si quieres procesar solo un tramo. Guarda la selección.
5. Escribe tu criterio, ajusta duraciones y pulsa **Analizar stream**.
6. Revisa, reproduce y descarga los clips. El archivo ya importado se reutiliza, no se vuelve a subir.

Formatos de enlace:

- YouTube: `https://www.youtube.com/watch?v=ID` o `https://youtu.be/ID` (también /live/ID cuando ya es grabación).
- Twitch: `https://www.twitch.tv/videos/ID`.
- Kick: `https://kick.com/CANAL/videos/ID-DEL-VIDEO`.

No uses la página principal del canal. No se admiten directos en curso, videos privados, restringidos por login/DRM o listas completas. Algunas plataformas pueden bloquear la descarga aun siendo pública. En esos casos usa **Subir archivo**, que sigue disponible. No requiere API de YouTube, Twitch o Kick ni servicio de descarga de pago. Usa videos propios o con permiso.

El límite es 12 horas y MAX_UPLOAD_GB (20 GB por defecto; los temporales de descarga cuentan). Necesitas espacio para original, vista previa y clips. Importar no consume tokens IA; transcribir/seleccionar comienza al pulsar Analizar. Seleccionar un tramo reduce lo analizado, pero no descarga solo ese tramo.

## Si algo falla

- Ver diagnóstico: `docker compose logs --tail=80 clipforge`.
- Aparece la interfaz anterior: comprueba `git pull`, reconstrucción y Ctrl+F5; abre localhost:8000.
- Sin respaldo en la pantalla: comprueba las claves y la variable plural; después recrea el contenedor.
- API inválida: usa el diagnóstico `--test`; no compartas las claves para solucionar el error.
- Enlace bloqueado o no disponible: prueba el enlace directo al VOD; si persiste, sube el archivo. Las plataformas cambian y yt-dlp puede necesitar actualización; reconstruir sin caché actualiza la dependencia dentro del rango admitido: `docker compose build --no-cache`, después `docker compose up -d`.
- Si cierras la web durante la importación, el servidor sigue. Al reconectar al mismo motor en el mismo navegador se recupera el estado. Si reinicias Docker durante una descarga, vuelve a importar el enlace.

Pruebas incluidas: cadena de proveedores con APIs simuladas, procesamiento de un enlace con descarga simulada y FFmpeg real, límites/cancelación, subida local, edición del tramo, clips y sincronización. No sustituyen la verificación con tus claves y enlaces reales en Docker Desktop.
