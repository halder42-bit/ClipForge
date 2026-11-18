# ClipForge 0.10.1

Estudio privado de un solo usuario para convertir streams en clips y editar cada resultado. Interfaz HTML/CSS/JavaScript y motor Python con FFmpeg, Faster Whisper y yt-dlp. No incluye cuentas multiusuario ni base de datos SQL: guarda videos y JSON en volúmenes Docker.

## Instalar y conectar

Requisitos: Docker Desktop con Compose, espacio para originales, vistas previas, clips, versiones y ZIP; internet para descargar dependencias/modelos. Se recomiendan al menos 8 GB de RAM; la duración y el modelo afectan el rendimiento.

1. En una instalación nueva, copia `.env.example` a `.env`. En una existente **conserva tu `.env`**.
2. Configura `APP_TOKEN` con al menos 24 caracteres aleatorios. Puedes generarlo con `python -c "import secrets; print(secrets.token_urlsafe(32))"`.
3. Para IA, configura `AI_PROVIDER=gemini` y `GEMINI_API_KEY`. El modo Palabras clave funciona sin API, pero necesita Whisper local.
4. Ejecuta `docker compose up -d --build` y abre http://localhost:8000.
5. En Conexión del motor usa esa dirección y tu APP_TOKEN. Las claves de proveedores permanecen en `.env`, nunca en la interfaz.

Para actualizar, respaldar o volver a una versión anterior: [guía Windows](ACTUALIZAR-WINDOWS.md). Versiones y ramas: [GITHUB.md](GITHUB.md). Cambios de cada entrega: [CHANGELOG.md](CHANGELOG.md).

## Crear clips

- Sube un archivo local o importa un video público guardado de YouTube, Twitch o Kick. No admite directos en curso, canales, listas, cookies, contenido privado o DRM. Las plataformas pueden bloquear descargas públicas.
- Los enlaces se descargan completos, hasta 1080p; los archivos locales conservan su resolución. Límites predeterminados: 12 horas y 20 GB (`MAX_UPLOAD_GB`). Los temporales también necesitan espacio.
- Editar permite elegir el tramo antes del análisis. La duración se detecta automáticamente. Los formatos que el navegador no reproduce usan una vista previa generada por el motor; el original subido se reutiliza.
- Escribe palabras/frases o un criterio semántico; configura mínimo/máximo entre 5 y 300 segundos y contexto de 0 a 30 segundos a cada lado. El mínimo es un objetivo, no una garantía para videos/tramos cortos.
- FFmpeg extrae audio por bloques de 5 minutos; Whisper transcribe; la selección por IA utiliza ventanas solapadas de 5 minutos. Se unen coincidencias solapadas y se dividen intervalos largos, sin un top-N fijo.
- Descarga cada MP4 H.264/AAC o el ZIP. Puedes cerrar la página cuando termine la subida; al volver, abre Mis streams.

La selección analiza **lo dicho**, no gestos, risas no transcritas, acciones visuales ni chat. Puede omitir momentos: revisa los clips antes de publicar.

## Editar los resultados

El asistente de calibración de plantillas muestra el video de referencia en una vista previa de salida. Ajusta los controles y arrastra el título y el PNG para ubicarlos; puedes crear una plantilla sin análisis de IA. El modo local mide formato, FPS y bandas, y la vista previa permite fijar manualmente el resto.

[Guía de plantillas desde una referencia 0.10.0](EDICION-0.10.0.md). [Guía del editor 0.9.1](EDICION-0.9.1.md): elección exclusiva entre skill, plantilla o edición manual; ajustes de la skill editables antes de exportar; fondo de título cuadrado o redondeado que se adapta al texto; mayúsculas de subtítulos y logo de hasta 100%. Vista previa de composición; exportación vertical 1080×1920, horizontal 1920×1080 o cuadrada 1080×1080, 60 fps por defecto y 30 opcional. Original conserva su resolución hasta 1920 px. Las versiones editadas no reemplazan el clip ni su ZIP.

Importación local de recetas MD/TXT/JSON, con ajustes reconocidos y avisos. Referencias de video hasta 2 minutos/200 MB: el análisis local detecta formato, cadencia y bandas; el análisis visual usa el proveedor principal y respaldos (Gemini, modelos visuales de Groq, Cloudflare, OpenRouter u OpenAI según configuración), con máximo de 10 s por proveedor visual y 60 s para toda la interpretación. Si falla la IA, se conserva la propuesta local. Solo se guardan los controles inferidos o marcados manualmente; los no detectados se omiten. Una plantilla sin estilo de subtítulos no agrega subtítulos al editar. La barra de progreso aparece debajo del botón de análisis. El PNG se selecciona aparte: el MP4 no conserva las capas originales ni el archivo del logo.

Limpieza de silencios por volumen con FFmpeg, sin IA; muletillas por coincidencia de palabras con Whisper local. Audio/video se cortan juntos y se recalculan tiempos de subtítulos. Revisa el resultado para evitar cortar palabras necesarias. Importa texto SRT/VTT y estilos JSON/ASS adaptados; los paquetes propietarios de CapCut no son compatibles. No hay seguimiento de hablantes, música, B-roll, transiciones complejas ni superresolución.

## Proveedores y consumo

Desde 0.7.2 se retiró la integración directa con Mistral. Las listas de respaldo antiguas omiten automáticamente ese proveedor, aunque conserven su clave. Si era tu proveedor principal, cambia `AI_PROVIDER` por uno admitido. No necesitas editar una lista de respaldos antigua para actualizar. El modelo servido por Cloudflare conserva su configuración y utiliza exclusivamente la API y clave de Cloudflare.

La cadena predeterminada es Gemini → Groq → Cloudflare → OpenRouter. `AI_FALLBACK_PROVIDERS` prevalece sobre la antigua variable singular; vacío desactiva respaldos. Se omiten proveedores sin claves. Solo se usa el siguiente ante cuota agotada o fallo temporal; autenticación, configuración o respuesta inválida producen un error explícito. Los bloques ya completados se conservan para reintentar. OpenAI sigue disponible si se configura expresamente como principal.

El panel no representa saldo oficial: usa metadata de respuestas y, si defines presupuestos diarios, calcula estimaciones. Contadores diarios en UTC. La cuota de Cloudflare en neuronas no equivale a tokens. El backend también contabiliza OpenAI, sin tarjeta dedicada en la interfaz.

Modelos, claves e intervalos: `.env.example`. Configurar una clave no verifica su validez. `docker compose exec clipforge python server/check_providers.py` muestra configuración sin llamadas; añadir `--test` hace una solicitud real por proveedor. El uso de planes gratuitos depende de tu cuenta; ClipForge no controla la facturación. OpenRouter está restringido a rutas gratuitas.

## Borrar y recuperar espacio

- **Eliminar clip:** borra ese MP4, su miniatura y todas sus versiones editadas; reconstruye el ZIP con los clips restantes. Conserva el stream y los demás clips.
- **Eliminar stream:** borra original, transcripción, cachés, clips, ZIP y todas sus versiones editadas.
- Se bloquea el borrado si una edición asociada está en curso o en cola. Las bibliotecas de skills/plantillas y las referencias se conservan.
- En **Mis streams → Espacio de versiones antiguas → Revisar archivos huérfanos** se muestran versiones sin original, su tamaño y motivo. Marca las que quieras y confirma. La actualización y la consulta no borran datos. El servidor vuelve a comprobar el listado antes de limpiar. Los tamaños son suma de archivos, no garantía de espacio físico liberado (por ejemplo, enlaces duros).
- Los datos ilegibles o de relación incierta no se eliminan automáticamente. Si una operación falla por permisos/disco puede haber borrado parte de las versiones; se informa del fallo y se puede reintentar.

**Volver al código anterior no recupera archivos eliminados. Haz respaldo antes de borrar contenido importante.**

## Operación y seguridad

Los datos están en el volumen `clips` (`/data`), las ediciones en `/data/editing`, y los modelos en `models`. No uses `docker compose down -v`. Un worker procesa análisis y ediciones; otro prepara importaciones/vistas previas. Los trabajos interrumpidos por reinicio se marcan fallidos. Análisis con subida completa permite Reintentar reutilizando cachés; una edición interrumpida necesita otra versión.

Compose publica solo `127.0.0.1:8000`. Para acceso remoto necesitas HTTPS/proxy y el origen exacto en `ALLOWED_ORIGINS`, límites de subida y tiempos adecuados. No expongas HTTP directamente. La interfaz recuerda el endpoint en localStorage y APP_TOKEN en sessionStorage. Los enlaces de archivos son firmados y caducan en una hora. No compartas `.env`, respaldos o tokens. El material enviado a proveedores es transcripción/criterio, o fotogramas cuando solicitas analizar referencias.

## Comprobaciones

```sh
python -m compileall -q server
python -m unittest discover -s server -v
node --check dist/app.js
node --check dist/editing.js
node --check dist/storage.js
node test_frontend.cjs
node test_editing_frontend.cjs
node test_storage_frontend.cjs
```

Requieren FFmpeg, DejaVu, Python y dependencias de transporte de `server/requirements.txt`. Las pruebas usan APIs/transcripciones simuladas y medios sintéticos; no sustituyen validar tus claves, enlaces y videos reales. Hay una diferencia preexistente en `test_z_export_pads_delayed_video_start` con FFmpeg 7.1.5: el inicio de la pista de video no satisface el relleno esperado; las cuatro pruebas de eventos A/V pasan. CI usa Ubuntu 24.04/FFmpeg 6.1.1. 0.9.0 separa las modalidades de edición y añade controles de título, subtítulos y tamaño de logo. 0.8.2 permite eliminar skills y plantillas personales con confirmación. 0.8.1 corrige la lectura de recetas Markdown descriptivas y muestra progreso durante la importación. 0.8.0 amplía el render de ediciones individuales; no modifica el exportador de clips del análisis.

Guías antiguas: [archivo histórico](docs/historico/README.md). No deben usarse como configuración vigente.
