# Registro de Decisiones Técnicas (ADR) — SIGED ANAM

## ADR-001: Eliminación de usuarios/contraseñas propios en favor de permisos Windows
- **Decisión**: Remover `server/auth.ts`, sesiones Bearer y roles RBAC internos; identificar al operador mediante `resolveWindowsOperator()`.
- **Motivo**: En el entorno local de laboratorio ANAM los accesos se controlan mediante permisos NTFS sobre la carpeta compartida Windows, evitando fricción operativa y mantenimiento de claves.

## ADR-002: Repositorio estructurado ANAM (`01_EQUIPOS` a `07_RESPALDOS`) sobre servidor central HTTP
- **Decisión**: Estandarizar el repositorio en 7 carpetas numeradas y servir la base `05_BASE_DATOS/siged.sqlite` desde un proceso Node/Express en el equipo anfitrión.
- **Motivo**: Evitar la corrupción de archivos SQLite WAL ante múltiples escritores simultáneos en carpetas SMB/UNC.

## ADR-003: Matriz selectiva EPA000018 Rev. 26 sin reglas ni frecuencias inventadas
- **Decisión**: Sembrar los 35 anexos oficiales y reglas explícitas en `applicability_rules`, generando requisitos automáticos solo desde reglas validadas y activas, manteniendo las demás como `Pendiente de validación`.
- **Motivo**: Preservar rigor normativo estricto y evitar exigir documentos inexistentes o incorrectos a categorías distintas de equipos.

## ADR-004: Firmas manuales y protección de plantillas Word/Excel/PDF
- **Decisión**: Nunca insertar imágenes PNG de firma automáticamente; controlar el estado de firma manualmente y verificar SHA-256 antes de generar `.docx`/`.xlsx`.
- **Motivo**: Respetar íntegramente los formatos oficiales institucionales de ANAM.

## ADR-005: Respaldo consistente vía SQLite Online Backup API (`db.backup()`)
- **Decisión**: Reemplazar la copia directa de archivo (`fs.copyFileSync`) por `await db.backup()` junto con copia de `01_EQUIPOS`..`04_PROGRAMAS` y manifiesto SHA-256.
- **Motivo**: En modo WAL, copiar `siged.sqlite` mientras el servidor está abierto omite transacciones recientes contenidas en `siged.sqlite-wal`.

## ADR-006: Empaquetado portable con servidor precompilado (`esbuild`) y control de PID
- **Decisión**: Compilar `server.ts` hacia `app/server.mjs` sin `tsx` ni dependencias de desarrollo, validar arranque vía `/api/health` y detener el servicio por endpoint local (`/api/system/shutdown`) y PID registrado (`logs/siged.pid`).
- **Motivo**: Garantizar arranque portable real sin requerir `npm`/`npx`, impedir cierres globales con `taskkill /IM node.exe` y asegurar checkpoint WAL antes de cerrar.

