# ClipForge 0.18.2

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
- FFmpeg extrae audio por bloques de 5 minutos; Whisper transcribe; la selección por IA utiliza bloques de 3 minutos, con 20 s de solapamiento y hasta dos bloques simultáneos. Se unen coincidencias solapadas y se dividen intervalos largos, sin un top-N fijo.
- Descarga cada MP4 H.264/AAC o el ZIP. Puedes cerrar la página cuando termine la subida; al volver, abre Mis streams.

La selección analiza **lo dicho**, no gestos, risas no transcritas, acciones visuales ni chat. Puede omitir momentos: revisa los clips antes de publicar.

## Editar los resultados

Al pulsar **Editar** se abre el recorte. Define el inicio y el final con los marcadores o los campos de segundos y pulsa **Siguiente**. La segunda pantalla muestra todas las plantillas en tarjetas y separa **Elegir**, **Crear**, **Editar** y **Eliminar**.

- **Elegir**: selecciona una tarjeta y aplica la plantilla. Primero se analizan y cortan las pausas; después se genera el video con el estilo y las capas guardadas. El resultado abre en la timeline, conservando los segmentos editables y restaurables.
- **Crear**: abre únicamente el tramo seleccionado, sin capas ni subtítulos añadidos. Configura formato/subtítulos y añade texto, imágenes, objetos, videos superpuestos o música. Pulsa **Guardar plantilla** en la cabecera del editor, escribe un nombre y guarda. Puedes elegir la portada con **Capturar este fotograma**; al crear una plantilla se intenta capturar la vista actual.
- **Editar**: abre una plantilla en la timeline. Las personales se actualizan sin cambiar su identificador; las incluidas se editan como una copia. Si otra ventana cambió la plantilla, el servidor avisa antes de sobrescribirla.
- **Eliminar**: pide confirmación y elimina solo la receta personal. Conserva las imágenes y los videos exportados.

Busca por nombre o filtra **Mis plantillas / Incluidas**. Cada tarjeta muestra una portada o un esquema gráfico, su nombre completo y los tipos de capas. Al seleccionarla ves los recursos que utiliza. Si falta un archivo, se indica su nombre antes del análisis; edita la plantilla para sustituirlo o quitarlo. La app vuelve a comprobarlo al pulsar Editar con esta plantilla.

La portada se conserva al modificar una plantilla. Puedes capturar otra después de mover el cabezal o quitarla para usar el esquema. El esquema representa los elementos del estilo, incluso los que aparecen en momentos distintos; no es un fotograma exacto. Para una portada con los subtítulos automáticos finales, genera **Actualizar resultado**, elige un fotograma y captúralo.

Las capas se guardan con tiempos proporcionales al tramo y se adaptan al aplicar la plantilla a otro clip. Los silencios se calculan de nuevo para ese clip: no se reutilizan cortes de otro video. Las plantillas anteriores, que contienen solo ajustes, siguen siendo compatibles.

**Clips Fuego Sencillos** conserva el video completo en 9:16, elimina pausas, genera subtítulos blancos en MAYÚSCULAS de hasta dos palabras y coloca el logo KICK FuegoB23 debajo. Tras modificar cortes, capas o estilo, la vista vuelve al modo de ajuste. **Actualizar resultado** genera el MP4 con todas las instrucciones para revisarlo; si no haces cambios después, **Exportar** reutiliza ese mismo resultado. El botón **Retomar mi borrador guardado** recupera el recorte y la composición al abrir el clip.

### Editor de pantalla completa

El editor ocupa el navegador: recursos a la izquierda, vista previa al centro, ajustes a la derecha y pistas abajo. La timeline muestra el tiempo final sin huecos; los recortes de cada bloque conservan el reloj del original. El video principal mantiene su audio vinculado.

- Arrastra bloques para mover capas o cambiar el orden del video principal. Los bordes recortan su duración. Selecciona un bloque para ajustar posición, tamaño, opacidad, volumen o inicio dentro de un recurso.
- Divide en el cabezal, duplica y elimina. Arrastra el cabezal o pulsa la regla para buscar. El zoom y Ajustar cambian cuánto tiempo se ve; Magnetismo alinea bordes y cabezal.
- Atajos: Espacio reproduce/pausa; Ctrl+Z deshace; Ctrl+Y o Ctrl+Mayús+Z rehace; Ctrl+B divide; Ctrl+D duplica; Supr elimina. Al escribir en un campo los atajos del editor se suspenden.
- Importa imágenes PNG/JPG/WebP, video (máximo 200 MB) o audio (50 MB). Audio y video admiten hasta 10 minutos y se preparan localmente para el navegador. La barra muestra subida y preparación. Los recursos quedan guardados y se arrastran a las pistas.
- Añade rectángulos, recuadros redondeados y elipses. Arrastra la capa en la vista previa y usa su esquina inferior derecha para cambiar tamaño.
- Eliminar en la biblioteca pide confirmación. Una plantilla o edición activa que use el recurso bloquea su borrado con una explicación. Retira primero el recurso de la composición actual. Los MP4 exportados permanecen disponibles.
- CC · Editar subtítulos convierte los subtítulos del último resultado en bloques estáticos editables, previa confirmación. Permite corregir texto y tiempos y deshacer la conversión. Al guardar una plantilla se conserva el estilo automático, no las palabras específicas del clip.

Las plantillas nuevas guardan la composición v2, incluyendo pistas y volumen original. Las capas se adaptan proporcionalmente al nuevo video; el audio/video importado se recorta a la duración disponible, sin repetirlo automáticamente. Límites: 500 segmentos de video principal, 50 capas adicionales, 500 bloques de subtítulos, 10 minutos de salida.

La vista de ajuste reproduce la composición y sus medios. Actualizar resultado permite comprobar en el MP4 los estilos automáticos y subtítulos exactos antes de exportar. No incluye fotogramas clave, efectos de transición visual ni separación del audio original en una pista independiente.

### Cortar silencios antes de editar

Al aplicar cualquier plantilla comienza el análisis local de pausas. En una composición nueva también puedes usar **Analizar y cortar pausas**. Configura el umbral (−35 dB de inicio), la pausa mínima (0,35 s) y el respiro antes/después de la voz (100 ms). VAD y FFmpeg miden el audio, y las palabras de Whisper ayudan a proteger el habla. El análisis y la transcripción permanecen locales.

La barra bajo el botón informa de preparación, detección, transcripción y generación de la comparación. Revisa **Antes → Después** y sus duraciones. Cada tramo conservado aparece como un bloque; selecciona uno y ajusta inicio/final. La pista **PAUSAS** y el apartado **Pausas · analizar y restaurar** permiten restaurar una pausa o todas. Después de modificar cortes, pulsa **Actualizar vista previa con mis cortes** para escuchar la nueva unión.

El audio usa crossfades de 20 ms sin acortar su reloj respecto al video. Al exportar se respetan los segmentos revisados, incluidas las pausas restauradas; no se detectan/cortan por segunda vez. Las palabras ya calculadas se reutilizan para los subtítulos y para cambiar la sensibilidad. Las vistas previas de silencios muestran el recorte; el estilo y las capas se añaden en la exportación. Los errores detienen el análisis y muestran el detalle, sin reemplazar tus segmentos.

Las fases 1–5 están implementadas. La selección de IA y sus respaldos se describen a continuación. Plan y diagnóstico: [docs/fases-editor.md](docs/fases-editor.md).

## Proveedores y consumo

Desde 0.7.2 se retiró la integración directa con Mistral. Las listas de respaldo antiguas omiten automáticamente ese proveedor, aunque conserven su clave. Si era tu proveedor principal, cambia `AI_PROVIDER` por uno admitido. No necesitas editar una lista de respaldos antigua para actualizar. El modelo servido por Cloudflare conserva su configuración y utiliza exclusivamente la API y clave de Cloudflare.

La cadena configurada por defecto es Gemini → Groq → Cloudflare → OpenRouter. `AI_FALLBACK_PROVIDERS` prevalece sobre la antigua variable singular; vacío desactiva respaldos. Se omiten proveedores sin claves, incluido el principal si no tiene una. OpenAI solo participa si se configura expresamente en la cadena. No se añaden proveedores de pago ni se cambian tus claves al actualizar.

En **Crear clips → Velocidad y respaldos de IA** puedes elegir antes de crear el trabajo:

- **Tiempo por intento:** 10 s predeterminados. Un límite demasiado corto puede descartar una respuesta útil; se ve en el registro. Cada ronda de consultas de un bloque tiene 40 s, incluidas sus subdivisiones. Agotar una ronda no cancela el análisis: los bloques afectados por sobrecarga, cuota temporal, timeout o conexión quedan pendientes y se reintentan automáticamente. `AI_SELECTION_COOLDOWN_WAIT` antiguo ya no limita esa recuperación y se ignora; no necesitas editar `.env`. Whisper local, los otros bloques y FFmpeg necesitan su propio tiempo.
- **Rápido:** tras 3 s se puede adelantar otra IA, si hay un cupo libre. Gana la primera respuesta válida; se cancela la espera de las restantes. Máximo dos solicitudes en vuelo entre todos los bloques. La cancelación cierra la conexión local, pero no garantiza detener el cálculo remoto ni devolver cuota.
- **Ahorro:** espera a que termine cada intento del bloque antes del respaldo. Usa **1 bloque simultáneo** si quieres una única solicitud a la vez; con 2 pueden consultarse proveedores para bloques distintos.
- **Orden adaptativo:** combina tiempo y proporción de respuestas válidas de los últimos 20 intentos por proveedor/modelo. También puedes conservar el orden de `.env`. Solo se comparan los proveedores que tienen mediciones; no hay llamadas extra para medirlos.

Al agotar una ronda o acumular dos fallos seguidos, el proveedor entra en enfriamiento; HTTP 429 o `Retry-After` lo hacen inmediatamente. La espera inicial es de 60 s y aumenta ante fallos sucesivos hasta 300 s (o el cooldown configurado si es mayor), para evitar consultas continuas durante una caída. Si el proveedor devuelve `Retry-After`, se respeta ese plazo, aunque dure horas. Cada solicitud HTTP mantiene su límite corto. Solo hay una consulta a la vez por proveedor y dos en total.

El panel muestra **Pausa temporal de IA** y la cuenta atrás del próximo intento. No hay un máximo de rondas para fallos temporales: al recuperarse una IA, continúa el bloque pendiente y después la exportación. No se repiten los bloques terminados ni la transcripción. Puedes cerrar la página y volver desde Mis streams; el motor debe seguir encendido. Si todas las IAs siguen indisponibles, permanece esperando, sin inventar resultados ni habilitar proveedores de pago.

**Pausar análisis** permite detener voluntariamente la selección de IA, tanto en espera como durante una consulta. Conserva el avance y libera el worker al terminar la cancelación. **Continuar análisis** retoma el mismo trabajo respetando las cuotas. La pausa voluntaria persiste al recargar la página o reiniciar el motor. Este botón se ofrece durante la selección de momentos; no interrumpe Whisper ni FFmpeg.

Los errores que requieren intervención (clave, permisos, modelo, facturación HTTP 402, solicitudes rechazadas o respuestas inválidas sin alternativa válida) conservan su mensaje real. No se repiten indefinidamente solicitudes HTTP 400/422 ni JSON inválidos para el mismo bloque. **Reintentar** vuelve a comprobar configuraciones rechazadas, sin borrar cuotas ni bloques válidos. Cambiar la clave/modelo también renueva su estado.

**Análisis de IA → Ver registro** muestra proveedor, modelo, bloque, hora, duración, caché, respuesta elegida y motivo de cada fallo/cancelación. Se mantiene al cerrar la página, al reintentar y al abrir desde Mis streams; guarda las últimas 400 entradas y muestra las últimas 100. El estado y los tiempos medios de proveedores se consultan también en el panel de opciones. No se envían claves ni cabeceras de autorización a la interfaz.

Whisper sigue siendo local y sus checkpoints se reutilizan al **Reintentar** el mismo trabajo/rango: los respaldos reciben la misma transcripción con tiempos, nunca el video. No se vuelve a transcribir por cambiar de proveedor. Subir de nuevo un archivo como un trabajo distinto sí crea una transcripción independiente; no se ha añadido una caché global de audio o transcripciones.

La caché de **selección** se reutiliza entre trabajos con el mismo texto, tiempos, criterio, instrucciones, proveedor y modelo. Caduca en 7 días y se limpia al iniciar otro análisis (conserva hasta 1000 entradas previas); los checkpoints del propio trabajo permanecen. Cambiar el criterio o modelo invalida la reutilización correspondiente. Eliminar un stream elimina también las entradas globales de selección que utilizó; si otro trabajo las compartía, podrá recalcularlas o usar su propio checkpoint.

`<PROVEEDOR>_SELECTION_MODEL` permite definir un modelo de análisis diferente sin cambiar el de referencias visuales. Se conservan los modelos existentes; no se elige uno más caro automáticamente. El escalado se activa únicamente configurando `AI_SELECTION_STRONG_PROVIDER` y `AI_SELECTION_STRONG_MODEL`: debe pertenecer a tu cadena habilitada y solo se consulta tras una respuesta inválida. Una lista vacía válida es un resultado, no una razón para gastar otra llamada. No se intenta adivinar si una respuesta válida es «poco inteligente».

Los valores de `.env.example` funcionan como valores iniciales; **no necesitas reemplazar tu `.env` para actualizar**. `GEMINI_SELECTION_TIMEOUT`, `GROQ_SELECTION_TIMEOUT`, etc. pueden fijar límites por proveedor y prevalecen sobre el valor general. Los antiguos `*_REQUEST_INTERVAL` ya no añaden pausas a la selección. Los ajustes elegidos en la web quedan guardados con cada trabajo y se conservan al reintentar. El análisis visual de referencias y el editor mantienen sus rutas anteriores.

El panel no representa saldo oficial: usa metadata de respuestas y, si defines presupuestos diarios, calcula estimaciones. Contadores diarios en UTC. La cuota de Cloudflare en neuronas no equivale a tokens. El backend también contabiliza OpenAI, sin tarjeta dedicada en la interfaz.

Modelos, claves y límites: `.env.example`. Configurar una clave no verifica su validez. `docker compose exec clipforge python server/check_providers.py` muestra configuración sin llamadas; añadir `--test` hace una solicitud real por modelo configurado, con el límite corto de selección. El uso de planes gratuitos depende de tu cuenta; ClipForge no controla la facturación. OpenRouter está restringido a rutas gratuitas.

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
node --check dist/studio.js
node --check dist/timeline-model.js
node --check dist/storage.js
node test_ai_frontend.cjs
node test_frontend.cjs
node test_editing_frontend.cjs
node test_storage_frontend.cjs
node test_timeline_model.cjs
```

Navegador real, después de instalar Playwright y Chromium: `node test_editor_browser.cjs` y `node test_studio_browser.cjs
node test_ai_browser.cjs`. Ambos usan un motor aislado y guardan capturas en `test-artifacts/`. La importación y reproducción de medios son reales; los trabajos de análisis/render del navegador usan respuestas controladas. `server/test_studio.py` comprueba la exportación real con FFmpeg, muestras de audio, píxeles, orden de capas y sincronía de segmentos reordenados.

Requieren FFmpeg, DejaVu, Python y dependencias de transporte de `server/requirements.txt`. Las pruebas usan APIs/transcripciones simuladas y medios sintéticos; no sustituyen validar tus claves, enlaces y videos reales. Hay una diferencia preexistente en `test_z_export_pads_delayed_video_start` con FFmpeg 7.1.5: el inicio de la pista de video no satisface el relleno esperado; las cuatro pruebas de eventos A/V pasan. CI usa Ubuntu 24.04/FFmpeg 6.1.1. 0.9.0 separa las modalidades de edición y añade controles de título, subtítulos y tamaño de logo. 0.8.2 permite eliminar skills y plantillas personales con confirmación. 0.8.1 corrige la lectura de recetas Markdown descriptivas y muestra progreso durante la importación. 0.8.0 amplía el render de ediciones individuales; no modifica el exportador de clips del análisis.

Guías antiguas: [archivo histórico](docs/historico/README.md). No deben usarse como configuración vigente.
