# Arquitectura Técnica — SIGED ANAM

## 1. Arquitectura modular local

SIGED ANAM funciona como un servicio central local (Express + SQLite WAL + React SPA) orientado a carpetas compartidas Windows sin dependencias en la nube, sin IA y sin cuentas ni contraseñas propias:

1. **Interfaz de Usuario (`src/`)**: React 19 + TypeScript + Tailwind CSS con estética Opción B, barra superior minimalista de 5 secciones (`Inventario`, `Matriz EPA000018`, `Programación`, `Plantillas`, `Repositorio e Historial`) y modal global `QuickUploadModal`.
2. **Servidor API (`server.ts`)**: Endpoints REST validados con `zod`, resolución automática del operador Windows (`resolveWindowsOperator`), sin puertas de login ni roles administrativos.
3. **Persistencia Transaccional (`server/database.ts`)**: SQLite en modo WAL (`05_BASE_DATOS/siged.sqlite`) con migraciones no destructivas, catálogo completo de 35 anexos EPA000018 Rev. 26, tabla `applicability_rules`, tabla `document_relations`, tabla `laboratory_programs`, aislamiento `[DEMO]` (`es_demo`) y triggers de inmutabilidad en `audit_log`.
4. **Almacenamiento Estructurado (`server/storage.ts`)**: Repositorio configurable (`SIGED_DATA_DIR` o `siged-repo-config.json`) organizado en `01_EQUIPOS` a `07_RESPALDOS`, con confinamiento estricto de rutas (`resolveConfinedPath`), huella SHA-256 y política de no sobrescritura histórica.
5. **Motor de Plantillas (`server/docxEngine.ts`)**: Verificación SHA-256 de copias maestras Word (`.docx`) y Excel (`.xlsx`), reemplazo controlado de marcadores `{campo}` preservando diseño y fórmulas, y soporte de PDF maestro de solo lectura.

## 2. Concurrencia multi-PC en Windows

SQLite en modo WAL no debe abrirse directamente con múltiples escritores concurrentes sobre un recurso compartido SMB/UNC. Por ello, SIGED adopta el patrón **Servidor Central Local HTTP**: el ejecutable portátil corre en el PC anfitrión de la carpeta compartida (acceso directo a disco local para SQLite WAL) y los demás puestos acceden vía navegador a `http://<IP_ANFITRION>:3000`.
