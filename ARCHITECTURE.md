# Arquitectura Técnica — SIGED ANAM

## 1. Arquitectura modular local

SIGED ANAM funciona como un servicio central local (Express + SQLite WAL + React SPA) orientado a carpetas compartidas Windows sin dependencias en la nube, sin IA y sin cuentas ni contraseñas propias:

1. **Interfaz de Usuario (`src/`)**: React 19 + TypeScript + Tailwind CSS con estética Opción B, barra superior minimalista de 5 secciones (`Inventario`, `Matriz EPA000018`, `Programación`, `Plantillas`, `Repositorio e Historial`) y modal global `QuickUploadModal`.
2. **Servidor API (`server.ts` -> `dist-server/server.mjs`)**: Endpoints REST validados con `zod`, resolución automática del operador Windows (`resolveWindowsOperator`), verificación de salud (`/api/health`), apagado controlado local (`/api/system/shutdown`) con checkpoint WAL y cero puertas de login ni dependencias de IA.
3. **Persistencia Transaccional (`server/database.ts`)**: SQLite en modo WAL (`05_BASE_DATOS/siged.sqlite`) con `busy_timeout`, migraciones no destructivas, catálogo completo de 35 anexos EPA000018 Rev. 26, tabla `applicability_rules`, tabla `document_relations`, tabla `laboratory_programs`, aislamiento `[DEMO]` (`es_demo`), cierre ordenado `closeDb()` y triggers de inmutabilidad en `audit_log`.
4. **Almacenamiento y Respaldo Consistente (`server/storage.ts`)**: Repositorio configurable (`SIGED_DATA_DIR` o `siged-repo-config.json`) organizado en `01_EQUIPOS` a `07_RESPALDOS`, con confinamiento estricto de rutas (`resolveConfinedPath`), huella SHA-256, política de no sobrescritura y respaldo en caliente mediante **SQLite Online Backup API (`db.backup()`)** más empaquetado de carpetas documentales.
5. **Motor de Plantillas (`server/docxEngine.ts`)**: Verificación SHA-256 de copias maestras Word (`.docx`) y Excel (`.xlsx`), reemplazo controlado de marcadores `{campo}` preservando diseño y fórmulas, y soporte de PDF maestro de solo lectura.

## 2. Distribución portable y concurrencia en Windows

- **Empaquetado productivo**: `npm run package:win` compila el frontend (`dist/`) y el backend (`dist-server/server.mjs`, sin `tsx` ni `devDependencies`), copia solo dependencias productivas, e incluye `Iniciar-SIGED.bat` (instancia única por `/api/health` y archivo PID en `logs/`), `Detener-SIGED.bat` (apagado por API y PID específico, nunca `taskkill /IM node.exe`), `Abrir-SIGED.html` y `Crear-Acceso-Directo.ps1`. En compilación sobre Windows x64 (local o GitHub Actions `windows-latest`), embebe `runtime/node.exe` y el módulo nativo `better_sqlite3.node` de Windows.
- **Concurrencia multi-PC sin corrupción SMB**: SQLite en modo WAL no debe abrirse con múltiples escritores concurrentes sobre SMB/UNC. SIGED corre en un único equipo anfitrión y los demás puestos acceden vía Chrome mediante `Abrir-SIGED.html` (`http://<HOSTNAME>:3000`).

