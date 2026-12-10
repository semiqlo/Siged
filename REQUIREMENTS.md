# Requisitos del Sistema — SIGED ANAM

## Requisitos funcionales

- **RF-01 Inventario inicial directo**: Apertura en "Inventario de equipos" con buscador (código, nombre, marca, modelo, serie), filtros por categoría/área/estado/pendientes, alta rápida con sugerencia §6.1.5 (`E000001`/`E000037`/`E000039`/`E000040`) y códigos internos irrepetibles.
- **RF-02 Matriz de Aplicabilidad EPA000018 y 35 Anexos**: Catálogo completo EPA000018 Rev. 26, reglas selectivas por categoría de equipo, programas generales separados en `04_PROGRAMAS` (`E000004`, `E000032`, `E000018`, `E000044`, `C000123`) y prohibición de inventar frecuencias o requisitos no validados.
- **RF-03 Carga documental y trazabilidad de antecedentes**: Modal global `Subir documento`, clasificación por tipo de antecedente, período, relación directa con actividades o documentos existentes, detección de antecedentes faltantes y registro manual de firma (`Pendiente de firma`, `Firmado`, `Documento firmado incorporado`).
- **RF-04 Programación y vencimientos**: Modalidades (`Fecha de vencimiento`, `Actividad periódica`, `Registro por período`, `Actividad asociada a evento`), recordatorio anual marzo para programas generales, cálculo condicional solo con frecuencia validada y alertas locales en pantalla.
- **RF-05 Plantillas maestras Word, Excel y PDF**: Resguardo inalterable con SHA-256 en `02_PLANTILLAS/`, generación hacia `01_EQUIPOS/` y `03_DOCUMENTOS_GENERADOS/` sin insertar firmas PNG automáticas.
- **RF-06 Repositorio ANAM, auditoría inmutable y datos `[DEMO]`**: Configuración de ruta compartida, instantáneas en `07_RESPALDOS/`, bitácora protegida por triggers SQLite y carga/limpieza aislada de ejemplos `[DEMO]`.

## Requisitos no funcionales

- **RNF-01 Acceso Windows sin login propio**: Control de permisos delegado al sistema operativo y carpeta compartida; cero contraseñas propias ni RBAC interno.
- **RNF-02 Offline, portátil y sin costos externos**: Portátil Windows x64, 100 % en español, sin nube, sin IA y sin envíos diarios automáticos habilitados por defecto.
