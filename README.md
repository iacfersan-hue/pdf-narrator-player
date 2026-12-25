# PDF Narrator Cloud 10.0

Reproductor privado de audiolibros de Google Drive para PC e iPhone. La interfaz se aloja en GitHub Pages; el Worker privado de Cloudflare transmite rangos de audio mediante una autorización separada de solo lectura. No se guarda audio para uso sin conexión.

## Versión 10.0
- Biblioteca con favoritos, ficha de autor/categoría y filtros de estado.
- Marcadores y notas en una posición, capítulos manuales y lectura acotada de metadatos de capítulos MP3 ID3v2 (CHAP) y M4B (Nero y pistas de texto QuickTime).
- Estadísticas aproximadas desde v10, velocidad preferida y temporizador de fin de capítulo.
- Dos reintentos automáticos acotados de streaming cuando los permisos siguen vigentes; si es necesaria autorización, se utiliza el botón de reproducción.
- Centro inteligente opcional: Gemini para consultas, resumen, ideas, repaso y guion textual de podcast. El usuario aporta la clave temporal y confirma cada envío de texto. No genera voz ni audio de podcast.

## Puesta en marcha
Usar https://iacfersan-hue.github.io/pdf-narrator-player/?v=1000 con la cuenta de Google ya configurada. No requiere cambiar el Worker que utiliza v9 ni volver a convertir los libros. Mantener el OAuth habitual y la autorización de lectura separada; el código no incluye secretos.

La aplicación usa el archivo de progreso existente y un nuevo archivo privado `pdf-narrator-v10.json` de metadatos personales en Mi unidad, con copia local por cuenta. Las entradas se combinan por fecha (incluyendo borrados); dos escrituras estrictamente simultáneas pueden competir. No se eliminan bibliotecas, audios ni progresos originales.

## Pruebas y límites
`node tests/main-stream.test.cjs app.js`
`node tests/chapters.test.cjs`

Los capítulos no existen en todos los archivos y algunos formatos de metadatos no son compatibles. El lector lee hasta 6 MiB de metadatos por intento y rechaza respuestas sin rangos válidos. El texto sigue siendo de lectura manual, no sincronizado palabra a palabra. La generación de audiolibros, OCR y voces se mantienen en el programa Windows; CarPlay nativo y voz de podcast no forman parte de esta actualización. El navegador puede mantener pequeños búferes temporales. No publicar libros, credenciales ni enlaces privados en GitHub.

