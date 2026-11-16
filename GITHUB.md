# Versiones y ramas de ClipForge

`main` es la base vigente. Los cambios se preparan en una rama de trabajo y un pull request, se prueban y luego se integran. No se publica `.env`, respaldos, videos ni volúmenes.

## Numeración y recuperación

- Correcciones o ajustes técnicos: 0.7.0 → **0.7.1** → 0.7.2.
- Funciones grandes o cambios importantes: 0.7.x → **0.8.0**.
- Una versión por entrega, no por archivo. Actualizar VERSION, interfaz, referencias de scripts y documentación; registrar cambios en CHANGELOG.
- Cada entrega comprobada de main recibe una etiqueta `vX.Y.Z`. Nunca se mueve una etiqueta existente a otro commit. La automatización falla si se intenta reutilizar un número para contenido diferente.
- `v0.7.0` identifica `3bb12edd7e0dc8a487e6551a7aeb0878a1d0c2ee`, también preservado en `recovery/v0.7.0`.
- El job `version` corre solamente después de aprobar `tests` en un push de main. Usa permiso contents:write para crear referencias; no despliega en tu computador.
- Si ese job falla, consulta sus logs: no declares la entrega etiquetada hasta verificarlo. No se debe cambiar una etiqueta para reparar una entrega; se crea otra versión.

Para regresar a una versión: [ACTUALIZAR-WINDOWS.md](ACTUALIZAR-WINDOWS.md). Git conserva código; para recuperar videos eliminados necesitas respaldos de datos. Reconstruir código antiguo con dependencias por rangos no garantiza reproducir la misma imagen Docker.

## Ramas históricas revisadas para 0.7.1

Se compararon los cambios desde su ancestro común y la implementación vigente de main. Ninguna se fusiona completa.

| Rama | Commit conservado | Decisión |
|---|---|---|
| `feature/accurate-trim-preview` | `1f6c30d7090cbc28b6efd164f415b8806404a7fa` | La duración por FFprobe, proxy reproducible, recuperación y reutilización del original ya están presentes en main con mejoras posteriores. Conservar como archivo. |
| `fix/manual-trim-duration-input` | `8c7462c7943e4f5cb903226f5b14cb4d8a943a1c` | Corregía campos de duración manual que fueron eliminados al adoptar duración automática. No reincorporar ese flujo. |
| `fix/clip-audio-video-start-sync` | `cff39ccdfb438707aeda223051aa1e9ace59e19d` | Reiniciaba PTS de audio/video por separado; main conserva un origen temporal común y pruebas de eventos sincronizados. No reincorporar el exportador antiguo. |

Al aprobar main 0.7.1, `scripts/release_refs.py` crea etiquetas `archive/<nombre-de-rama>` en esos commits y retira las tres ramas activas **en una operación Git atómica**. Antes verifica que no hayan avanzado; si detecta cambios, aborta sin borrar ni sobrescribir referencias. Las etiquetas conservan todo el historial alcanzable y permiten recuperar una rama. En versiones posteriores no vuelve a ejecutar ese archivado.

Ejemplo de recuperación de una rama histórica:

```sh
git fetch origin --tags
git switch -c investigar-preview archive/feature/accurate-trim-preview
```

No usar esta rama antigua como versión de producción. Para desarrollar funcionalidades nuevas, partir de main actualizado.
