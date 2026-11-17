> Guía de la edición anterior 0.7.x. Para la versión vigente consulta [Editor 0.8.0](EDICION-0.8.0.md).

# Edición individual · ClipForge 0.7.2

## Actualizar

En PowerShell, desde la carpeta habitual:

```powershell
git pull
```

Espera a que el hook termine de reconstruir Docker. Si no tienes el hook instalado, ejecuta `docker compose up -d --build`. Abre http://localhost:8000 y recarga con Ctrl + F5. Interfaz y motor deben mostrar 0.7.2. No necesitas modificar `.env` ni añadir proveedores. Se conservan los puertos, el volumen y la configuración actual.

## Editar un clip

1. Abre un stream terminado. Cada clip tiene **Descargar MP4**, **Editar** y una papelera con confirmación.
2. Pulsa **Editar**. Mueve horizontalmente el marcador izquierdo (inicio) y derecho (final). El rango mínimo es 0,25 segundos. También puedes usar las flechas del teclado al enfocar un marcador.
3. Pulsa **Siguiente**.
4. Elige una skill y una plantilla. La skill aplica sus ajustes sobre la plantilla; los controles de esta pantalla permiten cambiarlos para esta versión.
5. Elige formato, encuadre, subtítulos y normalización de volumen.
6. Pulsa **Editar clip**. Al terminar podrás reproducir y descargar el MP4.

**Editar clips**, sobre la lista, muestra casillas para seleccionar el clip que quieres abrir. Esta versión permite seleccionar uno a la vez. La edición en grupo queda fuera de esta actualización.

La exportación se guarda como una versión separada: no sustituye el original ni modifica el ZIP de clips originales. Puedes cerrar la página durante el render. Para recuperar el resultado abre Editar en ese clip y despliega **Versiones editadas de este clip**. Si se interrumpe la consulta, usa **Consultar avance**. Si se reinicia el motor durante un render, la tarea se marca fallida y puedes crear otra versión.

## Skills

Una skill contiene instrucciones y ajustes de edición compatibles con el motor.

- **Agregar skill** permite escribir instrucciones o importar un TXT/MD.
- **Interpretar skill con IA** convierte las instrucciones en ajustes revisables. Usa los proveedores configurados de Gemini, Groq, Cloudflare y OpenRouter; no añade proveedores ni habilita pagos.
- Se muestran las instrucciones que no pueden ejecutarse. No se ignoran en secreto: revisa la advertencia antes de guardar.
- Los controles **Aplicar** permiten decidir qué ajustes impone la skill. Los desmarcados se heredan de la plantilla.
- Se pueden importar recetas JSON con `name`, `instructions` y `settings`. Son datos validados; no se ejecuta código del archivo.

Las skills se interpretan al crearlas, no en cada exportación. Las skills incluidas y los ajustes manuales no consumen tokens. El render y la transcripción de subtítulos se realizan localmente.

## Plantillas desde videos

**Agregar plantilla** permite crear una manualmente o subir un video de ejemplo de hasta **2 minutos / 200 MB**. **Desglosar video con IA** extrae seis fotogramas distribuidos por el video y los envía a Gemini. El motor usa el modelo de Gemini que ya tienes configurado. Esta tarea requiere acceso a imágenes y cuota disponible en ese modelo; no deriva el análisis visual a proveedores configurados solo para texto.

El resultado es una **aproximación editable**: formato, reencuadre fijo, color, tamaño y posición de subtítulos. Revisa y guarda el borrador. La referencia se conserva en el volumen del motor. El análisis de seis imágenes no reproduce exactamente movimientos, fuentes, transiciones o efectos de un editor profesional.

Alcance de esta versión:

- Formato original (máximo 1920px en el lado mayor), vertical 720×1280, cuadrado 1080×1080 y horizontal 1280×720.
- Conservar todo con bandas negras, o llenar el cuadro con recorte central fijo.
- Fuente DejaVu Sans incluida en Docker, con tamaño, colores y posición configurables.
- Subtítulos clásicos, animación pop y resaltado de la palabra activa.
- Normalización de audio opcional.

Todavía no incluye música, B-roll, transiciones entre escenas, seguimiento facial, zoom animado ni eliminación automática de silencios. El botón de recorte manual mantiene el control sobre el inicio y final del clip.

## Subtítulos

Puedes dejar que Whisper genere subtítulos del tramo con marcas por palabra, o importar **SRT/VTT** de hasta 200 KB. Los tiempos del archivo importado deben referirse al clip original completo, empezando en cero; el motor los desplaza según el recorte.

Elige **Animados · pop** o **Dinámicos · palabra destacada** para aplicar la animación. En SRT/VTT, que normalmente solo incluyen tiempos por línea, el resaltado por palabra es aproximado. En los subtítulos de Whisper se utilizan los tiempos de palabra que devuelve el modelo. Se agrupan hasta cuatro palabras y deben revisarse antes de publicar.

También puedes importar un estilo de subtítulos como plantilla JSON. Esta versión no importa proyectos de CapCut, Premiere ni animaciones ASS externas.

```json
{
  "name": "Vertical amarillo",
  "settings": {
    "aspect": "vertical",
    "fit": "contain",
    "caption": "karaoke",
    "font_size": 42,
    "color": "#ffffff",
    "highlight": "#ffdc43",
    "position": "bottom",
    "normalize": false
  }
}
```

## Almacenamiento y comprobaciones

Las bibliotecas y versiones están en `/data/editing`, dentro del volumen existente. Se procesan las ediciones en el mismo worker que el clipping, sin reemplazar el pipeline original. Los archivos editados requieren enlaces firmados y las operaciones requieren APP_TOKEN.

Pruebas locales: regresión del motor, validación de recetas, análisis de referencia con IA simulada, persistencia y recuperación tras reinicio, exportación FFmpeg con video/audio reales y subtítulos importados, enlaces firmados, y contratos de interfaz para selección, ambos marcadores, importación de recetas y reconexión. No se han probado claves reales de IA ni Docker Desktop del usuario. La comprobación visual con Chromium no pudo ejecutarse porque la descarga del navegador falló en el entorno de desarrollo.


## Borrado en 0.7.2

Eliminar un clip también elimina todas sus versiones editadas; eliminar un stream elimina las versiones de todos sus clips. Se bloquea mientras haya una edición asociada en curso o en cola. Las skills, plantillas y videos de referencia se conservan. En Mis streams puedes revisar y seleccionar versiones huérfanas de borrados anteriores antes de eliminarlas. No hay limpieza automática al actualizar.
