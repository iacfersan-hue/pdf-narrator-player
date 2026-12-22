# PDF Narrator Player

Reproductor privado experimental para escuchar archivos de audio de Google Drive desde un navegador, con guardado de posición en Google Drive.

## Estado

**Primera versión de prueba**. Ya incluye autorización mediante Google Identity Services, biblioteca de audios accesibles mediante el permiso `drive.file`, reproducción y almacenamiento de posición en `pdf-narrator-player-progress.json`.

Aún no integra la biblioteca Windows PDF Narrator, ni sube audiolibros desde Windows, ni realiza sincronización de texto por frase. La descarga de archivos completos como Blob puede usar mucha memoria con M4B grandes; se optimizará en versiones posteriores. La sincronización entre dispositivos no tiene resolución de conflictos ni protección contra escrituras simultáneas.

## Configuración

1. Publica el repositorio en GitHub Pages desde Settings → Pages → Deploy from a branch → main / (root).
2. En Google Cloud crea un cliente OAuth 2.0 de tipo **Aplicación web**. Autoriza el origen JavaScript `https://iacfersan-hue.github.io`. Mantén tu cuenta como usuario de prueba si la aplicación está en modo pruebas.
3. Entra en `https://iacfersan-hue.github.io/pdf-narrator-player/`, introduce el **ID del cliente web** (no su secreto) y pulsa Conectar con Google.
4. La aplicación solicita solo el alcance `https://www.googleapis.com/auth/drive.file`. Con ese alcance **no ve automáticamente todos los archivos de tu Google Drive**: solo los creados por la propia aplicación o expresamente autorizados. Para importar la biblioteca de Windows hará falta un proceso de migración o transferencia que cree los archivos con esta aplicación web.
5. No publiques libros con copyright, tokens, claves ni secretos en GitHub.

## Seguridad

El código es público, pero el reproductor no contiene audiolibros ni claves privadas. Los tokens OAuth se guardan **solo en memoria**. Se conserva localmente únicamente el identificador público del cliente OAuth web. No se utiliza servidor propio.

## Pruebas iniciales

Verifica el inicio de sesión desde ordenador y iPhone, la carga de archivos autorizados, reproducción y guardado de posición. Después se implementará importación y sincronización robusta.

## Limitaciones

Google Drive web puede impedir reproducción fluida de ficheros grandes en móviles debido a descargas completas y políticas de CORS. Esta versión no es apta todavía para sustituir tu reproductor habitual y no se debe mover ni borrar la biblioteca original.
