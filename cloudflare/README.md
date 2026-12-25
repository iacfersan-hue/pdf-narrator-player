# PDF Narrator Streaming (prueba independiente)

El reproductor de prueba está en **/stream/**. La aplicación principal y el laboratorio anterior no cambian.
Los archivos se mantienen privados en Google Drive. El navegador obtiene un token solo de lectura, con autorización incremental desactivada, y lo entrega por HTTPS únicamente al Worker configurado. No se guarda el audio en IndexedDB, Cache Storage ni archivos locales. El navegador puede mantener un búfer temporal y necesitar conexión durante toda la escucha. El progreso actual se almacena como segundos y fecha en localStorage, no como audio. Se puede consultar el progreso anterior de Drive pero no se escribe desde esta versión.

## Activación en Cloudflare

1. Acceder a Workers y Pages en el panel de Cloudflare. Utilizar el Worker existente **shiny-flower-fefe** (plan gratuito si está disponible y es adecuado).
2. Abrir **Editar código**, sustituir el código de ejemplo por el contenido completo de `worker.mjs` y desplegar. Otra opción es importar este proyecto y seleccionar `cloudflare` como directorio raíz de compilación con la configuración de Wrangler incluida.
3. En **Configuración > Variables y secretos**, añadir un **secreto** llamado `STREAM_SECRET` (exactamente 64 caracteres hexadecimales generados al azar). En PowerShell de Windows puede generarse localmente así:

   ```powershell
   $bytes = New-Object byte[] 32
   $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
   $rng.GetBytes($bytes)
   $rng.Dispose()
   -join ($bytes | ForEach-Object { $_.ToString('x2') })
   ```

   No enviar el valor por chat ni guardarlo en el repositorio. Desactivar los registros de solicitudes/observabilidad del Worker para evitar registrar enlaces temporales de audio. La fecha de compatibilidad debe ser 2024-11-11 o posterior.
4. Copiar la dirección HTTPS del Worker, con la forma `https://shiny-flower-fefe.iacfersan.workers.dev`. En el navegador abrir el endpoint `/health`: debe mostrar `{"service":"pdf-narrator-stream","version":1,"ready":true}`.
5. Abrir [PDF Narrator Streaming](https://iacfersan-hue.github.io/pdf-narrator-player/stream/), comprobar la dirección del Worker propio ya configurada, pulsar **Comprobar** y **Conectar con Google**.
6. Seleccionar un audiolibro M4B o MP3 y pulsar Reproducir si Safari solicita interacción adicional. Comprobar avance, pausa, saltos y reproducción con datos móviles. Si la sesión de Google caduca, volver a conectar. El ticket cifrado caduca a los 45 minutos como máximo, y Google puede invalidar su token antes; si la reproducción se interrumpe, reintentar desde la posición guardada.

## Seguridad y alcance

- El Worker acepta peticiones de ticket únicamente del origen de la web conocida y solicita el archivo de audio elegido mediante Google Drive. El identificador de archivo, MIME y tamaño se verifican antes de emitir un ticket.
- El ticket AES-GCM es una capacidad temporal para un único archivo. Como cualquier URL temporal de acceso, se debe mantener privada. No contiene el token en claro. No se usa un proxy de URL arbitraria.
- Las peticiones incluyen Range y las respuestas 206 llevan Content-Range y Content-Length. Las respuestas y subpeticiones tienen no-store. No hay paso que acumule el archivo completo en el servidor.
- La cuenta del usuario debe controlar el Worker. Configurar la URL de otro Worker implicaría entregar a ese tercero un permiso temporal de lectura de Drive. No introducir direcciones que no sean propias.
- Los libros no se suben a un almacenamiento adicional. Cloudflare actúa como intermediario HTTPS durante la reproducción y puede aplicar límites o condiciones del plan.
- El reproductor anterior no se modifica ni se activa ningún borrado de archivos. La aplicación no garantiza que iOS no conserve búferes temporales del navegador, ni elimina cachés de versiones previas.

## Prueba local

Desde la carpeta del proyecto, con Node.js 20 o superior:

```sh
node --check stream/app.js
node cloudflare/worker.test.mjs
```

La prueba simula Google Drive con bytes ficticios, verifica autorización, rangos iniciales y finales, HEAD, expiración, manipulación del ticket y no-store. No demuestra el funcionamiento real de Safari ni el despliegue de Cloudflare: es imprescindible probarlo en el iPhone.
