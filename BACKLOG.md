# Plan de Implementación y Backlog — SIGED ANAM

## Completado (Versión 2.0.0 — ANAM Carpeta Compartida)
- [x] Eliminación de login, contraseñas y RBAC propio; trazabilidad automática por operador Windows.
- [x] Estructura de carpetas ANAM `01_EQUIPOS` a `07_RESPALDOS` con migración no destructiva desde `siged-data/db/`.
- [x] Catálogo completo de 35 anexos EPA000018 Rev. 26 y Matriz de Aplicabilidad selectiva por categoría de equipo.
- [x] Módulo de programas generales anuales del laboratorio en `04_PROGRAMAS` (`E000004`, `E000032`, `E000018`, `E000044`, `C000123`).
- [x] Relaciones documentales (`document_relations`), detección de antecedentes faltantes y estados manuales de firma.
- [x] Soporte de plantillas maestras Word (`.docx`), Excel (`.xlsx`) y PDF de referencia protegidas por SHA-256.
- [x] Respaldos íntegros en `07_RESPALDOS/` e historial inmutable en `audit_log`.

## Opcional futuro (bajo autorización)
- [ ] Conector directo opcional con eventos/recordatorios de Outlook local o calendario corporativo.
- [ ] Carga masiva asistida de inventario histórico desde planilla Excel oficial ANAM validada.
