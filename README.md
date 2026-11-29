# MiniXMLVisor

MiniXMLVisor es una aplicación web pensada para crear, organizar, visualizar y editar archivos `.xml` desde una interfaz sencilla y visual. El objetivo es poder gestionar pequeños conjuntos de datos personales sin depender de programas de terceros más pesados ni de instalar una base de datos.

El proyecto ha ido evolucionando para incorporar herramientas de visualización, edición y organización de la información, manteniendo una interfaz web y una configuración adaptable al uso de cada persona.

## Características principales

### Gestión de documentos XML

- Vinculación de una carpeta local para trabajar con los archivos XML que contiene.
- Búsqueda de documentos desde el panel principal.
- Creación de nuevos archivos XML indicando el nombre del documento, el elemento raíz, el elemento que representa cada registro y sus campos.
- Apertura de los documentos en una vista específica de trabajo.
- Descarga del XML actualizado después de realizar cambios.

### Visualización y edición de datos

- Dos formas de consultar la información: vista de tabla y vista de tarjetas.
- Alternancia entre **Modo Visualización** y **Modo Administrador**.
- En el modo de administración, posibilidad de añadir y eliminar filas y columnas y modificar los datos.
- Búsqueda rápida dentro de los registros.
- Ordenación y reorganización de columnas.
- Configuración del campo que se utiliza como título en las tarjetas.
- Ajustes de densidad de tabla, numeración de filas y presentación de imágenes.
- Configuración del tipo de campo para representar texto, imágenes, enlaces web, descripciones o vídeos de YouTube.

### Filtros avanzados

- Creación de varios filtros independientes sobre los campos de la tabla.
- Combinación de condiciones mediante lógica **AND** (deben cumplirse todas) u **OR** (basta con que se cumpla una).
- Visualización de los filtros activos y posibilidad de eliminarlos o limpiarlos.

### Imágenes

- Configuración de un directorio dedicado a las imágenes.
- Uso del nombre del archivo de imagen en los registros para localizarlo dentro del directorio configurado.
- Carga de imágenes al catálogo local mediante selección de archivos o arrastrar y soltar.
- Almacenamiento de imágenes en IndexedDB del navegador para su reutilización.
- Ajuste de cómo se muestran las imágenes: contener o recortar, y posición de enfoque.

### Relaciones entre documentos XML

- Definición de relaciones entre campos de distintos archivos XML.
- Selección del documento de destino, campo local y campo remoto.
- Consulta de información relacionada desde la vista del documento.

### Perfil y preferencias

- Personalización del nombre o alias y de la imagen o icono de perfil.
- Selección del modo inicial al abrir la aplicación.
- Activación de confirmaciones antes de borrar filas o columnas.
- Exportación e importación de la configuración en formato JSON.
- Restauración de los ajustes predeterminados.

## Requisitos previos

Para utilizar MiniXMLVisor necesitas:

- Un navegador moderno compatible con la **File System Access API**. Se recomienda Google Chrome o Microsoft Edge actualizado.
- Permitir al navegador acceder a la carpeta local que quieras vincular.
- Conexión a Internet para cargar Font Awesome desde su CDN (los recursos locales de la aplicación no requieren un servidor de aplicaciones).

No necesita Node.js, npm, una base de datos externa ni servicios de backend.

**Apache2 es opcional:** únicamente es necesario si quieres utilizar la segunda modalidad del instalador, que publica la aplicación en un servidor Apache local.

## Instalación

### 1. Descargar el proyecto

Clona el repositorio:

```bash
git clone https://github.com/SergiioAlfaro/MiniXMLVisor.git
cd MiniXMLVisor
```

También puedes descargar el ZIP del repositorio y extraerlo en tu equipo.

### 2. Ejecutar el instalador

Da permisos de ejecución al instalador y ejecútalo como usuario normal:

```bash
chmod +x install.sh
./install.sh
```

El instalador ofrece dos modalidades:

#### Opción 1. Crear el comando `minixmlvisor`

- Crea un lanzador en `/usr/local/bin/minixmlvisor`.
- Permite utilizar la ruta de `index.html` detectada automáticamente o indicar otra.
- Al ejecutar `minixmlvisor` desde una terminal, abre la aplicación en el navegador predeterminado.
- Solicita permisos de administrador únicamente para instalar el lanzador en `/usr/local/bin`.

Una vez instalado, inicia la aplicación con:

```bash
minixmlvisor
```

#### Opción 2. Desplegar en Apache2 local

- Instala Apache2 mediante `apt-get` si todavía no está instalado.
- Copia los archivos necesarios a `/var/www/minixmlvisor`.
- Configura un VirtualHost para escuchar únicamente en `127.0.0.1:8080`.
- Habilita las cabeceras de seguridad y el sitio de Apache.
- Comprueba la configuración antes de reiniciar Apache.

Después, abre en el navegador:

```text
http://localhost:8080
```

Esta modalidad está configurada para acceso local desde el propio equipo, no para publicar la aplicación en Internet ni para ofrecer acceso a otros dispositivos de la red.

## Primeros pasos

1. Abre MiniXMLVisor.
2. En el panel **Mis Documentos**, pulsa **Vincular Carpeta Local** y selecciona la carpeta donde guardas tus archivos XML.
3. Concede al navegador los permisos solicitados para leer y modificar los archivos de esa carpeta.
4. Selecciona un documento para abrirlo.
5. Utiliza el botón superior para alternar entre el modo de visualización y el modo administrador.
6. Si necesitas modificar la estructura o los datos, activa el modo administrador y realiza los cambios.
7. Descarga el XML actualizado mediante **Descargar XML**.
8. Accede a **Perfil y Configuración** para personalizar las relaciones, las imágenes y las preferencias de visualización.

Si el navegador pierde el permiso de acceso a la carpeta vinculada, utiliza la opción **Restaurar Acceso** que aparece en el panel principal y vuelve a autorizarla.

## Estructura del proyecto

```text
MiniXMLVisor/
├── index.html              # Panel principal y gestión de documentos
├── view.html               # Vista de tabla y tarjetas para los XML
├── config.html             # Panel de configuración y preferencias
├── css/
│   └── style.css           # Estilos de la aplicación
├── js/
│   ├── dashboard.js        # Lógica del panel principal
│   ├── table.js            # Lectura, visualización y edición de datos XML
│   └── config.js           # Gestión de configuración y preferencias
├── XMLs/
│   └── minixmlvisor.xml    # Archivo XML incluido en el proyecto
├── imagenes/               # Directorio de imágenes utilizado por la aplicación
├── install.sh              # Instalador para Linux
├── .env.example             # Ejemplo de variables de entorno
└── .gitignore               # Exclusiones de Git
```

El directorio `imagenes/` puede crearse al configurar o desplegar la aplicación. El instalador de Apache también prepara los directorios de datos necesarios.

## Almacenamiento y privacidad

MiniXMLVisor funciona principalmente en el navegador. La configuración, los permisos de acceso a carpetas y el catálogo de imágenes utilizan mecanismos de almacenamiento del propio navegador, como `localStorage` e IndexedDB. Los archivos XML se trabajan en la carpeta local que el usuario autoriza y los cambios se pueden descargar como un nuevo archivo XML.

La aplicación no incorpora un backend propio ni una cuenta de usuario centralizada. Ten en cuenta que los datos almacenados en el navegador dependen del perfil del navegador utilizado: borrar sus datos puede eliminar preferencias, permisos guardados y el catálogo local de imágenes. Conserva copias de seguridad de tus XML importantes.

En la modalidad Apache, el instalador limita el servicio a `127.0.0.1:8080`. No debe cambiarse esa configuración para exponer la aplicación en una red sin implementar antes los controles de autenticación y autorización adecuados. El proyecto no incluye un sistema de inicio de sesión.

## Tecnologías utilizadas

- **HTML5** para la estructura de las páginas.
- **CSS3** para el diseño y la adaptación de la interfaz.
- **JavaScript** para la lógica de la aplicación y el tratamiento de los XML.
- **File System Access API** para vincular carpetas locales desde el navegador.
- **IndexedDB** para guardar referencias de carpetas e imágenes.
- **localStorage** para conservar preferencias y configuración.
- **Apache2** como opción de despliegue local.
- **Font Awesome 6.5.1** para los iconos de la interfaz.

## FAQ

#### ¿Necesito instalar una base de datos?

No. MiniXMLVisor trabaja con archivos XML y utiliza el almacenamiento del navegador para guardar preferencias, permisos y el catálogo de imágenes.

#### ¿Puedo utilizar cualquier navegador?

La vinculación de carpetas locales depende de la File System Access API. Por eso se recomienda utilizar una versión actualizada de Chrome o Edge. Otros navegadores pueden no ofrecer todas las funciones.

#### ¿Por qué tengo que volver a conceder acceso a mi carpeta?

Por seguridad, el navegador puede solicitar de nuevo permiso para acceder a una carpeta local. Si ocurre, utiliza **Restaurar Acceso** desde el panel principal.

#### ¿Los cambios se guardan automáticamente en el XML original?

La aplicación permite editar los datos y descargar el XML actualizado. Revisa y conserva el archivo descargado para no perder los cambios.

#### ¿Puedo relacionar información de varios XML?

Sí. Desde el panel de configuración puedes crear relaciones indicando el archivo de destino y los campos que conectan los registros.

#### ¿Puedo utilizar MiniXMLVisor desde otro equipo de la red?

La configuración de Apache incluida en el instalador escucha únicamente en `127.0.0.1:8080`. Está pensada para uso local y no para acceso remoto.

#### ¿Habrá nuevas versiones?

MiniXMLVisor es un proyecto personal que puede seguir evolucionando. No se garantiza una frecuencia concreta de actualizaciones ni la publicación de futuras versiones.

## Autor

Proyecto desarrollado por **Sergio Alfaro**.

- GitHub: [@SergiioAlfaro](https://github.com/SergiioAlfaro)
- YouTube: [@Sergiio_66](https://www.youtube.com/@Sergiio_66)

## Nota sobre el proyecto

MiniXMLVisor nació de una necesidad personal: disponer de una herramienta ligera y visual para gestionar pequeños conjuntos de datos sin tener que recurrir a programas externos más pesados. También forma parte de una experimentación personal con herramientas de inteligencia artificial aplicadas al desarrollo de software.

Hecho con amor ❤️
