# SIGED ANAM — Gestor Documental de Equipos de Laboratorio (v2.1.0)

Aplicación local de escritorio/servidor portátil para **ANAM**, diseñada con la sencillez operativa de una planilla de trabajo y la trazabilidad de un gestor documental estructurado sobre **EPA000018 Rev. 26**.

## Principios operativos

- **Sin sistema propio de usuarios, contraseñas ni inicio de sesión**: Los permisos de acceso se gestionan directamente en Windows (permisos NTFS y control de red interna). SIGED distingue en auditoría entre el proceso local del computador anfitrión y clientes de red LAN (`Red LAN (<IP>) [sin login]`), sin confiar en cabeceras manipulables del navegador.
- **Pantalla inicial directa en Inventario de equipos**: Buscador por código, nombre, marca, modelo o número de serie; filtros por categoría, área, estado operativo y pendientes; acceso inmediato a la ficha individual de cada equipo.
- **Matriz de Aplicabilidad EPA000018 Rev. 26 y 35 Anexos**: Diferencia explícitamente entre equipos de servicios generales (`E000001`), material volumétrico (`E000039`), instrumentos de medición (`E000001`), patrones físicos (`E000040`), área de análisis sensorial (`E000037`) y programas generales del laboratorio (`04_PROGRAMAS`). No inventa requisitos ni frecuencias sin validación documental.
- **Trazabilidad de antecedentes y firmas manuales**: Vinculación de documentos a actividades y otros documentos, detección de antecedentes faltantes y control manual explícito de firma (`Pendiente de firma`, `Firmado`, `Documento firmado incorporado`), sin insertar firmas PNG automáticamente.
- **Protección de plantillas maestras (`.docx`, `.xlsx`, `.pdf`)**: Copias maestras inalterables verificadas con SHA-256 en `02_PLANTILLAS/`; generación controlada sin pérdida de formato hacia `01_EQUIPOS/` y `03_DOCUMENTOS_GENERADOS/`.
- **Sin nube, sin IA y sin correos automáticos obligatorios**: Operación 100 % local; alertas visibles en pantalla y respaldos locales íntegros en `07_RESPALDOS/`.

## Arquitectura de almacenamiento (`SIGED_DATA_DIR` y `SIGED_DB_DIR`)

- **Regla crítica de integridad**: `siged.sqlite` (en modo WAL) **siempre debe alojarse en disco local del computador anfitrión** y nunca abrirse directamente desde una ruta compartida de red SMB/UNC (`\\servidor\...`). SIGED bloquea explícitamente configurar la base SQLite sobre rutas UNC.
- **Documentos (`SIGED_DATA_DIR`)**:
  - `01_EQUIPOS/<CODIGO>/`: Expedientes digitales históricos por equipo (sin sobrescritura).
  - `02_PLANTILLAS/{EXCEL,WORD,PDF}/`: Plantillas maestras institucionales protegidas con SHA-256.
  - `03_DOCUMENTOS_GENERADOS/<CODIGO>/`: Formularios generados desde plantilla.
  - `04_PROGRAMAS/<AÑO>/`: Programas generales anuales del laboratorio (`E000004`, `E000032`, `E000018`, `E000044`, `C000123`).
  - `06_HISTORIAL/`: Exportaciones de historial.
  - `07_RESPALDOS/`: Instantáneas completas (JSON + respaldo SQLite consistente mediante Online Backup API + copia de carpetas documentales).
- **Base de datos (`SIGED_DB_DIR`, por defecto `<SIGED_DATA_DIR>/05_BASE_DATOS`)**:
  - `siged.sqlite`: Base operativa administrada por el servidor único del anfitrión. Si los documentos se configuran en carpeta compartida UNC, SIGED ubica automáticamente `siged.sqlite` en disco local del anfitrión (o en `SIGED_DB_DIR`).

## Operación portable en Windows y uso en red local ANAM

1. Descargue o descomprima el paquete **`SIGED-Portable`** (generado en Windows x64 con `runtime/node.exe`, `app/server.mjs`, `app/supervisionWorker.mjs`, `app/dist/` y `better_sqlite3.node` para Windows x64) en un disco local del computador anfitrión (ejemplo: `D:\ANAM\SIGED-Portable`).
2. Ejecute **`Iniciar-SIGED.bat`** en ese único computador anfitrión. El lanzador evita duplicar instancias (`siged.server.lock` + `/api/health`), genera el token local de cierre (`logs/siged.shutdown.token`), actualiza `Abrir-SIGED.html` y abre Google Chrome automáticamente sin login.
3. Desde otros computadores de ANAM en la misma red local, abra **`Abrir-SIGED.html`** en Google Chrome y seleccione el enlace por IP o nombre del equipo anfitrión (`http://<NOMBRE_O_IP_ANFITRION>:3000`). Nunca utilice `localhost` desde un PC cliente.
4. Para detener SIGED de forma segura (requiere loopback + token local de sesión, ejecuta `wal_checkpoint(TRUNCATE)` y cierra SQLite sin afectar otros procesos Node), ejecute **`Detener-SIGED.bat`**.
5. Para crear un acceso directo en el Escritorio sin privilegios de administrador, ejecute **`Crear-Acceso-Directo.bat`**.

## Requisitos de red para TI (ANAM)

- Permitir tráfico TCP entrante en el puerto **`3000/TCP`** en el Firewall de Windows del computador anfitrión dentro de la red interna de laboratorio.
- Restringir acceso al equipo anfitrión y a la carpeta de datos mediante permisos Windows/NTFS.

## Comandos de desarrollo y compilación

```bash
npm ci               # Instalación reproducible desde package-lock.json
npm run dev          # Inicia servidor y cliente en http://localhost:3000
npm run lint         # Verificación estricta TypeScript
npm run build        # Compilación de interfaz frontend (dist/)
npm run build:server # Compilación del servidor Node productivo (dist-server/)
npm test             # Suite de integridad funcional SIGED
npm run package:win  # Genera y valida paquete portátil Windows x64 en release-win64/SIGED-Portable
```
