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
