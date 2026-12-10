# Registro de Cambios (Changelog) — SIGED

## [2.1.0] — 2026-12-10
### Reingeniería, limpieza profunda y distribución portable Windows
- **Limpieza de código y dependencias**: Eliminadas dependencias sin uso (`@google/genai`, `motion`, `autoprefixer`), ruta muerta `GET /api/dashboard`, helpers de contraseñas (`hashPassword`, `verifyPassword`), creación de tabla `users`, consultas a `users` en `supervision.ts` y variables obsoletas en `.env.example`.
- **Respaldo SQLite seguro y cierre limpio**: Reemplazada la copia directa en caliente por `db.backup()` (SQLite Online Backup API) más respaldo de carpetas documentales en `07_RESPALDOS/`, y agregado `closeDb()` con `wal_checkpoint(TRUNCATE)` ante señales o `/api/system/shutdown`.
- **Paquete portable autocontenido**: Servidor precompilado con `esbuild` (`dist-server/server.mjs`), lanzadores `Iniciar-SIGED.bat` (instancia única + espera `/api/health` + apertura automática de Chrome) y `Detener-SIGED.bat` (apagado por API/PID específico), `Abrir-SIGED.html` para red ANAM, `Crear-Acceso-Directo.ps1`/`.bat` y manuales (`LEEME.txt`, `MANUAL_USO.txt`, `MANUAL_ACTUALIZACION.txt`).

## [2.0.0] — 2026-12-10
### Evolución ANAM — Gestor Documental Local sobre Carpeta Compartida
- **Cero login propio**: Eliminado el sistema interno de usuarios, contraseñas y RBAC; permisos delegados a Windows/carpeta compartida con registro del operador Windows en auditoría.
- **Estructura ANAM (`01_EQUIPOS` a `07_RESPALDOS`)**: Organización estandarizada del repositorio, soporte de ruta compartida configurable y respaldos completos en `07_RESPALDOS`.
- **EPA000018 Rev. 26**: Incorporación de los 35 anexos, categorías de equipo (§6.1.5), Matriz de Aplicabilidad selectiva y módulo de programas generales en `04_PROGRAMAS`.
- **Antecedentes y firmas manuales**: Clasificación por tipo de antecedente y período, vinculación entre documentos/actividades, detección de antecedentes faltantes y estado manual de firma.
- **Plantillas Word, Excel y PDF**: Protección SHA-256 en `02_PLANTILLAS/{WORD,EXCEL,PDF}/` y generación controlada hacia `01_EQUIPOS/` y `03_DOCUMENTOS_GENERADOS/`.
- **Alertas locales sin correos automáticos obligatorios**: Notificaciones por correo desactivadas por defecto (`supervision_habilitada = false`).

## [1.1.0] — 2026-12-10
- Revisión UX/UI Opción B, pantalla inicial en inventario y carga documental simplificada.

