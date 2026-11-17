# Historial de versiones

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
