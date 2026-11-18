# Clips Fuego Sencillos · 0.12.1

1. En un clip, pulsa **Editar**, ajusta el inicio y el final y elige **Clips Fuego Sencillos**.
2. Pulsa **Editar con esta plantilla**. ClipForge crea una versión nueva y conserva el original.

## Composición

- Exporta en vertical **9:16**, 1080×1920 y 60 fps.
- Conserva el encuadre completo, centrado y a escala 100%. Si el origen es horizontal o cuadrado, muestra bandas negras para no cortar la imagen.
- La tarjeta es ilustrativa: «TÍTULO» y «LOGO» no se agregan al MP4.

## Pausas y subtítulos

- Whisper VAD detecta la voz localmente; ClipForge recorta las pausas sin voz que duren al menos **0,35 s** y conserva **0,08 s** junto a cada borde del habla.
- Esta detección se basa en actividad de voz, no en que el audio completo caiga por debajo de un nivel. La música o el ruido de fondo no impiden el corte por volumen.
- La misma transcripción local genera subtítulos clásicos, blancos, en MAYÚSCULAS y de hasta dos palabras, ubicados dentro de la imagen.
- Revisa el video exportado: la detección local puede omitir habla muy baja o confundir sonidos parecidos a la voz. Si Whisper no produce segmentos de voz, ClipForge conserva el respaldo de detección por nivel de audio.

El primer uso puede tardar mientras Faster Whisper carga el modelo local.
