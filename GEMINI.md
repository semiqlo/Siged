# Guía de Ingeniería y Reglas del Repositorio — SIGED

## Reglas críticas de integridad del proyecto

1. **Protección de plantillas institucionales**:
   - Nunca sobrescribir, editar ni reformatear archivos ubicados en `SIGED_DATA_DIR/templates/master/`.
   - Antes de implementar o incorporar una plantilla Word (`.docx`), clasificar obligatoriamente sus campos en: automáticos, variables, manuales, intactos y elementos protegidos del formato institucional.
   - Si un campo no puede completarse sin alterar el diseño original, reportar la limitación de manera explícita sin modificar silenciosamente la plantilla.

2. **Separación de código fuente y datos operativos**:
   - Nunca subir bases de datos operativas (`siged-data/`), certificados reales, credenciales ni tokens al repositorio GitHub.
   - Toda migración de esquema en `server/database.ts` debe ser no destructiva (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN`).

3. **Rigor normativo y trazabilidad**:
   - No inventar requisitos de checklist ni calcular próximas fechas sin una frecuencia validada documentalmente.
   - No marcar automáticamente una actividad como completada por cumplimiento de fecha.
   - No permitir reutilización de códigos internos ni borrado directo de registros en `audit_log`.

4. **Restricciones de alcance**:
   - Toda la interfaz, mensajes de error y documentación deben mantenerse en español.
   - No introducir funciones de inteligencia artificial ni servicios externos de pago sin autorización expresa.

5. **Comandos de verificación estándar**:
   - Verificación de tipos: `npm run lint`
   - Compilación de producción: `npm run build`
   - Empaquetado portátil Windows x64: `npm run package:win`
