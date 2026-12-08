# Historial de versiones

## 0.18.2 — Continuar automáticamente ante fallos temporales de IA

- El análisis permanece activo al agotar una ronda por sobrecarga, cuota temporal, timeout o conexión: espera y reintenta los bloques pendientes sin exigir otro clic. Corrige la detención en 20/21 bloques tras el límite de recuperación de 0.18.1.
- Conserva transcripción, selecciones y caché. Mantiene 10 s por intento, dos consultas globales y una por proveedor; las rondas duran hasta 40 s. Los enfriamientos son progresivos y respetan Retry-After, incluso si supera los antiguos 120 s.
- Cuenta atrás y registro visibles durante toda la espera. Pausar análisis / Continuar análisis permiten parar voluntariamente y recuperar el avance; al pausar se cancelan solicitudes en vuelo y se libera el worker.
- Credenciales, permisos y facturación rechazados, solicitudes inválidas y respuestas sin JSON válido mantienen errores explícitos. No se convierten en un bucle de consultas sin solución.
- AI_SELECTION_COOLDOWN_WAIT queda obsoleto y se ignora, sin requerir cambios de .env. No se modifican modelos, claves, plantillas ni rutas de pago. Sin migración de datos; rollback a v0.18.1.

## 0.18.1 — Recuperación del análisis de IA

- Corrige el reintento que fallaba de inmediato al reutilizar todos los proveedores en pausa o bloqueados.
- Espera temporal visible y acotada (120 s adicionales por bloque), reanudación automática y máximo de una recuperación por proveedor/modelo después del primer intento. Se mantienen los intentos HTTP de 10 s y el límite de dos solicitudes simultáneas.
- Reintentar vuelve a comprobar configuraciones rechazadas, incluidas las heredadas de 0.18.0, sin borrar Retry-After, mediciones, transcripciones ni selecciones guardadas.
- HTTP 400/422 se registra como solicitud rechazada, sin desactivar indefinidamente el proveedor. Los errores finales muestran el motivo y tiempo restante por proveedor.
- Regresión del caso 18/46: reutiliza los 18 bloques y consulta solo los 28 pendientes. Pruebas de HTTP autenticado, recuperación, cuotas largas, cancelación, concurrencia y cuenta atrás en la interfaz con proveedores controlados.
- Parche compatible con 0.18.0, sin migrar datos ni cambiar modelos, claves o políticas de pago.

## 0.18.0 — Fase 5: selección de IA y respaldos medidos

- Intentos cancelables de 10 s, presupuesto de 40 s por bloque y sin pausas fijas de 15/65 s ni reintentos ocultos del SDK.
- Modo Rápido con respaldo a partir de 3 s, modo Ahorro y hasta dos bloques/solicitudes simultáneos.
- Orden por velocidad/fiabilidad medidos, enfriamiento tras fallos, respeto de Retry-After y bloqueo visible de claves/modelos rechazados.
- JSON y tiempos validados antes de elegir ganador; modelo opcional de escalado explícito.
- Transcripción siempre local, reutilizada en los reintentos del trabajo; a los proveedores se envía solo texto y tiempos.
- Caché de selección entre trabajos y registro persistente de proveedores, modelos, tiempos, errores y cancelaciones; limpieza asociada al borrado del stream.
- Controles de velocidad y registro en la interfaz; diagnóstico CLI usa los mismos límites.
- Compatibilidad con editor/plantillas 0.17.0, sin migración de datos. Pruebas con proveedores controlados, sin gastar cuotas reales.

## 0.17.0 — Fase 4: biblioteca gráfica de plantillas

- Tarjetas con portada o esquema de composición para recetas sin imagen, búsqueda por nombre y filtros de plantillas personales/incluidas.
- Corrige el logo ausente en la tarjeta integrada: el navegador carga el PNG junto a la ilustración, fuera del SVG externo.
- Resumen de capas y recursos; comprobación actualizada de disponibilidad antes de iniciar el análisis de silencios.
- Acceso visible a Guardar plantilla en el editor; captura, conservación y eliminación de la portada elegida, sin controles de selección en la imagen.
- Controles de zoom, centro y tamaño/altura de subtítulos en el estilo base.
- Reutilización de composiciones v2 con música, video, imágenes, textos y objetos; corrección del volumen original en la ruta de render directo de plantillas.
- Regresión de crear/editar/copiar/eliminar, portadas, archivos faltantes, adaptación a otro clip y conservación del borrador original.
- Compatible con 0.16.0: no hay migración de datos. La fase 5 espera confirmación.

## 0.16.0 — Fase 3: editor a pantalla completa

- Distribución de recursos, vista previa, inspector y timeline permanente según la referencia.
- Reloj final sin huecos; arrastre, recorte, división, duplicado, eliminación y reordenación de video con audio vinculado.
- Zoom, cabezal arrastrable, magnetismo y atajos con deshacer/rehacer.
- Importación local y biblioteca persistente de audio/video, mezcla con volumen, superposición y objetos; eliminación confirmada con control de referencias.
- Conversión opcional de subtítulos a bloques estáticos editables; el estilo automático sigue disponible y se conserva en las plantillas.
- Composición v2 compatible con recetas anteriores; guarda pistas, recursos, volumen y duraciones proporcionales.
- Exportación FFmpeg y reproducción usan el mismo reloj; pruebas de mezcla, colores, importación, autorizaciones, borrado y sincronía tras reordenar.
- Se conservan silencios, restauración, comparación, flujo de plantillas y versiones previas. Fases 4 y 5 pendientes de confirmación.

## 0.15.0 — Fase 2: recorte, plantillas y revisión

- Abre Editar en el recorte y conserva sus límites durante todo el flujo.
- Muestra todas las plantillas en tarjetas con acciones separadas para elegir, crear, editar y eliminar.
- Prepara silencios y luego estilo/capas antes de abrir el resultado en la timeline; detiene el flujo si falla una etapa.
- Crea composiciones limpias y guarda formato, subtítulos, capas de texto/imagen y miniatura como plantilla reutilizable.
- Actualiza plantillas personales con control de cambios concurrentes; permite editar las incluidas como una copia y confirma la eliminación.
- Adapta las capas proporcionalmente al nuevo tramo, conserva los cortes restaurados y reutiliza el MP4 revisado al exportar sin modificaciones.
- Recupera recorte, composición y tareas pendientes mediante Retomar borrador.
- Mantiene las capacidades actuales de la timeline; fases 3–5 pendientes de confirmación.

## 0.14.0 — Fase 1: silencios editables

- Analiza pausas antes de aplicar la plantilla: VAD local, nivel de audio y marcas por palabra.
- Expone umbral, pausa mínima y respiro; barra por etapas debajo de Analizar, comparación reproducible y duración original/final.
- Presenta los tramos conservados como segmentos y permite restaurar pausas individuales o todas, ajustar bordes y deshacer.
- Suaviza las uniones de audio con crossfades de 20 ms sin pérdida acumulada de sincronía.
- Exporta exactamente los cortes revisados, reutiliza la transcripción y conserva las restauraciones manuales.
- Muestra el diagnóstico real de FFmpeg y conserva los segmentos previos cuando falla el análisis.
- Incluye las vistas previas de silencios en la limpieza asociada al clip/stream.
- Mantiene la interfaz actual y deja las fases 2–5 pendientes de confirmación.

## 0.13.0

- Abre los clips en un editor manual con vista previa y pistas de video, texto e imagen.
- Permite dividir/eliminar segmentos, añadir capas de texto e imágenes PNG/JPG/WebP, moverlas con el mouse, ajustar duración y usar deshacer/rehacer. El borrador queda guardado en el navegador.
- Extiende el renderizado para componer las capas y conservar su sincronización al retirar segmentos o silencios; el audio original se mantiene junto al video.
- Conserva **Clips Fuego Sencillos** como estilo base opcional. Esta primera versión todavía no incluye música en pistas separadas, transiciones ni fotogramas clave.

## 0.12.3

- Incorpora el logo PNG KICK FuegoB23 a la plantilla **Clips Fuego Sencillos**.
- Mantiene el video completo centrado y coloca el logo debajo, con una separación del 10% de la altura del video y un ancho equivalente al 100% del lienzo 9:16.
- Actualiza la tarjeta de la plantilla para mostrar el logo real.

## 0.12.2

- Corrige las pausas que quedaban dentro de una misma frase en **Clips Fuego Sencillos**. El editor mide los intervalos de voz directamente en el audio y corta también el video en esos puntos.
- Genera los subtítulos de la plantilla después de los cortes. El resultado indica cuántas pausas se recortaron y cuántos segundos se eliminaron.
- Ajusta la dependencia de lectura de audio a una versión compatible con Faster Whisper y desactiva la telemetría de los modelos locales.

## 0.12.1

- Hace más visible el nombre de la plantilla en su tarjeta.
- Detecta localmente la voz con Whisper VAD y corta las pausas de al menos 0,35 s, conservando 0,08 s junto a cada borde del habla. La detección ya no depende de que el audio de fondo quede por debajo de un umbral de volumen.

## 0.12.0

- Renombra la plantilla integrada como **Clips Fuego Sencillos** y baja la burbuja de título de la ilustración hasta el fotograma.
- Cambia el encuadre a 9:16 con el video completo y centrado, sin recortar los bordes.
- Activa la detección local de silencios y genera subtítulos clásicos blancos, en MAYÚSCULAS, en grupos de hasta dos palabras y dentro de la imagen.

## 0.11.2

- Rediseña la ilustración de la tarjeta: el video ahora ocupa un fotograma 16:9 centrado a escala 100% del ancho dentro del lienzo vertical 9:16; el título queda arriba y LOGO abajo.
- Actualiza la caché de la ilustración y sincroniza la versión del motor y la interfaz.

## 0.11.1

- Corrige la ilustración de la tarjeta de plantilla: el servidor ahora entrega el SVG como recurso público con el tipo MIME correcto.
- Sincroniza la versión del motor y de la interfaz en 0.11.1.

## 0.11.0

- Simplifica la edición de clips: el flujo visible ahora es recorte y selección de una plantilla automática mediante tarjeta visual.
- Retira del flujo las opciones de skills y los controles de edición manual.
- Añade una tarjeta gráfica vertical a color con las zonas ilustrativas «TÍTULO» y «LOGO»; aclara que estas etiquetas de muestra no se superponen al MP4.
- El preset vertical aplica formato 9:16, recorte centrado y subtítulos dinámicos.

## 0.10.2

- Hace interactiva la calibración: arrastra el video para mover el centro, usa la rueda para ajustar el zoom y arrastra zonas visibles para ubicar un nuevo título y PNG.
- Aclara que texto y logos incrustados en el MP4 no se pueden mover ni extraer; muestra marcadores punteados para las capas nuevas.
- Agrupa los ajustes en secciones plegables y explica para qué sirve cada grupo; simplifica las casillas que indican qué valores se guardan.

## 0.10.1

- Corrige la inicialización de la vista previa cuando el formulario de plantillas no tiene un video cargado y evita depender de propiedades no disponibles en todos los controles dinámicos.

## 0.10.0

- Añade un asistente de calibración visual para crear plantillas sin IA, con fotograma de referencia y vista previa de salida.
- Permite ajustar y previsualizar formato, encuadre, zoom, título, subtítulos y PNG; arrastrar el título y el logo en la vista previa guarda sus posiciones.
- El resultado local se etiqueta como medición técnica y ya no aparece como error de revisión; la guía de calibración explica qué se mide y qué se configura en la vista previa.

## 0.9.5

- Refuerza el prompt de análisis visual para exigir una descripción real y limitar los efectos no soportados a los que aparecen en el video.
- Si un proveedor repite literalmente el texto de ejemplo «resumen breve», se considera una respuesta sin contenido y se prueba el siguiente respaldo.
- Distingue en el mensaje de revisión las limitaciones del análisis local y de la interpretación visual.

## 0.9.4

- Si falla la interpretación visual, conserva el borrador local y muestra la causa; ya no confunde un fallo de IA con un error al obtener o cargar el video.
- La IA solo propone ajustes que logra inferir. Los controles no detectados quedan sin marcar y no se guardan; los subtítulos no se agregan por defecto al aplicar una plantilla.
- El análisis local solo fija formato y cadencia; no inventa encuadre, subtítulos ni posición/tamaño de logo. Una plantilla conserva la geometría del logo solo si se pudo estimar.

## 0.9.3

- Reduce a 10 segundos el tiempo máximo por proveedor visual al analizar una plantilla. El sistema pasa al siguiente respaldo al vencer el tiempo o al detectar un error compatible con respaldo.
- Limita a 60 segundos el proceso completo de interpretación visual para evitar esperas largas. No cambia los tiempos del análisis normal de streams.

## 0.9.2

- Muestra una barra de progreso propia justo debajo de «Analizar video», tanto durante la subida como durante el análisis de la referencia.
- La IA visual ahora puede proponer aproximaciones revisables de zoom, subtítulos, título y posición/tamaño del logo; los elementos inciertos se muestran como pendientes de revisión, no como opciones imposibles de aplicar.
- Aclara que el recorte detectado localmente describe la zona sin bandas negras y no el zoom original; un MP4 aplanado no conserva capas ni el PNG del logo.

## 0.9.1

- El análisis visual de videos de referencia usa la cadena de proveedores configurada y cambia al siguiente ante cuota agotada, demora o fallo temporal. La espera por proveedor está limitada; los proveedores/modelos de solo texto se omiten.
- Se puede cargar o elegir un PNG al crear una plantilla; el logo queda asociado a los ajustes guardados.
- Se conserva el análisis local y la revisión manual de las propuestas.

## 0.9.0

- Separa el flujo de edición en modos skill, plantilla y manual; la modalidad automática queda anunciada como próximamente y deshabilitada.
- Oculta las instrucciones extensas de la skill y permite afinar sus ajustes desde los controles manuales. Plantillas y skills no se aplican juntas.
- Amplía el logo hasta 100% del ancho del lienzo. Añade fondo de título cuadrado/redondeado, ancho ajustado al texto o fijo, color y opacidad.
- Añade mayúsculas, minúsculas y título para subtítulos; los ajustes se conservan al guardar recetas y estilos.
- v0.8.2 permanece disponible para recuperación.

## 0.8.2

- Permite eliminar skills y plantillas personales desde el editor, con confirmación. Las recetas integradas quedan protegidas y los clips y exportaciones existentes se conservan.
- El motor elimina la receta de la biblioteca y actualiza los selectores al terminar.
- v0.8.1 permanece disponible para recuperación.

## 0.8.1

- Corrige importación de Markdown con valores descriptivos, énfasis Markdown y frases como «Conservar todo». Los valores inválidos quedan como avisos revisables en vez de abortar la tarea.
- Añade barra visible de progreso durante la lectura local de skills y una regresión con el formato real de la skill del usuario.
- v0.8.0 sigue disponible mediante su etiqueta.

## 0.8.0

- Plantillas completas: zoom fijo 100–400%, centro ajustable, PNG persistente, título, estilos de subtítulos, limpieza y FPS. Vista previa de composición y exportación de ajustes JSON.
- MD/TXT se interpretan localmente y muestran ajustes no reconocidos; se elimina la dependencia de IA para importar recetas. Consulta de tareas limitada y salida del formulario disponible.
- Referencias: análisis local con progreso, e interpretación visual Gemini opcional en proceso aislado con límite de 180 s. Borrador revisable; no recuperación exacta de capas.
- Detección de silencios por volumen y eliminación opcional de muletillas con Whisper local. Cortes comunes a audio/video y recálculo de subtítulos.
- Biblioteca de estilos de subtítulos JSON/ASS adaptados, vista previa de texto, pop/karaoke/fade/slide, contorno/sombra y grupos de palabras configurables. No admite paquetes CapCut.
- Salida 1080p a 60 fps por defecto, H.264 CRF 18 y AAC 192 kb/s. Original conserva dimensiones hasta 1920 px. No añade superresolución ni seguimiento facial.
- Pruebas de render, sincronización, limpieza, importación, validación y bibliotecas; comprobación real en navegador en CI.

Las recetas nuevas no son aplicables en 0.7.x. Las recetas anteriores y los originales no se modifican. v0.7.2 permanece recuperable. El exportador original de clips no cambia; persiste la diferencia conocida de FFmpeg 7.1.5.

## 0.7.2

- Retirada la integración directa con Mistral: motor, respaldo predeterminado, configuración de ejemplo, tarjeta y consumo.
- Las listas de respaldo heredadas omiten Mistral aunque aún tengan una clave; no se llama a su API. Se conserva la ocultación de claves antiguas en errores.
- Pruebas actualizadas para Cloudflare/OpenRouter y regresión de configuraciones heredadas. No cambia el modelo configurado en Cloudflare, los datos ni el exportador.
- La etiqueta v0.7.1 conserva la versión anterior para recuperación.

## 0.7.1

- Borrar clips/streams elimina sus versiones editadas asociadas; se bloquea si hay ediciones activas o en cola.
- Revisión de versiones huérfanas con tamaños, selección explícita, confirmación y comprobación de que el listado no cambió antes de borrar. No se borran archivos automáticamente al actualizar.
- Tarjeta Mistral opcional, visible solo cuando está configurado. Se conserva como respaldo para análisis de streams.
- README y guía Windows vigentes; documentación anterior separada como histórica. El actualizador lee VERSION y conserva la configuración del usuario.
- Etiquetas inmutables por entrega y preservación de 0.7.0. Archivado de tres ramas antiguas sin fusionarlas, condicionado a que sus commits coincidan con la revisión.
- Pruebas de alcance de borrado, ediciones activas, autenticación, listado desactualizado, fallos de permisos, Mistral, interfaz de limpieza y referencias Git.

No cambia el formato de datos, los puertos, el modelo de IA, el análisis ni el exportador FFmpeg. Volver de 0.7.1 a 0.7.0 conserva compatibilidad de lectura; no recupera archivos eliminados. Continúa pendiente la diferencia preexistente de relleno inicial de video con FFmpeg 7.1.5.

## 0.7.0

Base de recuperación: `3bb12edd7e0dc8a487e6551a7aeb0878a1d0c2ee`. Editor individual, recetas reutilizables y exportaciones versionadas. Historial anterior en [docs/historico/README.md](docs/historico/README.md).
