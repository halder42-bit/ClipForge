# Actualizar tu motor en Windows 11

Los cambios publicados en la web NO cambian automáticamente el Docker de tu PC.

1. Espera a que termine cualquier trabajo activo. Descarga y extrae el ZIP nuevo.
2. Abre la carpeta ORIGINAL desde la que ejecutabas `docker compose up` (contiene tu `.env` y `compose.yaml`).
3. Copia allí el contenido del ZIP y acepta reemplazar archivos. **No cambies el nombre de esa carpeta ni borres tu `.env`.** El ZIP no contiene `.env`; solo `.env.example`. La carpeta original mantiene el mismo proyecto y los mismos volúmenes Docker.
4. Abre Docker Desktop. Haz doble clic en `actualizar.bat` dentro de la carpeta original. El archivo guarda `.env.backup`, añade variables que falten, reconstruye la imagen y repara permisos del caché de Whisper. No borra volúmenes.
5. Abre https://clipforge-online.navypoppy512.chatgpt.site y pulsa **Ctrl+F5**. Conecta con tu `APP_TOKEN` habitual. Prueba primero un video corto en Palabras clave. En Mis streams puedes abrir el trabajo fallido y pulsar Reintentar.

Si usabas `docker compose -p NOMBRE` o `COMPOSE_PROJECT_NAME`, mantén exactamente ese nombre. El actualizador debe ejecutarse con la misma configuración de Compose y desde la carpeta original. Si tus trabajos no aparecen, detente y revisa `docker compose ls`: no borres volúmenes ni vuelvas a subir todo.

## Activar Gemini

Crea tu clave en https://aistudio.google.com/apikey y edita `.env` con Bloc de notas (no `.env.example`). Configura:

```dotenv
AI_PROVIDER=gemini
GEMINI_API_KEY=TU_CLAVE_REAL
GEMINI_MODEL=gemini-2.5-flash
GEMINI_REQUEST_INTERVAL=15
```

No cambies `APP_TOKEN`. No publiques ni compartas `.env`. Usa un proyecto del nivel gratuito si no quieres facturación: el programa no puede imponer la facturación de tu cuenta Google. Verifica en AI Studio que tu proyecto y modelo tengan cuota gratuita. Google puede usar el contenido enviado en el nivel gratuito para mejorar sus productos. Solo enviamos transcripción y criterio, no el archivo de video.

Desde la carpeta original, abre PowerShell y ejecuta:

```powershell
docker compose up -d --force-recreate
```

Reconecta la página: debe indicar IA disponible: gemini. El intervalo de 15 segundos reduce la frecuencia pero NO garantiza que no se agote la cuota. Si recibes HTTP 404, elige en AI Studio un modelo habilitado y cambia `GEMINI_MODEL`. No hay cambio automático a OpenAI. El respaldo Groq solo funciona si lo configuras como se indica abajo. Si agotas la cuota, espera y pulsa Reintentar; las ventanas ya analizadas se guardan.

## Errores y recuperación

La pantalla muestra etapa, tipo de error y un diagnóstico sin las claves configuradas. El mensaje de la captura original era genérico: no permite conocer la causa exacta del fallo de ese equipo. Esta versión corrige permisos de caché en la imagen y el actualizador repara el volumen existente, limita los hilos de CPU y libera Whisper antes de exportar. No se garantiza resolver un archivo corrupto, falta de RAM, disco lleno o bloqueo de red.

La primera transcripción descarga Whisper y requiere internet. Si falta RAM, prueba `WHISPER_MODEL=base` en `.env`, reinicia con el comando anterior y reintenta. El modelo base puede transcribir con menos precisión. Los bloques ya transcritos se reutilizan: para reprocesar todo con otro modelo, crea un trabajo nuevo.

Si vuelve a fallar, abre **Ver diagnóstico del motor**. También puedes ejecutar:

```powershell
docker compose logs --tail=100 clipforge
docker compose ps -a
```

Si el contenedor se reinicia sin diagnóstico, revisa en Docker Desktop la memoria asignada y si el proceso fue detenido por falta de memoria. No uses `docker compose down -v`: borraría los volúmenes.

Para la web publicada, conserva su origen en `ALLOWED_ORIGINS`. `localhost:8000` se refiere al PC donde abres el navegador; para usarlo desde otro dispositivo necesitas configurar acceso remoto por separado.


## Nuevo en 0.3.1: respaldo también ante desconexiones

Conserva las líneas de Gemini y añade o edita estas variables en `.env` (una sola línea por variable):

```dotenv
AI_PROVIDER=gemini
AI_FALLBACK_PROVIDER=groq
GROQ_API_KEY=TU_CLAVE_DE_GROQ
GROQ_MODEL=openai/gpt-oss-120b
GROQ_REQUEST_INTERVAL=65
```

Crea tu clave en https://console.groq.com/keys . No uses la clave de Gemini en GROQ_API_KEY. No compartas las claves. Copia el ZIP nuevo dentro de la carpeta original, espera a que termine cualquier trabajo y ejecuta `actualizar.bat`. Si editas `.env` después de actualizar, ejecuta `docker compose up -d --force-recreate` para aplicar las claves.

La página debe indicar «IA disponible: gemini · respaldo automático: groq» y, al conectar, «Motor 0.3.1 conectado». Esto confirma configuración, no valida las claves contra los proveedores. Tras 3 fallos de Gemini por HTTP 429, 500, 502, 503 o 504, o 3 desconexiones/timeouts de red (incluido RemoteDisconnected), el motor envía el bloque pendiente a Groq y usa Groq para el resto de ese trabajo. Los errores de clave/permisos (400/401/403), el modelo inexistente (404), bloqueos de contenido y respuestas JSON inválidas siguen siendo errores explícitos y no activan el respaldo.

Los bloques ya completados con cualquiera de los proveedores se reutilizan al reintentar. Cada nueva ejecución intenta primero Gemini para los bloques pendientes. Si Groq también agota su cuota, el trabajo queda marcado como fallido con avance guardado: espera y usa Reintentar. No se salta contenido silenciosamente ni se declara completo un análisis interrumpido.

Groq espera 65 segundos entre solicitudes nuevas y respeta esperas breves indicadas por el proveedor. Ese intervalo no garantiza disponibilidad ni evita los límites diarios o un bloque que supere el tamaño permitido. Las dos cuentas conservan sus propias cuotas y condiciones de facturación: el motor no cambia de plan ni puede impedir cargos si tú ya habilitaste planes de pago. El respaldo envía transcripción y criterio a Groq, nunca el archivo de video. Para desactivarlo deja `AI_FALLBACK_PROVIDER=` vacío.

## Paquete 0.3.1 actualizado para el nuevo sitio

La versión 0.3.1 amplía el respaldo a desconexiones transitorias. El actualizador añade automáticamente el nuevo dominio a ALLOWED_ORIGINS, conservando los anteriores y tus claves. Conserva el modelo Gemini que ya tengas configurado; el valor por defecto para instalaciones sin modelo es gemini-2.5-flash. Si tu modelo actual funciona, no lo cambies. El cambio a Groq necesita una clave GROQ_API_KEY válida. Esta versión integra Gemini y Groq; no añade todavía Mistral, OpenRouter, Cloudflare AI ni una sección de pago.
