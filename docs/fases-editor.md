# Mejora del editor por fases

Base revisada: 0.13.0, commit 4a289b898f4a888511b1f544e9c2860cf9a2ef46.
La entrega 0.14.0 implementó la fase 1; la 0.15.0 implementó la fase 2; la 0.16.0 implementó la fase 3; la 0.17.0 incorporó la fase 4; la 0.18.0 implementa la fase 5 autorizada con «sigue con la fase 5». Esperar la confirmación del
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

## Decisiones de la fase 5 — implementadas en 0.18.0

| Idea evaluada | Decisión y motivo |
| --- | --- |
| Timeouts de 8–15 s | 10 s por defecto, configurables por trabajo y proveedor. Un intento HTTP por bloque/modelo; 40 s de presupuesto total. Evita acumular los 120 s y las esperas anteriores |
| Varias IAs en paralelo | Respaldo escalonado tras 3 s en modo Rápido, máximo dos solicitudes en total. Cancela las restantes al obtener una respuesta válida. Ahorro espera cada intento; con un bloque simultáneo usa una única solicitud |
| Circuit breaker | Pausa 60 s tras dos fallos seguidos o inmediatamente por cuota; respeta Retry-After. Rechazos de clave/modelo se omiten hasta cambiar configuración. La recuperación se prueba con una solicitud real, sin gastar una sonda aparte |
| Velocidad/fiabilidad | Ventana de 20 resultados por proveedor/modelo; prioridad según latencia de éxitos y proporción de fallos. Conserva orden manual. No se prometen tiempos reales hasta medir cada cuenta |
| Transcripción única | Whisper sigue local, con checkpoints por trabajo/rango. Todos los respaldos reutilizan el mismo texto con tiempos. No se envía video ni se añade transcripción remota |
| Bloques paralelos | Ventanas de 180 s con solapamiento de 20 s y concurrencia 1–2. Valida límites de tiempos, reúne resultados en orden y conserva la unión/división de coincidencias existente |
| Caché | Selección reutilizable por texto/tiempos/criterio/modelo/instrucciones, 7 días. Checkpoints de trabajo conservados. No hay caché global de transcripciones: una nueva subida sigue siendo otro trabajo |
| Progreso | Mantiene tareas en segundo plano; muestra transcripción local, bloques completados, proveedor consultado y exportación. Log persistente accesible al reabrir |
| Modelo rápido/potente | Modelo de selección configurable, conservando los existentes. Escalado opcional y explícito solo tras respuestas inválidas. Una lista vacía válida no justifica gastar otra llamada ni usar un modelo de pago |
| Registro | Hora, modelo, proveedor, bloque, duración, errores, cancelación, caché y elección. Máximo 400 entradas persistentes, últimas 100 en pantalla; claves y autorizaciones ocultas |

El límite de dos solicitudes es global al trabajo y se comparte entre bloques y respaldos; se permite una solicitud activa por proveedor. No se lanza la cadena completa en paralelo. Cancelar cierra la conexión local; el proveedor puede haber consumido cuota, y no se inventa un contador de tokens cuando no existe respuesta con metadatos.

## Fase 2 — 0.15.0

El flujo usa el mismo clip y conserva el recorte en cada paso. Las tareas de preparación se ejecutan en segundo plano: silencio primero, estilo/capas después. La timeline abre con un resultado renderizado, además de los segmentos y capas editables. Al ajustar algo se muestra la composición de trabajo; Actualizar resultado genera la versión completa, incluidos los subtítulos. Exportar puede reutilizarla si no hubo cambios.

Crear plantilla comienza con un segmento del tramo elegido, sin capas añadidas y sin subtítulos. Las capacidades actuales permiten formato, subtítulos, texto e imágenes. La plantilla guarda tiempos de capas entre 0 y 1 respecto al tramo; al aplicarla a otro clip se expanden proporcionalmente. Los cortes de voz se vuelven a calcular para cada clip. Las plantillas incluidas se conservan; Editar una copia crea una personal. Las personales se actualizan con control de revisión y se eliminan con confirmación. Sus medios y resultados anteriores se conservan.

### Archivos de la fase 2

| Archivo | Cambio |
| --- | --- |
| dist/editing.js | Flujo, biblioteca completa, preparación, resultado en timeline, creación/edición/guardado, borradores con recorte |
| dist/index.html | Acciones separadas, campos de recorte, progreso de preparación, controles y guardado de composición |
| dist/style.css | Tarjetas, botones, formulario y resultado adaptables |
| server/template_composition.py | Validación de capas/miniaturas y tiempos proporcionales |
| server/editing.py | Persistencia/actualización de composiciones, revisión concurrente, capas de plantilla al renderizar |
| server/test_template_composition.py | API, conflictos, validación, reutilización y eliminación sin pérdida de medios |
| test_editing_frontend.cjs | Contrato actualizado del flujo y compatibilidad de funciones existentes |
| test_editor_browser.cjs | Recorte → elegir/crear/editar/eliminar → resultado; restauración, borrador, error y móvil |
| VERSION, dist/app.js | Versión 0.15.0 |
| README.md, CHANGELOG.md, ACTUALIZAR-WINDOWS.md, docs/estado-proyecto.md, docs/fases-editor.md | Uso, continuidad, recuperación y aceptación |

### Pruebas de aceptación

1. Editar un clip. Definir un inicio distinto de cero y un final anterior al final real. Siguiente debe conservar exactamente ese tramo.
2. Elegir Clips Fuego Sencillos. Ver primero el análisis de pausas y después la aplicación del estilo. La timeline debe abrir con el resultado generado y segmentos independientes.
3. Restaurar una pausa, actualizar el resultado y exportar. La pausa restaurada permanece y los subtítulos siguen al audio.
4. Volver a Plantillas → Crear. Debe abrir solo el tramo con video/audio original. Añadir un texto y una imagen, elegir formato, nombrar y guardar.
5. Aplicar esa plantilla a otro tramo de duración diferente. Verificar posición, tamaño, texto y duración proporcional de las capas.
6. Editar la plantilla personal y guardar cambios. Debe actualizarse una sola tarjeta. Editar una incluida debe guardar una copia.
7. Eliminar una personal: cancelar debe conservarla; confirmar debe quitarla, manteniendo imágenes y videos exportados.
8. Cerrar y abrir Editar → Retomar borrador. Debe recuperar rango, estilo, capas y cortes; una preparación pendiente debe poder consultarse.
9. Probar un tramo sin voz: mostrar el error y permitir regresar a Plantillas, sin avanzar automáticamente a un render sin cortes.

La fase 3 (editor a pantalla completa y pistas adicionales), la fase 4 (biblioteca gráfica ampliada) y la fase 5 (proveedores) quedan pendientes de confirmación.

## Fase 3 — 0.16.0

El editor ocupa toda la ventana y mantiene visibles las pistas. Las capas usan segundos de la edición final; cada bloque de video conserva inicio/final del original. Los segmentos pueden dividirse, reordenarse y duplicarse, con audio vinculado y uniones de 20 ms. La restauración de pausas es accesible tanto desde su pista como desde el inspector.

Los recursos se suben al motor, se validan y se convierten a MP4/AAC locales. No se usan servicios de IA ni se envía video a proveedores. Los recursos listos tienen enlaces firmados para reproducirse. El render conserva una copia de los recursos que usa; una plantilla referenciada impide eliminar su medio.

### Archivos de la fase 3

| Archivo | Cambio |
| --- | --- |
| dist/studio.js, dist/studio.css | Área de trabajo, pistas, importación, inspector, preview, arrastres, atajos y biblioteca |
| dist/timeline-model.js | Reloj final, mapa al original, conversión de capas, snap, recorte y división |
| dist/editing.js, dist/index.html, dist/app.js | Integración con fases 1–2, borradores, plantillas, exportación y versión |
| server/media_library.py | Subida acotada, conversión, persistencia, URLs firmadas y borrado protegido |
| server/timeline_render.py | Composición de video/imagen/texto/formas/subtítulos y mezcla de audio |
| server/template_composition.py | Validación v1/v2, segmentos reordenados, tiempos y recursos |
| server/editing.py, server/app.py, server/silence.py | API, snapshots, salida de subtítulos, medios y reloj sincronizado |
| server/test_studio.py, test_timeline_model.cjs | Pruebas reales de importación/render/mezcla/sincronía y operaciones de timeline |
| test_studio_browser.cjs, test_editor_browser.cjs | Navegador real para las fases 2–3; interacciones y recuperación |
| .github/workflows/tests.yml | Incluye las comprobaciones nuevas y conserva las existentes |
| VERSION, README.md, CHANGELOG.md, ACTUALIZAR-WINDOWS.md, docs/estado-proyecto.md, docs/fases-editor.md | Entrega 0.16.0, uso, límites, rollback y aceptación |

### Pruebas de aceptación de la fase 3

1. Abrir Editar → recortar → aplicar Clips Fuego Sencillos. Verificar silencios, logo y subtítulos en el resultado; abrir la timeline a pantalla completa.
2. Reproducir con Espacio y mover el cabezal. La regla muestra la duración final; las pausas cortadas no dejan huecos.
3. Dividir un segmento, duplicarlo y arrastrarlo a otra posición. Exportar y comprobar orden, duración y sincronía de voz.
4. Restaurar una pausa desde PAUSAS. Deshacer/rehacer con botones y Ctrl+Z/Ctrl+Y; actualizar la comparación y el resultado.
5. Importar música, video e imagen desde el equipo. Revisar la barra de carga; arrastrar cada recurso a una pista.
6. Recortar bordes, mover una capa, cambiar su duración y volumen, arrastrarla en la vista previa y modificar su tamaño. La exportación debe coincidir.
7. Añadir y mover una forma y un título. Probar zoom y magnetismo entre límites.
8. Convertir subtítulos desde un resultado generado, corregir una palabra y desplazar un bloque. La conversión estática es opcional y se puede deshacer.
9. Guardar una plantilla con audio/video/imagen/objeto. Abrir otro clip y aplicarla; verificar duraciones proporcionales y límite de duración del recurso.
10. Eliminar un recurso sin referencias, con confirmación. Intentar borrar uno usado por una plantilla: debe indicar cuál lo utiliza.
11. Cerrar/reabrir y Retomar borrador. Recuperar orden de video, capas, volumen y subtítulos corregidos.
12. Reducir el ancho de la ventana. Los paneles pueden desplazarse internamente y la timeline conserva sus controles.

Los atajos no actúan mientras se escribe en campos. La voz original continúa unida al video. La conversión a subtítulos editables produce bloques estáticos; las animaciones automáticas se conservan si no se convierte, y al guardar una plantilla se reutiliza su estilo. No se incluyen fotogramas clave ni efectos de transición visual. La aceptación de sincronía y cortes debe realizarse también con un stream real del usuario.

La fase 4 se autorizó posteriormente y se describe a continuación.


## Fase 4 — 0.17.0

La biblioteca permite buscar y filtrar; todas las recetas tienen una representación gráfica, con portada capturada o esquema. El panel de detalle muestra recursos y avisa cuando falta alguno. Al aplicar se vuelve a consultar la receta vigente antes de comenzar los silencios. El guardado desde la cabecera conserva la portada elegida y permite reemplazarla o quitarla.

Los estilos se construyen en la timeline con sus pistas y recursos. Las capas conservan posición, tamaño, color, orden y volumen; sus tiempos son proporcionales a la duración del nuevo clip después de los cortes. Audio y video importados terminan al agotar su recurso; no hay repetición automática. Las palabras del clip se regeneran. El esquema puede representar capas que no coinciden en el tiempo; para un fotograma final exacto, capturar desde Actualizar resultado.

### Archivos de la fase 4

| Archivo | Cambio |
|---|---|
| dist/template-library.js | Galería, búsqueda, filtros, esquemas, resumen y disponibilidad de recursos |
| dist/editing.js | Portada persistente, guardado, borrador y verificación previa de plantilla |
| dist/studio.js | Acceso a guardar y captura de portada sin marcadores de selección |
| dist/index.html, dist/style.css | Paneles, controles y diseño adaptable |
| server/editing.py | Consulta de receta vigente/recursos y volumen guardado al renderizar |
| server/app.py | Servir el módulo de la galería |
| server/test_template_composition.py, server/test_studio.py | Disponibilidad, volumen, persistencia y regresión del motor |
| test_editor_browser.cjs, test_studio_browser.cjs | Portadas, filtros, errores y reutilización multipista en otro clip |
| .github/workflows/tests.yml | Comprobación del módulo de galería junto a la regresión existente |
| VERSION, dist/app.js, README.md, CHANGELOG.md, ACTUALIZAR-WINDOWS.md, docs/estado-proyecto.md, docs/fases-editor.md | Versión, instrucciones y continuidad |

### Pruebas de aceptación de la fase 4

1. Abrir Editar → recorte → Siguiente. Ver tarjetas, buscar un nombre y filtrar personales/incluidas; comprobar que el nombre completo sea legible.
2. Crear plantilla. Añadir imagen/logo, música, video superpuesto, título y objeto en la timeline; ajustar formato, geometría, tiempos y volúmenes.
3. Pulsar Guardar plantilla en la cabecera; elegir fotograma, capturarlo y guardar con nombre. Comprobar tarjeta y recursos en el detalle.
4. Editar la personal y guardar. Debe actualizar una sola tarjeta, mantener su portada y conservar los valores. Quitar portada debe mostrar un esquema; capturar otra debe reemplazarla.
5. Aplicar a un clip de diferente duración. Primero cortar silencios; después revisar capas, posiciones, tamaños y volúmenes. Los tiempos se adaptan proporcionalmente sin reutilizar los cortes del primer clip.
6. Editar una incluida y guardarla como copia. La incluida permanece. Eliminar la personal: cancelar conserva la tarjeta y confirmar elimina solo la receta, no sus recursos ni MP4.
7. Cerrar y reabrir ambos clips, retomar sus borradores independientes y revisar el MP4 de cada uno. Probar también una ventana estrecha.
8. Si un recurso desapareció externamente, la tarjeta y el error deben nombrarlo antes del análisis. No borrar archivos de producción para probarlo: la regresión automatizada usa datos temporales.

La fase 5 fue autorizada posteriormente; se detalla a continuación.


## Fase 5 — 0.18.0

La selección semántica usa ahora un transporte HTTP asíncrono cancelable, sin reintentos ocultos. Conserva la interfaz de pipeline y sus checkpoints, el procesamiento de coincidencias y la exportación. Las rutas del editor no cambian. La configuración se valida antes de crear el trabajo y queda guardada para reintentos. Las claves permanecen en el motor; el estado de salud usa una huella de clave/modelo que nunca se entrega al navegador.

Una respuesta HTTP exitosa no basta: debe contener JSON completo, lista de clips y tiempos dentro del bloque. Una respuesta inválida prueba otro proveedor; un HTTP 413 subdivide el texto dentro del presupuesto de espera original. Los bloques terminados se guardan antes de continuar; un fallo no los borra. El registro conserva intentos anteriores al reintentar.

### Archivos de la fase 5

| Archivo | Cambio |
|---|---|
| server/ai_selection.py | Solicitudes cancelables, límites, respaldo escalonado, orden medido, circuito, caché, validación y diagnóstico |
| server/pipeline.py | Integra el selector; reutiliza transcripción local y lógica de exportación |
| server/app.py | Opciones por trabajo, estado autenticado, diagnóstico persistente y limpieza de caché al borrar stream |
| server/check_providers.py, server/requirements.txt | Diagnóstico con límites cortos; dependencia HTTPX explícita |
| dist/ai-status.js | Controles, mediciones, etapas y registro de intentos, con texto seguro |
| dist/app.js, dist/index.html, dist/style.css | Integración con subida, polling, historial, errores y diseño adaptable |
| server/test_ai_selection.py | Temporizadores, carrera/cancelación, concurrencia, cuotas, circuito, caché, API autenticada, transportes y CLI sin llamadas reales |
| server/test_fallback.py, server/test_providers.py, server/test_recovery.py | Mantienen pruebas de transportes del editor; escenarios semánticos trasladados al selector nuevo |
| test_ai_frontend.cjs, test_ai_browser.cjs, .github/workflows/tests.yml | Contrato y navegador real con respuestas controladas; regresión existente conservada |
| .env.example, VERSION, README.md, CHANGELOG.md, ACTUALIZAR-WINDOWS.md, docs/estado-proyecto.md, docs/fases-editor.md | Versión 0.18.0, controles, límites, recuperación y aceptación |

### Pruebas de aceptación de la fase 5

1. Actualizar, recargar con Ctrl+F5 y comprobar 0.18.0 en motor e interfaz. Conservar `.env` y volúmenes.
2. Abrir Crear clips → Velocidad y respaldos de IA. Revisar 10 s, modo Rápido, orden adaptativo y 2 bloques. Comprobar que aparecen únicamente proveedores configurados, sin claves.
3. Elegir un tramo corto con voz. Crear clips por criterio. Ver primero la transcripción local y después el contador de bloques, proveedores y exportación.
4. Abrir Ver registro: cada intento muestra duración, modelo y resultado. Si un proveedor ya está sin cuota o falla naturalmente, debe mostrarse el error y continuar con otro; no invalidar claves de producción para ensayar fallos.
5. Si todos fallan, comprobar el mensaje real y el botón Reintentar. Esperar al enfriamiento y reintentar: debe reutilizar transcripción y bloques terminados. Cerrar/reabrir desde Mis streams debe conservar registro y progreso.
6. Crear otro análisis en modo Ahorro y 1 bloque. El registro no debe mostrar dos solicitudes en carrera. Revisar los tiempos reales de la cuenta antes de subir/bajar el límite.
7. Comprobar cache en un reintento o análisis idéntico: aparecen entradas Reutilizado de caché sin consumir otra solicitud. Cambiar criterio/modelo debe exigir nuevas selecciones; subir otra vez el archivo crea un trabajo y transcripción independientes.
8. Abrir un clip existente, aplicar Clips Fuego Sencillos y revisar el resultado con cortes/subtítulos/logo. El editor y las plantillas deben conservar las funciones de las fases anteriores.

Las pruebas automatizadas simulan latencias y respuestas de proveedores y prueban el flujo de UI con datos controlados: no certifican la rapidez, cuotas ni calidad de las cuentas reales del usuario. La precisión de los clips requiere revisar su contenido. No se promete que un stream completo termine en 10 s. Volver a v0.17.0 conserva datos y recupera el selector previo.

## Parche de recuperación 0.18.1

La fase 5 se conserva. El reintento ahora comprueba bloqueos de configuración y espera pausas temporales con cuenta atrás, sin saltarse Retry-After ni repetir transcripción o bloques válidos. Consultar README y ACTUALIZAR-WINDOWS para los límites vigentes y la aceptación del caso 18/46.

## Recuperación continua 0.18.2

Sustituye el límite de recuperación descrito en 0.18.1. Sobrecarga, cuota temporal, conexión o timeout dejan el bloque pendiente y programan otra ronda automáticamente, sin límite de rondas. Los intentos siguen siendo cortos y el enfriamiento respeta Retry-After. El progreso y la transcripción permanecen; una pausa voluntaria permite liberar el worker y continuar luego. Los errores de configuración o de contenido inválido mantienen su diagnóstico real. Ver README y ACTUALIZAR-WINDOWS para uso y comprobaciones vigentes.
