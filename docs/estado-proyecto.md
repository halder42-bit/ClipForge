# Estado de ClipForge — 0.18.2

Base de esta entrega: main 0.18.1, commit ba068e09f6cfdce0ffe24c00f02425c7935d7ede.

## Entrega 0.18.2 — Recuperación continua de análisis

El caso reportado llegó a 20/21 bloques: Gemini HTTP 503, timeouts en respaldos y el límite de dos intentos de 0.18.1 convertían una pausa temporal en un fallo definitivo. Ahora los bloques pendientes reanudan nuevas rondas automáticamente hasta recuperarse o hasta una pausa voluntaria. El timeout HTTP sigue siendo 10 s y el presupuesto de 40 s corresponde a cada ronda, no a la duración total del trabajo. La variable antigua COOLDOWN_WAIT se ignora.

El enfriamiento progresivo evita consultas repetidas durante una caída; Retry-After prevalece, incluso en pausas largas. El estado running permanece durante la espera, con contador de bloques, cuenta atrás y eventos. Solo se cancelan por fallo definitivo las consultas sin alternativas viables: credenciales/permisos/modelos/facturación rechazados o respuestas/solicitudes inválidas. Las cuotas HTTP 429 y errores 5xx/conexión/timeout son recuperables; HTTP 402 exige revisar la cuenta.

Pausar análisis es una acción autenticada durante selección: marca una solicitud de pausa, cancela las consultas/esperas y después libera el worker con estado paused. Continuar usa el mismo trabajo y conserva transcripción, caché y enfriamientos. El estado paused persiste al reiniciar; si se apaga el motor durante un trabajo activo sin pausarlo, se conservan los checkpoints y se requiere reanudar desde Mis streams. No se añade un servicio de recuperación tras reinicios en este parche.

Validación focalizada: 20/21 con varias rondas fallidas y recuperación automática, 18/46 desde caché, Retry-After de una hora sin solicitudes anticipadas, pausa/continuación por HTTP con transcripción local, límites de concurrencia, cancelación de consultas, errores definitivos y UI. La CI de publicación ejecuta regresión completa y navegador. No utiliza cuotas reales ni supone acceso al Docker del usuario. Sin migración; rollback v0.18.1 conservado.

## Entrega 0.18.1 — Reintento de streams detenido por proveedores

El usuario reportó detención en 18/46 bloques y reintentos fallidos al instante. El selector salía sin consultar al encontrar todos los proveedores en pausa o bloqueados; HTTP 400/422 también podía dejar un bloqueo permanente, y el endpoint de reintento no permitía comprobarlo de nuevo.

El parche espera pausas temporales de forma visible y acotada (120 s adicionales por bloque, máximo dos intentos por proveedor/modelo). Respeta Retry-After sin añadir otros 60 s, conserva los intentos HTTP de 10 s y las dos solicitudes simultáneas. Reintentar permite una nueva comprobación de configuraciones bloqueadas, sin reiniciar límites de cuota ni borrar mediciones. La transcripción y los bloques válidos mantienen sus claves de caché. Los fallos que persistan muestran proveedor, motivo y tiempo restante.

Regresión controlada 18/46, HTTP de reintento con transcripción guardada y caché, errores de solicitud/autenticación, cuotas prolongadas, recuperación concurrente, cancelación y estado visible en la web. Los checks de publicación incluyen la batería existente y el recorrido del botón Reintentar. No se utilizan claves reales ni se afirma validación en el Windows del usuario. Compatible con rollback a v0.18.0; sus etiquetas se conservan y no hay migración de datos.

## Entrega 0.18.0 — Fase 5

Autorizada con «sigue con la fase 5». El selector anterior acumulaba timeouts de 120 s, reintentos y pausas fijas de 15/65 s. Se sustituye por HTTP asíncrono cancelable: 10 s por intento, presupuesto de 40 s por bloque, respaldo escalonado tras 3 s en modo Rápido y modo Ahorro opcional. Máximo dos solicitudes globales y una por proveedor; uno o dos bloques simultáneos.

Estado persistente por proveedor/modelo, prioridad medida, enfriamiento tras fallos y Retry-After; errores de autenticación/configuración señalados hasta cambiar clave/modelo. JSON y tiempos se validan antes de aceptar un resultado. El escalado de modelo es opcional y explícito. No se cambian claves ni modelos existentes y no se habilitan rutas de pago nuevas.

La web ofrece controles antes de crear el trabajo, diagnóstico por bloque y tiempos/estado de proveedores. El registro permanece al reintentar y reabrir. Whisper y sus checkpoints permanecen locales, una transcripción por trabajo/rango. Los proveedores reciben texto con tiempos. La caché de selección se comparte entre trabajos idénticos y se limpia por caducidad y al eliminar el stream; no se añade caché global de audio o transcripciones.

Validación: escenarios controlados de timeout/cancelación, JSON inválido, cuotas, autenticación, recuperación, orden adaptativo, concurrencia, caché, API autenticada, transporte y UI. La regresión completa y los recorridos de navegador se ejecutan en GitHub Actions antes de integrar. No se usan claves reales ni se evalúa calidad semántica de streams privados. Pendiente de aceptación en Windows con un tramo del usuario. Código y datos compatibles con rollback a v0.17.0; no hay migración de plantillas.

## Entrega 0.17.0 — Fase 4

Autorizada con «vamos para la fase 4». Biblioteca gráfica ampliada: portadas y esquema de respaldo para recetas antiguas, búsqueda, filtro y detalle de las capas/recursos. Guardar plantilla es visible en la cabecera; permite capturar, preservar o quitar la portada. La captura espera al fotograma y sus recursos y excluye los controles de selección. El estilo base expone zoom, centro y geometría de subtítulos.

Antes de analizar silencios se consulta la receta vigente y su disponibilidad. Si un recurso desapareció fuera de la app, el usuario ve cuál falta y puede editar la receta. Se conserva la composición v2 y su adaptación proporcional; la ruta de render directo respeta también el volumen original de la plantilla. No se cambia el análisis de IA ni se migra la biblioteca.

Validación: API de recursos disponibles/ausentes, receta actualizada/eliminada, volumen e instanciación; exportación real con FFmpeg; navegador para portadas, búsqueda, filtros, borrado confirmado y aplicación multipista a otro clip tras sus propios silencios. Los trabajos de análisis/render del navegador usan respuestas controladas; las pruebas del motor sí exportan medios sintéticos. Consultar checks y capturas del commit entregado en GitHub Actions. Pendiente de aceptación en Windows con el contenido del usuario. La fase 5 fue autorizada posteriormente; véase 0.18.0.

## Entrega 0.16.0 — Fase 3

Autorizada por el usuario con «empieza la fase 3». Editor de navegador completo con biblioteca, preview, inspector y pistas inferiores. Video principal reordenable y duplicable con audio vinculado; capas independientes de video, audio, imágenes, texto, subtítulos estáticos y formas. Arrastre, bordes, división, duplicación, borrado, zoom, cabezal, snap e historial con atajos.

Se usa el reloj de salida en las capas y se mantienen los tiempos originales de los segmentos. La restauración de pausas sigue disponible. La biblioteca de medios convierte localmente, valida límites, sirve URLs firmadas y protege recursos referenciados. Los renders toman una copia de sus recursos. Las composiciones v1 se convierten al abrir; v2 guarda tiempos proporcionales y volumen. Los subtítulos específicos del clip no se convierten en texto fijo de una plantilla.

Validación de entrega: regresión del motor y contratos de interfaz, FFmpeg real para mezcla/superposición/orden de capas/sincronía y navegador para importación, arrastre, recorte, atajos, subtítulos, plantillas y recuperación del borrador. Los resultados y capturas quedan en GitHub Actions; consultar los checks del commit entregado. Se corrigieron la comparación de pausas tras cambios de segmentos, la carrera al cerrar/reabrir y el ancho de la interfaz móvil. No se ha validado en el equipo Windows del usuario. La fase 4 fue autorizada posteriormente; véase la entrega 0.17.0.

## Entrega 0.15.0 — Fase 2

El usuario autorizó la fase 2 después de la entrega 0.14.0. Editar abre recorte → biblioteca de tarjetas con acciones separadas → preparación de silencios y estilo → resultado en la timeline. Crear abre el tramo sin capas; guardar persiste ajustes, capas normalizadas y miniatura. Editar actualiza personales y copia incluidas; eliminar pide confirmación y no borra medios. Los borradores conservan recorte, composición y tareas pendientes. La exportación reutiliza un resultado revisado si la composición no cambió.

En la entrega 0.15.0 solo estaban implementadas las fases 1 y 2. La autorización posterior de la fase 3 se registra arriba.

Validación: contrato de interfaz, API de creación/actualización/conflicto/eliminación de plantillas, instanciación proporcional y validación de capas/miniaturas; regresión de silencios y exportación; navegador para ambos recorridos, recuperación de borrador, detención ante error, confirmación de eliminación y diseño adaptable. Los trabajos de análisis/render del navegador usan respuestas controladas; las pruebas del motor usan FFmpeg real donde corresponde.

## Entrega 0.14.0 — Fase 1

Análisis previo local de silencios con VAD, FFmpeg y palabras de Whisper. Controles de dB, pausa mínima y respiro; comparación MP4 de antes/después; segmentos visibles y restaurables. La exportación usa el plan revisado y crossfades de 20 ms con duración conservada. Los análisis y sus palabras se guardan por clip/rango y se limpian junto al contenido. Los errores muestran el diagnóstico y no sustituyen los segmentos existentes.

El usuario exige confirmar cada fase antes de continuar. **La fase 1 fue entregada y la fase 2 autorizada posteriormente.** La distribución general del editor cambia en la fase 3, tras confirmación. El plan, diagnóstico y propuestas para proveedores están en [fases-editor.md](fases-editor.md).

Comprobaciones: pruebas de intervalos y palabras, FFmpeg real (chasquido, duración de audio/video tras 20 cortes), API asíncrona y autorización, caché, restauración/exportación sin reanálisis, error visible, VAD real con voz sintética y tono de fondo, y navegador para el flujo y diseño móvil. El test de API usa marcas de palabras controladas; no mide la precisión de Whisper sobre streams reales. La confirmación del usuario debe incluir uno de sus clips con pausas.

## Entrega 0.13.0

La edición individual abre una línea de tiempo con vista previa. Se pueden dividir o quitar segmentos del video, añadir capas de texto e imágenes PNG/JPG/WebP, arrastrarlas, cambiar posición/tamaño/duración y deshacer o rehacer. El borrador se guarda en el navegador. FFmpeg compone las capas con el video y conserva la sincronía a través de los cortes y la eliminación local de silencios. El audio original continúa vinculado al video. **Clips Fuego Sencillos** sigue disponible como estilo base; aún no hay pistas de música separadas, transiciones ni fotogramas clave.

## Entrega 0.12.3

La plantilla **Clips Fuego Sencillos** incluye el PNG KICK FuegoB23 del proyecto. El render mantiene el encuadre completo, centra el video y reserva un espacio debajo para el logo. El PNG ocupa el 100% del ancho del lienzo, mantiene su proporción y deja una separación del 10% de la altura del video. Su acceso desde la tarjeta de la plantilla se sirve como imagen estática del proyecto.

## Entrega 0.12.2

La plantilla corta el audio y el video con los intervalos de voz que devuelve Silero. Los límites de los subtítulos de Whisper podían abarcar pausas internas en 0.12.1. La prueba de regresión usa voz y un tono continuo, y comprueba que las imágenes de la pausa desaparezcan del MP4.

## Entrega 0.12.1

- La tarjeta presenta el nombre de la plantilla con mayor tamaño y centrado.
- La limpieza usa VAD local de Whisper para cortar pausas sin voz de al menos 0,35 s y conservar 0,08 s junto al habla; el ruido o música de fondo no bloquea los cortes por nivel de volumen.

## Entrega 0.12.0

- La plantilla integrada se llama **Clips Fuego Sencillos** y representa el título cerca del fotograma.
- El render conserva completo el encuadre en lienzo 9:16; las fuentes horizontales se muestran con bandas negras.
- La edición elimina pausas detectadas localmente, transcribe con Whisper y usa subtítulos blancos en MAYÚSCULAS de hasta dos palabras, anclados a la parte baja del video.

## Entrega 0.11.2

- La tarjeta muestra un fotograma horizontal 16:9 centrado a escala 100% del ancho dentro del lienzo vertical 9:16, con título superior y LOGO inferior.

## Entrega 0.11.1

- El servidor sirve públicamente la ilustración SVG de la tarjeta con el MIME `image/svg+xml`; la versión del motor y la interfaz queda sincronizada.

## Entrega 0.11.0

- El flujo de edición de clips ofrece solo edición automática por plantillas: recorte y elección mediante tarjetas visuales.
- Se ocultan skills y controles manuales del flujo, sin borrar datos o archivos históricos de las bibliotecas.
- La primera tarjeta usa el preset vertical integrado: 9:16, recorte centrado y subtítulos dinámicos. El arte «TÍTULO / LOGO» es ilustrativo y no se renderiza como capas.

## Entrega 0.10.2

- La calibración permite arrastrar el encuadre y controlar el zoom con la rueda; muestra marcadores para crear y ubicar nuevas capas de título y PNG.
- Los controles de plantilla se agrupan por propósito en secciones plegables con descripciones breves.

## Entrega 0.10.1

- La calibración solo se dibuja con una referencia cargada y conserva controles accesibles en formularios de skill/plantilla.

## Entrega 0.10.0

- Creador de plantillas sin IA con vista previa del fotograma y de la composición final.
- El usuario calibra manualmente encuadre, texto y PNG; puede arrastrar título y logo.
- La medición local se anuncia como técnica, no como una propuesta visual completa ni como un elemento de error en la lista de revisión.

## Entrega 0.9.5

- El prompt visual ya no usa «resumen breve» como ejemplo para evitar que el modelo lo copie literalmente.
- Si una respuesta visual es solo el ejemplo, se considera vacía y se prueba el siguiente proveedor disponible.
- La interfaz distingue con claridad el alcance local y las aproximaciones de IA visual.

## Entrega 0.9.4

- Los errores de la cadena visual se informan como fallos de IA y dejan disponible el borrador local; no se muestran como error de descarga de video.
- Las plantillas guardan solo parámetros detectados o activados manualmente. Lo no detectado queda omitido, sin marcar ni guardar.
- El análisis local no asigna encuadre ni estilo de subtítulos que no haya medido. Aplicar una plantilla sin un caption explícito no añade subtítulos.
- La posición/tamaño del PNG se conserva solo cuando la IA infiere las tres medidas de geometría; la imagen del logo sigue siendo una selección manual.

## Entrega 0.9.3

- El análisis visual de plantillas espera hasta 10 segundos por proveedor y limita a 60 segundos el trabajo aislado de interpretación para pasar pronto a respaldos.
- No cambia el reintento ni los límites del análisis normal de streams.
- El tiempo de preparación de fotogramas ocurre antes del proceso de interpretación y queda fuera de ese límite de 60 segundos.

## Entrega 0.9.2

- La barra de progreso del análisis de referencias queda debajo del botón y reporta tanto la subida como el procesamiento.
- Se guía al modelo visual para estimar los ajustes visibles compatibles (zoom, subtítulos, fondo del título y ubicación/tamaño del logo) cuando haya evidencia; las estimaciones se revisan antes de guardar.
- Los elementos que requieren revisión ya no se rotulan en la interfaz como imposibles de aplicar.
- Se explica que `cropdetect` informa las dimensiones y coordenadas del área sin bandas negras, no el porcentaje del zoom original. Las capas aplanadas y el archivo fuente del logo no se recuperan del MP4.

Las propuestas visuales dependen del proveedor con visión configurado y pueden no coincidir exactamente con el proyecto de edición original.

## Entrega 0.9.1

- El análisis visual de referencias usa proveedores configurados en orden y avanza a respaldos ante cuota agotada, timeout o error temporal. Se evita el modelo Groq de texto por defecto para solicitudes con imágenes; modelos visuales configurados sí pueden usarse. Cada intento tiene presupuesto de tiempo acotado dentro del límite general de la tarea.
- El formulario de plantillas permite cargar PNG o escoger uno existente y guarda el identificador del logo con los ajustes. La propuesta visual conserva el logo seleccionado.
- La guía aclara que no se pueden recuperar capas exactas desde un MP4 y que el borrador debe revisarse.

Comprobado: sintaxis de Python y JavaScript y `git diff --check`. No se han ejecutado las suites ni llamadas reales a proveedores visuales; el resultado depende del soporte de imágenes del modelo configurado y de su cuota.

## Entrega 0.9.0

- Editor individual con selector exclusivo: skill, plantilla o manual. La skill precarga controles editables; la plantilla aplica solo su estilo completo; automático queda visible como próximamente, deshabilitado.
- La interfaz muestra un resumen de la skill, sin desplegar su texto de instrucciones.
- Logo hasta 100% del ancho. Título con fondo de color, opacidad, forma cuadrada/redondeada y ancho que acompaña al texto o fijo.
- Subtítulos con formato TT, tt o Tt; la selección se incluye en los ajustes de skills, plantillas y estilos.
- Añadida dependencia Pillow para preparar el recuadro del título en la exportación.

## Entrega 0.8.2

- Añadida eliminación confirmada de skills y plantillas personales. Los elementos integrados no se pueden borrar; las ediciones renderizadas permanecen. Pruebas de API e interfaz cubren ambos casos.

## Entrega 0.8.1

Corrección tras probar una skill Markdown real: quita el énfasis del formato Markdown, reconoce nombres descriptivos de opciones como «Conservar todo» y «Original · hasta 1920 px», y conserva como avisos los ajustes que no pueda mapear en lugar de fallar la compilación. Barra de progreso explícita para la lectura. Regresión backend y navegador con el estilo mostrado por el usuario. v0.8.0 permanece recuperable.

## Entrega 0.8.0

Objetivo: convertir el editor individual en un flujo reutilizable. Se añaden zoom/centro, PNG y título, plantillas completas, estilos JSON/ASS, vista previa, limpieza temporal y exportación 1080p/60fps. Markdown se lee localmente; referencias tienen modo local o visual Gemini aislado y limitado. No se prometen reconstrucción exacta de capas, importación de paquetes CapCut ni seguimiento del hablante. Ver EDICION-0.8.0.md.

Validación: pruebas nuevas con FFmpeg de logo/título, salida vertical60fps, silencios y audio/video, muletillas simuladas y remapeo de palabras; HTTP para importación/bibliotecas. Chromium local sigue rechazando sockets: CI incluye navegador real, importación Markdown, persistencia de plantillas/estilos, canvas y móvil, con capturas como artefactos. No se prueban APIs de pago, Whisper real ni el equipo del usuario. Consultar el resultado de CI antes de integrar. Las recetas de 0.8.0 no funcionan en 0.7.x; las anteriores no se sobrescriben.

## Entrega 0.7.2

Por petición del usuario se retira la integración directa con Mistral. Se eliminan el proveedor, la ruta API, el respaldo predeterminado, la configuración de ejemplo y la tarjeta. Las listas antiguas lo omiten incluso con una clave; su clave heredada sigue ocultándose en errores. Cloudflare conserva su modelo existente y su propia API. Se actualizan pruebas de transporte/fallback y se comprueba la exclusión con configuración heredada. Consultar CI de 0.7.2 para la validación completa. La versión 0.7.1 queda recuperable mediante su etiqueta.

El registro que sigue documenta la entrega anterior 0.7.1.

## Decisiones del usuario

- Continuar sobre la arquitectura existente.
- Un parche por entrega técnica/pequeña (0.7.1); una versión menor para cambios grandes (0.8.0). No aumentar una versión por cada archivo.
- Conservar versiones recuperables, nunca sobrescribir etiquetas; distinguir rollback de código de recuperación de archivos.
- Resolver limpieza de ediciones, documentación contradictoria, Mistral opcional y ramas históricas.

## Implementado en esta entrega

- Borrado de clips/streams con limpieza de renders asociados y bloqueo de ediciones activas, bajo el mismo lock que crea las tareas.
- Listado de huérfanos sin borrar, selección y confirmación; se verifica que cada elemento siga huérfano y no haya cambiado. No se limpia contenido ambiguo ni referencias/recetas. Los fallos se informan y se conservan metadatos de tareas hasta terminar de retirar sus archivos para facilitar reintentos.
- Mistral visible solo cuando está configurado, con consumo. El pipeline y los proveedores del intérprete de skills no cambian.
- Documentación vigente, archivo histórico, actualización Windows sin modificaciones automáticas de .env y guía de respaldo/rollback.
- Rama recovery/v0.7.0 creada en el commit base. Automatización de etiquetas inmutables y archivado atómico de tres ramas revisadas tras aprobar CI en main. No se incorporan exportadores o flujos antiguos.

## Validación y límites

Se añadieron pruebas HTTP de borrado/limpieza, conservación de originales y datos ajenos, bloqueo de tareas activas, autenticación, snapshots desactualizados, permisos y reintentos; pruebas frontend de Mistral y revisión/confirmación; pruebas de publicación Git contra un remoto bare local (archivo, repetición, protección frente a ramas avanzadas y etiquetas existentes).

Las suites frontend y sintaxis pasan localmente. La suite Python conserva un fallo preexistente de `test_z_export_pads_delayed_video_start` con FFmpeg 7.1.5; las pruebas de eventos sincronizados pasan. No se cambia ese exportador ni se silencia su prueba. Ver GitHub Actions de la entrega para el resultado en Ubuntu 24.04/FFmpeg 6.1.1.

Se intentó ejecutar Chromium real, pero el entorno rechazó la creación de su socket (`Operation not permitted`). No se afirma verificación visual. No se ejecutaron llamadas reales de proveedores, Whisper real ni scripts en el Windows/Docker del usuario. No se borraron videos del usuario ni se accedió a sus volúmenes.

## Pendientes fuera del alcance

- Investigar diferencias de relleno de video entre versiones de FFmpeg antes de tocar la sincronización.
- Renovación de enlaces de preview que caducan mientras el editor está abierto.
- Ruta heredada /clipforge-source.zip sin archivo en main.
- Verificación visual real y medios/proveedores del usuario; dependencias reproducibles mediante fijación de versiones/imagen.

Antes de retomar: comprobar main, VERSION, CHANGELOG y estado de CI/etiquetas. La documentación vigente es README, ACTUALIZAR-WINDOWS y GITHUB; docs/historico no es una guía operativa.
