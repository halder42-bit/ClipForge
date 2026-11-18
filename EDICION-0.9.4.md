# Propuestas de plantilla desde video · 0.9.4

- **Análisis local:** detecta formato, cadencia y bandas negras. No interpreta zoom, subtítulos, título ni logo.
- **Análisis visual:** intenta aproximar solo los ajustes visibles. Si no detecta un componente, ese control queda desmarcado y no se guarda; puedes marcarlo si quieres fijar un valor manualmente.
- **Subtítulos:** si una plantilla no contiene un estilo de subtítulos explícito, no se añaden subtítulos al aplicarla.
- **Logo:** selecciona el PNG guardado por separado. Si la IA detecta el logo del ejemplo, propone su posición y tamaño; no puede extraer el PNG del MP4.
- **Fallos de IA:** se conserva el análisis local y se muestra un aviso explicando por qué no se completó la interpretación visual.

El MP4 aplanado no conserva capas editables. Las posiciones, zoom y estilos inferidos son aproximaciones revisables, no los valores exactos del proyecto original.
