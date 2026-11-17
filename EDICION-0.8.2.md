# Editor reutilizable · ClipForge 0.8.2

## De un clip a tu plantilla

1. En un clip, pulsa **Editar**, selecciona el tramo y continúa.
2. Elige Vertical (1080×1920), Horizontal (1920×1080) o Cuadrado (1080×1080). Original conserva el tamaño hasta 1920 px en el lado mayor.
3. Ajusta el encuadre y el zoom. **100% es la escala del encuadre elegido**: «Conservar todo» parte del video completo con bandas; «Llenar» parte del tamaño necesario para cubrir el lienzo. Para el ejemplo de 316%, elige Conservar todo y escribe 316. No son necesariamente los mismos porcentajes que usa otro editor.
4. Usa los controles horizontal/vertical para centrar a la persona. El encuadre es fijo, sin detección ni seguimiento de quién habla. La composición muestra un fotograma del inicio seleccionado; vuelve al recorte si necesitas elegir otro punto.
5. Escribe el título, ajusta su altura para no tapar la cara y carga tu PNG (hasta 2 MB, máximo 4096×4096). El PNG queda en el motor y puede reutilizarse. Posición y tamaño forman parte de la plantilla.
6. Elige los subtítulos y, opcionalmente, la limpieza del habla.
7. Pulsa **Guardar esta edición como plantilla**, pon un nombre y guarda. En otro clip, selecciona esa plantilla con la skill «Edición limpia» para conservar sus ajustes. Cada rostro puede ocupar otro lugar: revisa el encuadre antes de exportar.

La plantilla guarda formato, encuadre, zoom, título, referencia al PNG, subtítulos, limpieza, normalización y FPS. El texto del título también se repite; cámbialo cuando corresponda. No guarda el tramo temporal ni el SRT del clip anterior. Las skills se aplican encima de la plantilla y los controles finales encima de ambas.

## Importar Markdown sin esperas de IA

TXT y MD se interpretan **localmente**, sin llamadas a proveedores. Sirve tanto en skills como en plantillas. Se admiten líneas de ajustes y un bloque JSON; las frases no reconocidas se muestran para revisión. No se ejecutan comandos ni instrucciones contenidas en archivos.

```text
# Vertical con subtítulos
formato: 9:16
encuadre: conservar
zoom: 316%
subtitulos: pop
color: #ffffff
highlight: #ffdc43
eliminar silencios: si
normalizar: si
```

Una descripción libre no es una receta ejecutable exacta. Si no se reconoce ningún ajuste, se muestra un error y un ejemplo. JSON exportado por ClipForge conserva los valores exactos. El PNG debe cargarse de nuevo al trasladar la receta a otro motor: el JSON solo referencia el recurso guardado.

## Crear desde un video terminado

Carga una referencia de hasta **2 minutos / 200 MB**. Hay progreso de subida y de análisis:

- **Local:** lee resolución, cadencia y bandas negras en cuatro muestras. Propone el formato. Completa manualmente logo, título, subtítulos, zoom y centro.
- **Gemini opcional:** envía seis fotogramas a tu proveedor para proponer estilo visual, colores y subtítulos. Consume su cuota y tiene un límite de 180 segundos para la interpretación, ejecutada en un proceso aislado. No necesita Mistral.

Ambos producen un borrador que debes revisar y guardar. Un MP4 ya exportado no contiene sus capas originales: no se puede recuperar con exactitud el PNG transparente, la escala original, las fuentes o las animaciones de un proyecto CapCut. El análisis no identifica al hablante. La consulta tiene un límite de seis minutos y puedes dejar de esperar o cerrar el editor; eso no cancela un trabajo ya iniciado en el motor. Los procesos FFmpeg y el análisis visual tienen límites propios.

## Silencios y muletillas

**Silencios:** FFmpeg detecta volumen bajo, sin IA. El umbral inicial es −35 dB, duración mínima 0,5 s y margen de voz 0,12 s. Música o ruido de fondo pueden impedir detectar un silencio. Si corta demasiado, reduce el umbral (más negativo), aumenta duración mínima o margen.

**Muletillas:** Whisper local transcribe con tiempos por palabra. Se buscan coincidencias literales de la lista separada por comas (por defecto «eh, em, este, o sea»). Whisper es IA local, sin API de pago; el primer uso puede descargar un modelo. Una palabra como «este» puede ser necesaria en una frase: revisa siempre el resultado.

Los intervalos se aplican a audio y video juntos. Los subtítulos se trasladan a la nueva línea temporal. Se informa cuántos segundos se eliminaron; el original permanece intacto. No se permite borrar todo el clip ni producir más de 120 tramos en una edición.

## Subtítulos animados reutilizables

Disponibles: clásicos, pop, palabra destacada, entrada suave y entrada desde abajo. Ajusta colores, tamaño, palabras por grupo, posición, contorno y sombra. La vista previa usa «ClipForge» como texto ilustrativo; el MP4 es la referencia final de movimiento y sincronización.

**Guardar / importar estilo animado** crea un elemento de biblioteca independiente. Admite JSON ClipForge y ASS; de ASS se adapta el primer estilo, sus colores, tamaño, alineación y una animación compatible. No ejecuta dibujos, comandos ni efectos externos. Usa DejaVu Sans. No admite paquetes propietarios de CapCut. Para importar las palabras y tiempos reales del clip, usa SRT/VTT en el campo separado.

## Exportación y recuperación

Exportación MP4 H.264, CRF 18, AAC 192 kb/s y 60 fps por defecto (30 fps opcional). Convertir a 1080p/60 fps no crea detalle ni movimiento original; no hay superresolución ni interpolación neuronal. Un zoom fuerte amplifica defectos del video original. El render puede ser más lento que en 0.7.x, según CPU y duración.

Actualiza con `git pull` si tienes el hook automático instalado; espera a que Docker termine y recarga con Ctrl+F5. Para volver al código anterior, `git fetch origin --tags`, `git switch --detach v0.7.2` y `docker compose up -d --build`, con trabajos detenidos. Las plantillas/skills creadas en 0.8.2 incluyen ajustes que 0.7.2 no entiende: al volver, utiliza las plantillas anteriores o las incorporadas. No se migran ni sobrescriben tus recetas antiguas. Las exportaciones MP4 permanecen disponibles; cambiar código no restaura archivos borrados.


## Eliminar una receta personal

En el selector de skill o plantilla, elige una opción que hayas creado y pulsa **Eliminar skill guardada** o **Eliminar plantilla guardada**. Confirma la eliminación. Las opciones integradas no se pueden borrar; los clips y MP4 ya exportados se conservan.
