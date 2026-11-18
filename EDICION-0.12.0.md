# Clips Fuego Sencillos · 0.12.0

1. En un clip, pulsa **Editar**, ajusta el inicio y el final y elige **Clips Fuego Sencillos**.
2. Pulsa **Editar con esta plantilla**. ClipForge crea una versión editada y conserva el original.

## Composición

- Exporta en vertical **9:16**, 1080×1920 y 60 fps.
- Conserva todo el encuadre original a escala 100% y centrado, sin cortar bordes. Si el origen es horizontal o cuadrado, se ven bandas negras para mantener la imagen completa.
- La tarjeta es ilustrativa. Sus etiquetas «TÍTULO» y «LOGO» no se agregan al MP4.

## Limpieza y subtítulos

- La plantilla activa el detector local de FFmpeg. Recorta silencios por debajo de −35 dB con duración mínima de 0,35 s y conserva 0,08 s de margen junto a cada borde de voz para reducir cortes de sílabas.
- ClipForge transcribe localmente con Faster Whisper para sincronizar subtítulos; esta plantilla no necesita una API de IA.
- Los subtítulos son clásicos, blancos y en MAYÚSCULAS, en grupos de hasta dos palabras. Se ubican cerca del borde inferior de la imagen del video, incluso cuando el formato original deja bandas negras.

Los tramos demasiado breves o el audio muy bajo pueden no detectarse como silencio. Revisa el MP4 resultante: la detección depende del nivel de audio y conserva un pequeño margen alrededor de la voz.
