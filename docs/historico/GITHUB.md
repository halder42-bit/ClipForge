> Archivo histórico de 0.7.0. No usar como guía de actualización vigente. Consulta [README actual](../../README.md).

# Guardar ClipForge en GitHub de forma segura

1. Crea un repositorio privado en https://github.com/new (por ejemplo `clipforge`).
2. Descomprime el paquete fuente en una carpeta local. Comprueba que `.gitignore` esté en la raíz.
3. **No subas `.env`, claves API, videos, clips ni datos de Docker.** El `.gitignore` de este paquete excluye esos archivos. Si una clave estuvo expuesta en capturas/chat, revócala y genera otra antes de continuar.
4. En la carpeta raíz abre PowerShell y ejecuta:

```powershell
git init
git add .
git status
```

Revisa `git status`: no debe listar `.env`, videos, ZIP ni claves. Después:

```powershell
git commit -m "Import ClipForge 0.3.1"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/clipforge.git
git push -u origin main
```

Sustituye `TU-USUARIO` por tu usuario y usa la URL de tu repositorio. Si Git no está instalado, instala Git for Windows desde https://git-scm.com/download/win.

## ¿Puede ChatGPT editarlo automáticamente?

Subirlo a GitHub por sí solo no concede acceso de escritura a esta conversación. Para que las futuras ediciones puedan leer/actualizar el repo directamente, conecta GitHub en ChatGPT (Configuración → Apps/Conectores, si la integración está disponible en tu cuenta) y concede acceso solo al repositorio de ClipForge. Si esa conexión no ofrece escritura, puedo preparar parches/ZIP y tú los subes. Nunca añadas claves API al repositorio.
