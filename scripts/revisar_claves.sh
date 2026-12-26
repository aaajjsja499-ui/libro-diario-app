#!/usr/bin/env bash
# Revisión de claves antes de publicar la web de PRUEBAS en GitHub Pages.
# Frena (sale con error) si encuentra algo que no debe ser público.
# Uso: bash scripts/revisar_claves.sh [carpeta_del_repo]   (por defecto, la carpeta actual)
set -u
RAIZ="${1:-.}"
cd "$RAIZ" || { echo "No existe la carpeta $RAIZ"; exit 2; }

PROYECTO_PRUEBAS="phnvrktdlzpbgfkusjke"
CLAVE_PUBLICABLE="sb_publishable_fT9EkZdN3H5SCJsfPW7N6Q_YzoJgJ6Z"
PERMITIDOS_WEB="app.js config.js documentos.js estilos.css icono.svg index.html manifest.webmanifest sw.js vendor/jspdf-2.5.2.min.js xlsx.js"
ESTE_SCRIPT="scripts/revisar_claves.sh"

fallas=0
falla() { echo "FRENO: $1"; fallas=$((fallas + 1)); }

# Archivos a revisar: todo el repositorio menos .git y este script (que contiene los patrones).
mapfile -t ARCHIVOS < <(find . -type f -not -path './.git/*' -not -path "./$ESTE_SCRIPT" | sort)
[ "${#ARCHIVOS[@]}" -gt 0 ] || { echo "No hay archivos para revisar"; exit 2; }

buscar() { # $1 = descripción, $2 = patrón (grep -E)
  local r
  r=$(grep -n -I -E -o -- "$2" "${ARCHIVOS[@]}" 2>/dev/null | head -5)
  [ -n "$r" ] && falla "$1"$'\n'"$(echo "$r" | sed 's/^/    /' | cut -c1-120)"
}

buscar "token JWT (clave anon vieja o de servicio)"   'eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}'
buscar "clave secreta de Supabase"                    'sb_secret_[A-Za-z0-9_-]*'
buscar "mención de la clave de servicio"              '[Ss][Ee][Rr][Vv][Ii][Cc][Ee]_?[Rr][Oo][Ll][Ee]'
buscar "token de GitHub"                              '(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})'
buscar "token de Netlify"                             'nf[pc]_[A-Za-z0-9]{20,}'
buscar "conexión directa a una base de datos"         'postgres(ql)?://[^ "]*'
buscar "llave privada"                                '-----BEGIN [A-Z ]*PRIVATE KEY-----'
buscar "clave de AWS"                                 'AKIA[0-9A-Z]{16}'
buscar "clave de una API de IA"                       'sk-(ant-)?[A-Za-z0-9_-]{20,}'
buscar "proyecto de PRODUCCIÓN"                       'nwubmielgejpvkazgdhu'
buscar "contraseña escrita en el código"             '([Pp][Aa][Ss][Ss][Ww][Oo][Rr][Dd]|[Cc]ontrase[nñ]a|DB_PASS)[A-Za-z_]*[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"'$]{4,}'
# jsPDF (web/vendor, licencia MIT) trae en sus avisos de licencia los correos publicos de sus autores: ese unico archivo
# queda fuera de la busqueda de correos, y a cambio tiene que ser exactamente el armado del 25/12/2026 (huella fija abajo).
VENDOR_JSPDF="./web/vendor/jspdf-2.5.2.min.js"
VENDOR_JSPDF_SHA256="718a3a2e7f7c3354c9ebb074c4b160190815a216ae23b987102c997e21acc8ee"
ARCHIVOS_COMPLETOS=("${ARCHIVOS[@]}")
mapfile -t ARCHIVOS < <(printf '%s\n' "${ARCHIVOS_COMPLETOS[@]}" | grep -v -x -F "$VENDOR_JSPDF")
buscar "dirección de correo"                          '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}'
ARCHIVOS=("${ARCHIVOS_COMPLETOS[@]}")
if [ -f "$VENDOR_JSPDF" ]; then
  [ "$(sha256sum "$VENDOR_JSPDF" | cut -d' ' -f1)" = "$VENDOR_JSPDF_SHA256" ] || falla "web/vendor/jspdf-2.5.2.min.js no es el armado conocido (huella distinta)"
fi
buscar "número de teléfono de Paraguay"               '(\+?595[0-9 ]{8,}|\b09[6-9][0-9]{7}\b)'

# Solo el proyecto de pruebas de Supabase.
otros=$(grep -h -I -E -o '[a-z0-9]{20}\.supabase\.(co|in)' "${ARCHIVOS[@]}" 2>/dev/null | grep -v "^${PROYECTO_PRUEBAS}\." | sort -u)
[ -n "$otros" ] && falla "proyecto de Supabase que no es el de pruebas: $otros"

# Solo la clave publicable conocida.
otras=$(grep -h -I -E -o 'sb_publishable_[A-Za-z0-9_-]+' "${ARCHIVOS[@]}" 2>/dev/null | grep -v -x "$CLAVE_PUBLICABLE" | sort -u)
[ -n "$otras" ] && falla "clave publicable distinta de la de pruebas: $otras"

# La carpeta web/ (lo que se publica) solo puede tener los archivos de la app.
if [ -d web ]; then
  while IFS= read -r f; do
    n="${f#web/}"
    case " $PERMITIDOS_WEB " in *" $n "*) ;; *) falla "archivo no permitido en web/: $f" ;; esac
  done < <(find web -type f | sort)
else
  falla "no existe la carpeta web/"
fi

if [ "$fallas" -gt 0 ]; then
  echo "Revisión de claves: $fallas problema(s). NO publicar."
  exit 1
fi
echo "Revisión de claves: OK (${#ARCHIVOS[@]} archivos revisados; solo la clave publicable y la dirección del proyecto de pruebas)."
