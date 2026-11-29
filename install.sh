#!/bin/bash

# ==============================================================================
# Script de Instalación - MiniXMLVisor
# ==============================================================================
# Ejecútalo como usuario normal (bash install.sh). El script usa sudo solo en
# los pasos que lo necesitan; no hace falta lanzarlo con "sudo bash".
# ==============================================================================

set -u

directorio="/var/www/minixmlvisor"
sitio="minixmlvisor.conf"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INDEX_ACTUAL="${SCRIPT_DIR}/index.html"

# Solo se publica lo que la aplicación necesita (nada de src/, package.json, .env, zips...)
ARCHIVOS_WEB=(index.html view.html config.html css js)
DIRS_DATOS=(XMLs imagenes)

if [ "$EUID" -ne 0 ]; then
    SUDO_CMD="sudo"
else
    SUDO_CMD=""
fi

echo "======================================================"
echo "          Bienvenido al Instalador de MiniXMLVisor    "
echo "======================================================"
echo ""
echo "Elige una opción (1/2):"
echo "1 - Crea un comando en el sistema para lanzar MiniXMLVisor automáticamente en el navegador."
echo "2 - Despliega MiniXMLVisor en el servidor Apache2 local (solo accesible desde este equipo, puerto 8080)."
echo ""
read -r -p "Opción seleccionada (1/2): " option

if [ "$option" = "1" ]; then
    echo ""
    echo "Ruta detectada automáticamente:"
    echo "  -> ${INDEX_ACTUAL}"
    echo ""
    read -r -p "Pulsa [ENTER] para usar esta ruta o ingresa una ruta personalizada: " user_path

    if [ -z "$user_path" ]; then
        target_path="${INDEX_ACTUAL}"
    else
        target_path="${user_path}"
    fi

    if [ ! -f "$target_path" ]; then
        echo "Error: no existe el archivo '${target_path}'. Instalación cancelada."
        exit 1
    fi

    # Ruta absoluta y escapada para que nunca se interprete como código al ejecutar el lanzador
    target_path="$(cd "$(dirname "$target_path")" && pwd)/$(basename "$target_path")"
    target_q="$(printf '%q' "$target_path")"

    launcher="$(mktemp)"
    cat > "$launcher" << EOF
#!/bin/bash
TARGET=${target_q}
if command -v xdg-open > /dev/null 2>&1; then
    xdg-open "\$TARGET"
elif command -v sensible-browser > /dev/null 2>&1; then
    sensible-browser "\$TARGET"
else
    echo "Abriendo \$TARGET en tu navegador..."
    python3 -m webbrowser "\$TARGET" 2>/dev/null || open "\$TARGET" 2>/dev/null
fi
EOF

    # Instalar en /usr/local/bin (propiedad de root, sin permiso de escritura para otros)
    $SUDO_CMD install -m 755 "$launcher" /usr/local/bin/minixmlvisor
    rm -f "$launcher"

    echo ""
    echo "======================================================"
    echo " ¡Comando 'minixmlvisor' instalado con éxito!"
    echo " Ya puedes ejecutar 'minixmlvisor' desde cualquier terminal"
    echo " para abrir tu aplicación directamente en el navegador."
    echo "======================================================"

elif [ "$option" = "2" ]; then

    echo ""
    echo "Instalando y configurando Apache2 para MiniXMLVisor en 127.0.0.1:8080..."

    # Instalar apache2 si no está instalado
    if ! command -v apache2 > /dev/null 2>&1; then
        if command -v apt-get > /dev/null 2>&1; then
            $SUDO_CMD apt-get update && $SUDO_CMD apt-get install apache2 -y || exit 1
        else
            echo "Error: este instalador solo sabe instalar Apache2 con apt-get. Instálalo manualmente."
            exit 1
        fi
    fi

    # Crear directorio web y copiar SOLO los archivos de la aplicación
    $SUDO_CMD mkdir -p "$directorio"
    for item in "${ARCHIVOS_WEB[@]}"; do
        $SUDO_CMD cp -R "${SCRIPT_DIR}/${item}" "$directorio"/
    done

    # Datos del usuario: no se sobrescriben si ya existen (una reinstalación no debe pisar tus XML)
    for dir in "${DIRS_DATOS[@]}"; do
        $SUDO_CMD mkdir -p "$directorio/$dir"
        if [ -d "${SCRIPT_DIR}/${dir}" ]; then
            $SUDO_CMD cp -Rn "${SCRIPT_DIR}/${dir}"/. "$directorio/$dir"/
        fi
    done

    # Módulo necesario para las cabeceras de seguridad
    $SUDO_CMD a2enmod headers > /dev/null

    # Escuchar únicamente en localhost: la app no tiene autenticación y sirve tus XML
    if ! grep -q "^Listen 127.0.0.1:8080" /etc/apache2/ports.conf 2>/dev/null; then
        echo "Listen 127.0.0.1:8080" | $SUDO_CMD tee -a /etc/apache2/ports.conf > /dev/null
    fi

    # Generar VirtualHost en Apache2
    $SUDO_CMD tee /etc/apache2/sites-available/$sitio > /dev/null <<EOF
<VirtualHost 127.0.0.1:8080>
    DocumentRoot $directorio

    <Directory $directorio>
        # Sin listado de directorios, sin seguir enlaces simbólicos ajenos y sin .htaccess
        Options -Indexes +SymLinksIfOwnerMatch
        AllowOverride None
        Require local
    </Directory>

    # Cabeceras de seguridad
    Header always set X-Content-Type-Options "nosniff"
    Header always set X-Frame-Options "DENY"
    Header always set Referrer-Policy "no-referrer"
    Header always set Permissions-Policy "camera=(), microphone=(), geolocation=()"
    Header always set Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; font-src 'self' https://cdnjs.cloudflare.com; img-src 'self' data: blob: https:; frame-src https://www.youtube.com; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

    ErrorLog \${APACHE_LOG_DIR}/minixmlvisor_error_8080.log
    CustomLog \${APACHE_LOG_DIR}/minixmlvisor_access_8080.log combined
</VirtualHost>
EOF

    # Permisos: propiedad de root (el servidor web solo necesita leer, nunca escribir)
    $SUDO_CMD chown -R root:root "$directorio"
    $SUDO_CMD find "$directorio" -type d -exec chmod 755 {} +
    $SUDO_CMD find "$directorio" -type f -exec chmod 644 {} +

    # Habilitar sitio y recargar servidor (solo si la configuración es válida)
    $SUDO_CMD a2ensite $sitio > /dev/null
    if $SUDO_CMD apache2ctl configtest; then
        $SUDO_CMD systemctl restart apache2 || $SUDO_CMD service apache2 restart
    else
        echo "Error: la configuración de Apache no es válida. No se ha reiniciado el servidor."
        exit 1
    fi

    echo ""
    echo "======================================================"
    echo " ¡Tu sitio de MiniXMLVisor ya está operativo en Apache2!"
    echo " Abre tu navegador y accede a:"
    echo "    -> http://localhost:8080"
    echo "======================================================"

else
    echo "Opción no válida. Instalación cancelada."
    exit 1
fi
