# Mejora del editor por fases

Base revisada: 0.13.0, commit 4a289b898f4a888511b1f544e9c2860cf9a2ef46.
La entrega 0.14.0 implementa únicamente la fase 1. Esperar la confirmación del
usuario al final de cada fase antes de iniciar la siguiente.

## Diagnóstico del código anterior

El corte se hacía dentro de Editor.render, después de la edición manual, y no
devolvía sus decisiones a la timeline. Los controles de silencio estaban fuera
del flujo principal. El VAD usaba la pausa mínima para agrupar voz, mientras
silence_db solo intervenía en el respaldo por volumen. Whisper subtitulaba
después del corte: las palabras no protegían los límites de detección.
La concatenación no suavizaba audio; los errores de FFmpeg pasaban por un
ejecutor de descargas que podía mostrar un mensaje sobre videos privados.

Estos son defectos comprobados en el código, no una medición de la precisión
en el audio de los streams del usuario. La aceptación debe incluir un clip real.

La selección de momentos con IA seguía usando timeout de 120 s por intento y
hasta tres intentos en algunos proveedores. Gemini añadía esperas de 10/20 s
por conexión o 20/40 s por errores temporales. Groq podía esperar hasta 120 s
entre reintentos. semantic_hits procesaba bloques secuencialmente y añadía
intervalos predeterminados de 15 s para Gemini y 65 s para Groq.
Los 10 s anteriores solo se aplicaban a las referencias visuales del editor.

## Fases y aceptación

| Fase | Trabajo | Resultado para confirmar |
| --- | --- | --- |
| 1. Silencios | VAD + volumen + palabras; parámetros; crossfade de 20 ms; segmentos; restauración; comparación; errores | Los cortes se ven antes de exportar, se pueden restaurar y el MP4 respeta el resultado revisado |
| 2. Flujo | Editar → recorte → tarjetas y gestión de plantillas → resultado en timeline; Crear abre composición limpia con el clip | Recorrer ambas rutas completas sin perder el recorte ni funciones existentes |
| 3. Timeline | Editor de pantalla completa siguiendo la cuarta imagen; pistas; superposición; importación; arrastre/bordes/división/duplicación; zoom, cabezal, atajos, snap | Manipular y exportar video, audio, imagen y texto con sincronía |
| 4. Plantillas gráficas | Guardar composición reutilizable; miniaturas; crear/editar/eliminar por separado; confirmar eliminación; biblioteca con borrado | Aplicar una composición a otro clip y obtener sus pistas, recursos y ajustes |
| 5. Proveedores | Límites, medición, rotación, caché, concurrencia acotada y registro visible | Diagnosticar cada intento y reducir el tiempo ante proveedores lentos o sin cuota |

Conservar los originales, las bibliotecas y las funciones existentes. Anunciar
cualquier sustitución necesaria antes de implementarla. La fase 3 no promete
reproducir toda la gama de CapCut en una única entrega.

## Fase 1: uso y comprobación manual

1. Actualizar a 0.14.0 y abrir un clip con voz y pausas conocidas.
2. Elegir **Clips Fuego Sencillos**: debe comenzar el análisis antes de exportar.
   Comenzar con −35 dB, pausa 0,35 s y respiro 100 ms.
3. Comprobar la barra debajo de Analizar y los estados de voz, palabras,
   medición y comparación. El primer uso puede descargar el modelo local.
4. Abrir **Comparar antes y después** y escuchar ambos videos. Verificar
   duración final menor cuando existan pausas mayores que el mínimo; comprobar
   consonantes iniciales, finales de palabras y ausencia de chasquidos.
5. Seleccionar segmentos en la timeline y ajustar Inicio/Final. Restaurar una
   pausa desde su pista o el listado; comprobar Deshacer/Rehacer.
6. Pulsar **Actualizar vista previa con mis cortes**. La comparación debe
   reflejar los cambios sin una segunda transcripción.
7. Exportar: la pausa restaurada debe permanecer y los subtítulos deben seguir
   a las palabras. Comprobar también un clip con muchas pausas.
8. Reanalizar con otra pausa mínima o respiro. La duración/cantidad de cortes
   debe cambiar si el audio contiene pausas que crucen esos límites.
9. Probar un clip sin audio/voz: debe aparecer un error explícito y conservarse
   la edición previa. Cerrar y reabrir el editor debe recuperar el borrador.

La timeline conserva el reloj del original para facilitar restauraciones.
La comparación muestra el corte de pausas; el estilo y las capas se añaden al
exportar. La fase 3 revisará la presentación y navegación de las pistas.

### Archivos de esta fase

| Archivo | Cambio |
| --- | --- |
| server/silence.py | Plan de cortes, protección de palabras, remapeo del reloj y crossfades |
| server/local_speech.py | Límites VAD finos antes de aplicar la pausa mínima |
| server/editing.py | Tareas asíncronas, caché local, preview, validación y exportación del plan revisado; diagnóstico FFmpeg |
| server/editing_tools.py | Límite coherente de 500 segmentos |
| server/storage.py | Limpieza/bloqueo de análisis y previews asociados al clip |
| dist/editing.js | Análisis previo, controles, comparación, segmentos, restauración y recuperación de borrador |
| dist/index.html, dist/style.css | Panel de silencio y presentación adaptable |
| server/test_silence.py, server/test_editing_tools.py | Casos de detección, palabras, sincronía, audio, API, caché y errores |
| test_editor_browser.cjs | Flujo real de navegador con respuestas de análisis controladas; desktop/móvil |
| VERSION, dist/app.js, documentación | Versión, caché de interfaz y registro de la entrega |

Las pruebas de audio usan FFmpeg real. La prueba de ruido de fondo usa VAD real
sobre voz sintética; la API usa marcas de palabras controladas para ser
reproducible y no descargar Whisper en cada ejecución de CI. No confundir esas
pruebas con una validación de reconocimiento sobre los streams del usuario.

## Propuesta para la fase 5 — aún no implementada

| Idea | Estado actual y decisión propuesta |
| --- | --- |
| Timeouts de 8–15 s | Aplicar 10 s configurables por proveedor y un intento por bloque, con un presupuesto total. Un límite corto puede descartar respuestas útiles si el bloque es demasiado largo; medirlo antes de ajustarlo por proveedor |
| Varias IAs en paralelo | Usar un respaldo escalonado: iniciar un segundo proveedor si el primero lleva unos 3 s sin respuesta, máximo dos solicitudes en vuelo. Validar JSON, tiempos y contenido antes de elegir ganador. Cancelar una solicitud no garantiza que el proveedor deje de consumir cuota |
| Circuit breaker | Saltar temporalmente tras fallos consecutivos; respetar Retry-After y usar una prueba de recuperación después del enfriamiento. Una clave inválida debe quedar señalada hasta cambiar configuración |
| Orden por velocidad/fiabilidad | Medir duración y éxito por proveedor/modelo, guardar una ventana reciente y elegir entre proveedores habilitados. Conservar una preferencia manual |
| Transcribir una sola vez | Ya hay transcripción local y checkpoints por stream. La selección semántica ya envía texto con tiempos, sin video. Conservarlo y reutilizar también tiempos por palabra donde estén disponibles |
| Bloques en paralelo | Ya hay ventanas de 5 min con solapamiento, hoy secuenciales. Usar concurrencia pequeña según cuotas; conservar contexto, validar y unir coincidencias para evitar duplicados |
| Caché | Ya existe dentro de cada trabajo, por proveedor/modelo/instrucciones/criterio/transcripción. Extender reutilización entre análisis del mismo contenido con una huella y parámetros versionados; no reutilizar tras cambiar criterio o modelo |
| Segundo plano y progreso | Ya existen tareas y progreso. Mostrar preparación, transcripción, bloques completados, espera de proveedor y exportación, sin quedarse en un porcentaje genérico |
| Modelo rápido y escalado | Usar primero un modelo rápido configurado por el usuario. Escalar únicamente por respuesta inválida o falta de contexto definida explícitamente; no abrir rutas de pago automáticamente |
| Registro visible | Añadir proveedor, modelo, bloque, inicio, duración, caché, resultado, motivo de fallo y siguiente decisión; ocultar claves y cabeceras de autorización |

Primera implementación recomendada: timeout único corto, circuit breaker,
registro y medición. Con esos datos introducir el respaldo escalonado y la
concurrencia por bloques, sin disparar solicitudes contra los cuatro proveedores
para cada bloque.
