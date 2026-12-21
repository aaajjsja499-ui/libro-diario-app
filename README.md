# Libro Diario: web de pruebas

Solo la pantalla de la app de **pruebas**. Usa la base de pruebas; no cargar datos reales.

- `web/`: los archivos que se publican (sin comentarios internos; el código es el mismo).
- `scripts/revisar_claves.sh`: revisión que frena la publicación si aparece una clave secreta, otro proyecto de Supabase, un correo, un teléfono o un archivo que no es de la app.
- `.github/workflows/pages.yml`: corre esa revisión y, si pasa, publica `web/` en GitHub Pages.

La única clave que aparece es la publicable de Supabase, que cualquier navegador recibe igual. Los datos los protegen las reglas de la base y el segundo factor de cada usuario.
