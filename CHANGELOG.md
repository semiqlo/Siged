# Registro de Cambios (Changelog) — SIGED

## [Sin publicar] — Auditoría de estabilidad y validación documental
- **Verificación portable SQLite**: La prueba aislada usa una inserción parametrizada. GitHub Actions en Windows Server 2022 aprobó `npm ci`, lint, compilaciones, `npm test`, empaquetado, runtime x64 aislado, E2E y validación del ZIP (run 48629767741).
- **Instalación reproducible**: Sincronizado `package-lock.json` con `package.json`; `npm ci` fallaba por dependencias opcionales multiplataforma ausentes del lock.
- **CI Windows x64**: Se propone fijar el runner a Windows Server 2022 y Visual Studio 2022. El último flujo publicado falló durante `npm ci`: node-gyp detectó la instalación VS 18 como versión `undefined` y no pudo compilar `better-sqlite3`. El nuevo workflow aún requiere ejecución en GitHub Actions.
- **Matriz de aplicabilidad**: Las reglas precargadas ahora se conservan como pendientes e inactivas hasta cotejarse con las copias controladas de EPA000018 Rev. 26 y anexos. Las instalaciones existentes no tienen sus estados almacenados sobrescritos; las reglas y checklists históricos sin referencia de fuente se proyectan como pendientes y no generan requisitos nuevos.
- **Plantillas generadas**: FOR-LAB-01 y E000001 generadas por SIGED quedan pendientes de validación. La generación requiere registrar la referencia del formato institucional cotejado; la migración marca como pendiente únicamente las plantillas identificadas por sus nombres de archivo base generados.
- **Pruebas**: Añadidas comprobaciones de que reglas pendientes no generan checklist y que una plantilla local generada no aparece como validada.

## [2.1.0] — 2026-12-10
### Auditoría de segunda etapa, CI reproducible y endurecimiento portable
- **GitHub Actions y dependencias reproducibles**: Agregado `package-lock.json` compatible con `package.json`, actualizado `esbuild` (`0.28.2`) para resolver conflicto opcional con `vite`, corregido versionado del workflow (sin sobrescribir `2.1.0` con `main`), agregado script `"test": "tsx tests/siged.test.ts"` y añadida verificación aislada E2E real del paquete Windows x64 (`runtime/node.exe`, `better_sqlite3.node`, `/api/health`, alta de equipo, respaldo SQLite, rechazo de apagado sin token y persistencia tras reinicio).
- **Validación explícita del módulo nativo SQLite Windows x64**: `scripts/package-windows-portable.mjs` valida arquitectura PE32+ (`0x8664`) en `prebuilds/win32-x64.node`, `build/Release/better_sqlite3.node` y `runtime/node.exe`, verificando apertura WAL y `db.backup()` en runtime aislado en Windows.
- **Separación de base SQLite local y documentos**: Incorporado `SIGED_DB_DIR` independiente de `SIGED_DATA_DIR`, bloqueo explícito contra `siged.sqlite` sobre SMB/UNC (`\\servidor\...`) y actualización en `RepositoryView.tsx`.
- **Seguridad sin login y experiencia LAN (`Abrir-SIGED.html`)**: Eliminada confianza en cabecera manipulable `x-siged-operador`; atribución de origen diferenciada (`Anfitrión (Windows\...)` vs `Red LAN (<IP>) [sin login]`); `POST /api/system/shutdown` restringido a loopback + token por arranque (`x-siged-shutdown-token` en `Detener-SIGED.bat`); bloqueo de doble servidor (`siged.server.lock`); lanzador `Abrir-SIGED.html` priorizando IP/nombre de red y advirtiendo no usar `localhost` desde clientes.
- **Versionado unificado**: Versión `2.1.0` unificada en `package.json`, `package-lock.json`, `server/database.ts`, `VERSION_PORTATIL.json`, `CHANGELOG.md`, manuales y nombre del archivo ZIP en CI.

## [2.0.0] — 2026-12-10
### Evolución ANAM — Gestor Documental Local sobre Carpeta Compartida
- **Cero login propio**: Eliminado el sistema interno de usuarios, contraseñas y RBAC; permisos delegados a Windows/carpeta compartida.
- **Estructura ANAM (`01_EQUIPOS` a `07_RESPALDOS`)**: Organización estandarizada del repositorio, soporte de ruta compartida configurable y respaldos completos en `07_RESPALDOS`.
- **EPA000018 Rev. 26**: Incorporación de los 35 anexos, categorías de equipo (§6.1.5), Matriz de Aplicabilidad selectiva y módulo de programas generales en `04_PROGRAMAS`.
- **Antecedentes y firmas manuales**: Clasificación por tipo de antecedente y período, vinculación entre documentos/actividades, detección de antecedentes faltantes y estado manual de firma.
- **Plantillas Word, Excel y PDF**: Protección SHA-256 en `02_PLANTILLAS/{WORD,EXCEL,PDF}/` y generación controlada hacia `01_EQUIPOS/` y `03_DOCUMENTOS_GENERADOS/`.
- **Alertas locales sin correos automáticos obligatorios**: Notificaciones por correo desactivadas por defecto (`supervision_habilitada = false`).

## [1.1.0] — 2026-12-10
- Revisión UX/UI Opción B, pantalla inicial en inventario y carga documental simplificada.
