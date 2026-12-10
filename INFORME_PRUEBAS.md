# Informe de Verificación y Pruebas — SIGED ANAM

**Fecha:** 2026-12-10  
**Entorno de ejecución de pruebas:** Linux x64 (`Node.js v22.23.5`, `npm 10.9.9`)

## 1. Pruebas ejecutadas y aprobadas en este entorno

| Prueba / Verificación | Comando ejecutado | Resultado | Detalle verificado |
| --- | --- | --- | --- |
| Verificación de tipos TypeScript | `npm run lint` (`tsc --noEmit`) | **Aprobada** | Sin errores de tipos en `src/`, `server/`, `server.ts` ni `tests/`. |
| Compilación frontend producción | `npm run build` (`vite build`) | **Aprobada** | Bundle generado en `dist/` sin referencias a IA ni login. |
| Compilación backend productivo | `npm run build:server` (`esbuild`) | **Aprobada** | Generados `dist-server/server.mjs` (214.8 KB) y `dist-server/supervisionWorker.mjs` (89.5 KB) sin `tsx`. |
| Suite de integridad funcional SIGED | `npx tsx tests/siged.test.ts` | **Aprobada** | BD limpia sin tabla `users`, 35 anexos EPA000018, matriz selectiva, aislamiento `[DEMO]`, documentos y relaciones, programas `04_PROGRAMAS`, plantillas Word/Excel SHA-256, respaldo en caliente vía `db.backup()`, verificación de lectura del `.sqlite` respaldado e inmutabilidad `audit_log`. |
| Empaquetado portable | `npm run package:win` | **Aprobada (estructura Linux)** | Estructura generada en `release-win64/SIGED-Portable/` con `app/`, `siged-data/`, `logs/`, `Iniciar-SIGED.bat`, `Detener-SIGED.bat`, `Crear-Acceso-Directo.ps1/.bat`, `Abrir-SIGED.html` y manuales `LEEME.txt`, `MANUAL_USO.txt`, `MANUAL_ACTUALIZACION.txt`. |
| Prueba integrada del bundle compilado | Arranque de `release-win64/SIGED-Portable/app/server.mjs` en puerto `3199` | **Aprobada** | `/api/health` (`200 OK`), generación dinámica de `Abrir-SIGED.html`, frontend servido en `/`, alta de equipo, respaldo SQLite + SHA-256, apagado limpio vía `POST /api/system/shutdown` y persistencia verificada tras reinicio. |

## 2. Pruebas pendientes de validación en Windows físico / red ANAM

Debido a que el entorno de desarrollo actual corre sobre Linux x64 y no dispone de un equipo Windows con Google Chrome ni red LAN física de ANAM:

1. **Binarios nativos Windows x64 (`runtime/node.exe` y `better_sqlite3.node`)**: deben generarse ejecutando `npm run package:win` sobre Windows x64 (o mediante el workflow de GitHub Actions `windows-latest` configurado en `.github/workflows/build-windows-portable.yml`).
2. **Ejecución real de lanzadores Windows**: validar doble clic en `Iniciar-SIGED.bat`, apertura automática de Google Chrome, `Crear-Acceso-Directo.bat` y cierre controlado mediante `Detener-SIGED.bat` en un equipo Windows 10/11 limpio sin Node.js instalado.
3. **Conectividad multi-PC en red ANAM**: verificar desde otro computador de la red interna la apertura de `Abrir-SIGED.html` (`http://<HOSTNAME>:3000`) y confirmar regla de Firewall de Windows para puerto `3000/TCP` con el área de TI.
