# Registro de Cambios (Changelog) — SIGED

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
