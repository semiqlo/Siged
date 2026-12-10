# Informe de Verificación y Pruebas — SIGED ANAM v2.1.0

**Fecha:** 2026-12-10  
**Entorno de ejecución:** Linux x64 (`Node.js v22.23.5`, `npm 10.9.9`)

## 1. Pruebas ejecutadas y aprobadas en este entorno

| Prueba / Verificación | Comando ejecutado | Resultado | Detalle verificado |
| --- | --- | --- | --- |
| Sincronización de `package-lock.json` para CI | `npm ci --dry-run` | **Aprobada** | `package-lock.json` (`147` paquetes, versión `2.1.0`, `0` vulnerabilidades) consistente con `package.json`. |
| Verificación de tipos TypeScript | `npm run lint` (`tsc --noEmit`) | **Aprobada** | Sin errores de tipos en `src/`, `server/`, `server.ts` ni `tests/`. |
| Compilación frontend producción | `npm run build` (`vite build`) | **Aprobada** | Bundle generado en `dist/` (`index.html` + assets, sin módulos de IA ni login). |
| Compilación backend productivo | `npm run build:server` (`esbuild`) | **Aprobada** | Generados `dist-server/server.mjs` (`226.9 kb`) y `dist-server/supervisionWorker.mjs` (`91.8 kb`) sin `tsx`. |
| Suite de integridad funcional SIGED | `npm test` (`tsx tests/siged.test.ts`) | **Aprobada** | Versión unificada `2.1.0`, bloqueo de `siged.sqlite` sobre SMB/UNC, `isLoopbackAddress`, `resolveRequestActor`, BD limpia sin tabla `users`, 35 anexos EPA000018, matriz selectiva, aislamiento `[DEMO]`, relaciones documentales, `04_PROGRAMAS`, plantillas Word/Excel SHA-256, `db.backup()` e inmutabilidad `audit_log`. |
| Empaquetado y validación portable | `npm run package:win` | **Aprobada (estructura + binario prebuild PE32+ x64)** | Generado en `release-win64/SIGED-Portable/` (`v2.1.0`). Validados todos los archivos obligatorios, dependencias productivas en `app/node_modules/` y encabezado Windows PE32+ (`0x8664`) de `better-sqlite3/prebuilds/win32-x64.node`. |
| Prueba E2E aislada del bundle compilado | Arranque de `release-win64/SIGED-Portable/app/server.mjs` (`PORT=3199`) | **Aprobada** | `/api/health` (`200`, `version: 2.1.0`), separación efectiva `SIGED_DATA_DIR` / `SIGED_DB_DIR`, generación dinámica de `Abrir-SIGED.html` (con advertencia explícita contra `localhost` en red), creación de equipo `E2E-BAL-210`, respaldo consistente `db.backup()`, rechazo `403` en `POST /api/system/shutdown` sin token o con token inválido, apagado limpio `200` con `x-siged-shutdown-token` y persistencia verificada tras reinicio. |

## 2. Pruebas y acciones pendientes fuera de este entorno (requieren GitHub / Windows físico / TI)

Este entorno de trabajo corre sobre **Linux x64** y **no dispone de repositorio Git conectado (`git push`), cliente `gh`, runner Windows físico ni red LAN de ANAM**. Por ello permanecen explícitamente pendientes:

1. **Publicar cambios en GitHub y ejecutar el workflow `windows-latest`**:
   - Subir los archivos actualizados (incluido `package-lock.json` y `.github/workflows/build-windows-portable.yml`) a la rama `main` de `semiqlo/Siged`.
   - Confirmar que el job `verificar-y-compilar` en `windows-latest` complete `npm ci`, `npm test`, `npm run package:win` (embebiendo `runtime/node.exe` y copiando/validando `build/Release/better_sqlite3.node` con prueba aislada de SQLite con `PATH` vacío), el smoke test E2E en PowerShell y genere el artefacto descargable **`SIGED-Windows-x64-Portable` (`SIGED-v2.1.0-<run>-win-x64-portable.zip`)**.
2. **Validación en PC anfitrión Windows 10/11 limpio (sin Node.js instalado)**:
   - Descomprimir el `.zip` generado por GitHub Actions en disco local (ej. `D:\ANAM\SIGED-Portable`).
   - Probar doble clic en `Iniciar-SIGED.bat`, apertura automática de Google Chrome, `Crear-Acceso-Directo.bat` y cierre seguro mediante `Detener-SIGED.bat`.
3. **Validación en red interna ANAM con TI**:
   - Confirmar apertura del puerto `3000/TCP` de entrada en el Firewall de Windows del equipo anfitrión.
   - Probar desde un segundo PC de laboratorio la apertura de `Abrir-SIGED.html` en Chrome (`http://<IP_ANFITRION>:3000` o `http://<HOSTNAME>:3000`).

## 3. Guía resumida para usuario final y checklist TI

- **Usuario en equipo anfitrión**: Doble clic en `Iniciar-SIGED.bat` para trabajar; doble clic en `Detener-SIGED.bat` antes de apagar el equipo o actualizar de versión.
- **Usuario en otro PC de ANAM**: Abrir `Abrir-SIGED.html` en Google Chrome y hacer clic en el enlace con la IP o nombre del equipo anfitrión (nunca usar `localhost`).
- **Checklist TI**: Un único equipo anfitrión encendido; `siged.sqlite` siempre en disco local (`SIGED_DB_DIR`); permisos NTFS en carpeta de documentos (`SIGED_DATA_DIR`); regla de firewall entrante `3000/TCP` solo en red interna ANAM; respaldo periódico de `07_RESPALDOS/` y `siged.sqlite`.
