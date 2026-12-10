# Registro de Decisiones Técnicas (ADR) — SIGED ANAM

## ADR-001: Eliminación de usuarios/contraseñas propios y atribución de origen sin cabeceras manipulables
- **Decisión**: Remover `server/auth.ts`, sesiones Bearer y roles RBAC internos; no confiar en cabeceras del cliente como `x-siged-operador` y utilizar `resolveRequestActor(req.socket.remoteAddress)` con `trust proxy = false`.
- **Motivo**: En el entorno local de laboratorio ANAM los permisos se administran por Windows/NTFS y red interna; además, evitar cabeceras falsificables impide suplantaciones y diferencia explícitamente la sesión Windows del anfitrión respecto a clientes LAN no autenticados.

## ADR-002: Separación opcional de documentos y base SQLite WAL siempre en disco local del anfitrión
- **Decisión**: Separar `SIGED_DATA_DIR` (carpetas documentales `01..04`, `06..07`) de `SIGED_DB_DIR` (`05_BASE_DATOS/siged.sqlite`), rechazando en tiempo de configuración y arranque cualquier ruta SMB/UNC (`\\...` o `//...`) para la base SQLite.
- **Motivo**: Evitar corrupción irreversible de archivos SQLite WAL sobre SMB/UNC mientras se permite almacenar documentos en una ubicación persistente o compartida si el laboratorio lo requiere.

## ADR-003: Matriz selectiva EPA000018 Rev. 26 con validación trazable de fuentes
- **Decisión**: Mantener el catálogo de documentos y reglas en `applicability_rules`; generar requisitos automáticos solo desde reglas activas y con referencia a la fuente controlada. Mientras esa referencia no exista, SIGED trata las reglas como `Pendiente de validación` e inactivas en la interfaz y en la generación de checklists, sin reescribir los estados almacenados de instalaciones existentes.
- **Motivo**: El código y la documentación del repositorio no son evidencia suficiente para confirmar obligaciones, categorías o frecuencias. Se evita convertir supuestos en requisitos operativos.

## ADR-004: Firmas manuales y protección de plantillas Word/Excel/PDF
- **Decisión**: Nunca insertar imágenes PNG de firma automáticamente; controlar el estado de firma manualmente y verificar SHA-256 antes de generar `.docx`/`.xlsx`.
- **Motivo**: Respetar íntegramente los formatos oficiales institucionales de ANAM.

## ADR-005: Respaldo consistente vía SQLite Online Backup API (`db.backup()`)
- **Decisión**: Reemplazar la copia directa de archivo (`fs.copyFileSync`) por `await db.backup()` junto con copia de `01_EQUIPOS`..`04_PROGRAMAS` y manifiesto SHA-256.
- **Motivo**: En modo WAL, copiar `siged.sqlite` mientras el servidor está abierto omite transacciones recientes contenidas en `siged.sqlite-wal`.

## ADR-006: Empaquetado portable validado y apagado local protegido por token
- **Decisión**: Compilar `server.ts` y `supervisionWorker.ts` hacia `app/*.mjs` sin `tsx`, generar `package-lock.json` reproducible para `npm ci`, validar encabezados PE32+ (`0x8664`) y ejecución aislada de `runtime/node.exe` + `better_sqlite3.node`, bloquear doble instancia con `siged.server.lock` y exigir loopback + token por arranque (`x-siged-shutdown-token`) en `POST /api/system/shutdown`.
- **Motivo**: Garantizar portabilidad real sin Node/npm del sistema, impedir apagados remotos o por CSRF desde otro PC de la red y asegurar checkpoint WAL antes de cerrar.
