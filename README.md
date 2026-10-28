# ClipForge — Stream Studio

MVP privado de un solo usuario para subir streams, seleccionar momentos por voz y exportar MP4 y un ZIP con todos los clips. La interfaz publicada necesita un motor independiente: el hosting de la interfaz no ejecuta FFmpeg ni Whisper. No hay resultados de demostración presentados como reales.

## Activación en tu computador

Requisitos: Docker con Compose, disco para el archivo original más clips y ZIP, conexión para descargar dependencias/modelo. Para streams largos, usar un equipo con al menos 8 GB RAM; rendimiento depende del modelo, CPU y duración.

1. Copiar `.env.example` a `.env`.
2. Sustituir `APP_TOKEN` por una clave aleatoria. Generar con `python -c "import secrets; print(secrets.token_urlsafe(32))"`.
3. Para criterios con IA: configurar `AI_PROVIDER=gemini` y `GEMINI_API_KEY`. Ver ACTUALIZAR-WINDOWS.md para cuotas y actualización local. OpenAI sigue disponible si configuras explícitamente `AI_PROVIDER=openai` y su clave. Sin API funciona Palabras clave.
4. Ejecutar `docker compose up --build -d` en la carpeta del proyecto.
5. Abrir `http://localhost:8000`; en «Conexión del motor» usar esa dirección y el APP_TOKEN configurado.
6. Seleccionar un video. La duración se detecta automáticamente. En «Editar» puedes reproducir y recorrer la línea de tiempo, arrastrar los extremos para marcar inicio y final, y guardar el tramo. Luego escribe el criterio, configura la duración de los clips y analiza. Una vez que el archivo esté subido, puedes cerrar la página; los trabajos continúan en el servidor. Al volver, abre «Mis streams».
7. Descargar cada MP4 o el ZIP completo. «Eliminar» borra originales, transcripción y clips del trabajo.

## Recortar antes de analizar

La duración del stream no se introduce manualmente: se obtiene del archivo. Si el navegador puede reproducir el formato, el editor usa su vista previa local. Si no puede (por ejemplo, algunos archivos MPG), al abrir «Editar» se sube el original al motor, se detecta la duración con FFprobe y FFmpeg genera una vista previa MP4 ligera para poder reproducir, buscar y elegir el inicio/final. Al pulsar «Analizar», el motor reutiliza el original ya subido, evita una segunda subida y procesa únicamente el intervalo elegido. La conversión de vista previa puede tardar y necesita espacio temporal adicional; no consume tokens de Gemini.

## Conectar la interfaz publicada

Instalar el motor en una máquina/servidor con almacenamiento persistente. Protegerlo con un proxy HTTPS y añadir el origen exacto de la web a `ALLOWED_ORIGINS` (se muestra en Configuración). Configurar el proxy para subida de archivos grandes y tiempos de espera adecuados. Compose solo escucha en localhost: el proxy debe estar en ese host. No pegar GEMINI_API_KEY ni OPENAI_API_KEY en la interfaz; permanece en `.env` del servidor.

La web guarda la dirección del motor en localStorage, y APP_TOKEN solo en sessionStorage. Los enlaces de reproducción y descarga son firmados y caducan en una hora. El motor autentica todos los endpoints de trabajos. El servidor es privado y de un usuario: no incluye cuentas, cuotas por usuario ni infraestructura multiusuario. No exponer el servidor HTTP directamente a internet.

## Cómo analiza

FFmpeg extrae audio mono en bloques de 5 minutos. Faster Whisper transcribe con marcas de tiempo. El modo palabras encuentra términos/frases separados por comas, sin distinguir mayúsculas o tildes. El modo IA recorre ventanas solapadas de 5 minutos y solicita todos los momentos coincidentes en cada ventana. Se valida que las marcas estén dentro del contenido recibido, se agrega contexto, se unen solapamientos y se dividen intervalos demasiado largos. La duración mínima es objetivo: un último tramo o un video más corto puede producir clips menores. No se aplica top-N. Todos los intervalos seleccionados se exportan con H.264/AAC conservando encuadre y resolución, y se empaquetan sin recomprimir en ZIP.

No se puede garantizar detectar todos los momentos relevantes: la transcripción y el juicio semántico pueden equivocarse. El análisis es de voz, no visual ni de chat. No incluye importación por URL, subtítulos incrustados, reencuadre vertical ni edición manual de intervalos. Límite inicial: 12 horas, 20 GB, un trabajo a la vez. Una interrupción del servidor marca el trabajo incompleto como fallido; se puede reintentar si la subida se completó. El modelo Whisper se descarga la primera vez. El progreso se actualiza por segmento. Se guardan bloques de transcripción y respuestas de IA para reintentar.

## Operación

`docker compose logs -f` muestra el detalle de errores. Los datos permanecen en el volumen clips; los modelos en models. No usar `docker compose down -v` si se desean conservar. El usuario debe borrar trabajos desde la web para liberar espacio. El modo IA envía la transcripción al proveedor; el modo palabras la procesa en el equipo del motor. Procesar material propio o con permiso.

## Validación

26 pruebas automatizadas: frases, intervalos, recorte H.264/AAC real, peticiones Gemini y Groq simuladas, cambio por cuota, continuidad con cachés de ambos proveedores, cuota 429 con reintentos acotados, caché de selección, ocultación de claves, errores y recuperación por HTTP hasta descargar el ZIP. GitHub Actions verifica sintaxis de Python y JavaScript y ejecuta las pruebas automatizadas. No se ha ejecutado transcripción real ni llamada real a Gemini/Groq (requiere tus claves), ni el actualizador bajo Windows/Docker. No hubo verificación visual en navegador disponible en esta sesión. Prueba un video corto después de actualizar tu PC.

Actualización Windows: después de instalar una vez el hook local `post-merge` con `instalar-git-pull-auto.ps1`, abre Docker Desktop y ejecuta `git pull` en la carpeta original. El hook reconstruye el motor con `docker compose up -d --build`. No actualices durante un procesamiento. Si el hook no está instalado, sigue **ACTUALIZAR-WINDOWS.md**.

Fuentes técnicas: https://ai.google.dev/api/generate-content y https://github.com/SYSTRAN/faster-whisper y https://developers.openai.com/api/reference/python/resources/responses/methods/create .

## Consumo de tokens IA (0.3.2)

La web consulta `/usage` y muestra tokens de entrada/salida, total de tokens y solicitudes que el motor registra a partir de la metadata de respuestas de Gemini y Groq. El consumo del día usa fecha UTC y se guarda en el volumen `clips`; cada trabajo también conserva su consumo acumulado, visible mientras se procesa.

Los proveedores no garantizan un endpoint que devuelva el saldo diario gratuito en tokens. Cuando la respuesta incluye encabezados de rate limit, ClipForge los muestra como tokens restantes de esa ventana; no deben confundirse con la cuota diaria. Para mostrar un restante estimado, configura en el archivo local `.env` un presupuesto propio basado en la cuota que ves en la consola del proveedor:

```dotenv
GEMINI_DAILY_TOKEN_BUDGET=
GROQ_DAILY_TOKEN_BUDGET=
```

Deja el valor vacío si no tienes un presupuesto confiable. El restante estimado es presupuesto configurado menos tokens consumidos por ClipForge; no es una lectura oficial de la cuota de Google o Groq. Los contadores incluyen solicitudes hechas desde esta instancia del motor, no uso de las claves en otras aplicaciones.

## Respaldo por cuota
Con `AI_PROVIDER=gemini`, `AI_FALLBACK_PROVIDER=groq` y ambas claves, HTTP 429 persistente de Gemini activa Groq en el bloque pendiente y el resto del trabajo. Se conservan resultados completados. Consulta ACTUALIZAR-WINDOWS.md. Groq usa la API https://console.groq.com/docs/openai y JSON mode.

## Recuperación a 0.4.0

Se restaura el código de 0.4.0 conservando el historial de Git. El puerto publicado vuelve a ser 127.0.0.1:8000; el motor también escucha en 8000 dentro del contenedor. Windows debe tener disponible ese puerto para que Docker pueda arrancar. Los volúmenes clips y models y el archivo local .env se conservan. Esta recuperación retira la revisión de contexto y la adaptación de solicitudes de IA de 0.5.x.

## Corrección de sincronización (0.4.1)

La exportación conserva una referencia temporal común entre audio y video y rellena los huecos iniciales de audio con silencio. Se elimina el reinicio independiente de timestamps de ambas pistas. El corte se realiza después de decodificar para evitar saltos imprecisos en MPEG/TS; los clips situados muy adelante en streams largos pueden tardar más en exportarse. Si faltan fotogramas al inicio del original, el reproductor puede mostrar una imagen fija durante ese intervalo: no se adelanta el video para ocultarlo, pues rompería la sincronía.

Los MP4 y ZIP ya generados no cambian; hay que generar de nuevo los clips afectados. Se mantienen localhost:8000, los volúmenes y la selección de clips de 0.4.0. Validación: 39 pruebas del motor, incluidas cuatro pruebas FFmpeg con un cambio visual y un tono simultáneos (pistas alineadas, video retrasado, audio retrasado y recorte intermedio), más comprobaciones de interfaz. Dos casos reproducen el fallo con el exportador anterior. Pendiente validar el video real del usuario.
