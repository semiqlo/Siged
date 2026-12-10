# SIGED ANAM — Gestor Documental de Equipos de Laboratorio

Aplicación local de escritorio/servidor portátil para **ANAM**, diseñada con la sencillez operativa de una planilla de trabajo y la trazabilidad de un gestor documental estructurado sobre **EPA000018 Rev. 26**.

## Principios operativos

- **Sin sistema propio de usuarios, contraseñas ni inicio de sesión**: Los permisos se gestionan directamente en Windows y la carpeta compartida. SIGED identifica automáticamente al operador de Windows para registrar trazabilidad en el historial.
- **Pantalla inicial directa en Inventario de equipos**: Buscador por código, nombre, marca, modelo o número de serie; filtros por categoría, área, estado operativo y pendientes; acceso inmediato a la ficha individual de cada equipo.
- **Matriz de Aplicabilidad EPA000018 Rev. 26 y 35 Anexos**: Diferencia explícitamente entre equipos de servicios generales (`E000001`), material volumétrico (`E000039`), instrumentos de medición (`E000001`), patrones físicos (`E000040`), área de análisis sensorial (`E000037`) y programas generales del laboratorio (`04_PROGRAMAS`). No inventa requisitos ni frecuencias sin validación documental.
- **Trazabilidad de antecedentes y firmas manuales**: Vinculación de documentos a actividades y otros documentos, detección de antecedentes faltantes y control manual explícito de firma (`Pendiente de firma`, `Firmado`, `Documento firmado incorporado`), sin insertar firmas PNG automáticamente.
- **Protección de plantillas maestras (`.docx`, `.xlsx`, `.pdf`)**: Copias maestras inalterables verificadas con SHA-256 en `02_PLANTILLAS/`; generación controlada sin pérdida de formato hacia `01_EQUIPOS/` y `03_DOCUMENTOS_GENERADOS/`.
- **Sin nube, sin IA y sin correos automáticos obligatorios**: Operación 100 % local; alertas visibles en pantalla y respaldos locales íntegros en `07_RESPALDOS/`.

## Estructura de carpetas del repositorio (`SIGED_DATA_DIR`)

- `01_EQUIPOS/<CODIGO>/`: Expedientes digitales históricos por equipo (sin sobrescritura).
- `02_PLANTILLAS/{EXCEL,WORD,PDF}/`: Plantillas maestras institucionales protegidas con SHA-256.
- `03_DOCUMENTOS_GENERADOS/<CODIGO>/`: Formularios generados desde plantilla.
- `04_PROGRAMAS/<AÑO>/`: Programas generales anuales del laboratorio (`E000004`, `E000032`, `E000018`, `E000044`, `C000123`).
- `05_BASE_DATOS/siged.sqlite`: Base de datos SQLite en modo WAL administrada por el servidor central local.
- `06_HISTORIAL/`: Exportaciones de historial.
- `07_RESPALDOS/`: Instantáneas completas JSON + copia de `siged.sqlite`.

## Uso en carpeta compartida Windows (multi-PC)

Para evitar corrupción de SQLite por acceso simultáneo vía SMB, ejecute `Iniciar-SIGED-Portatil.bat` en el equipo anfitrión que aloja la carpeta compartida y abra la aplicación desde los demás computadores mediante navegador web en `http://<IP_DEL_ANFITRION>:3000`.

## Comandos de desarrollo y compilación

```bash
npm install
npm run dev          # Inicia servidor y cliente en http://localhost:3000
npm run lint         # Verificación estricta TypeScript
npm run build        # Compilación de producción
npm run package:win  # Genera paquete portátil Windows x64 en release-win64/SIGED-Portable
npx tsx tests/siged.test.ts
```
