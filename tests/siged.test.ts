import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import PizZip from 'pizzip';

// Run tests in an isolated temporary SIGED_DATA_DIR
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'siged-anam-test-'));
process.env.SIGED_DATA_DIR = tmpDir;

async function runTests() {
  const {
    clearDemoData,
    closeDb,
    computeEquipmentDocumentarySummary,
    generateEquipmentChecklistFromMatrix,
    getDb,
    getSettings,
    hydrateActivities,
    hydrateApplicabilityRules,
    hydrateChecklist,
    hydrateDocuments,
    hydratePrograms,
    hydrateWordTemplates,
    loadDemoData,
    SIGED_VERSION,
    suggestIdentificationForm,
  } = await import('../server/database.js');
  const { default: Database } = await import('better-sqlite3');
  const { generateDocumentFromMasterTemplate } = await import('../server/docxEngine.js');
  const {
    isLoopbackAddress,
    isUncPath,
    resolveConfinedPath,
    resolveRequestActor,
    saveConfiguredRepositoryRoot,
    saveProgramFile,
    STORAGE_PATHS,
    writeRepositoryBackupFiles,
  } = await import('../server/storage.js');
  const { evaluateSupervisionFindings } = await import('../server/supervision.js');

  const db = getDb();

  // 1. Clean start & ANAM folder structure + default settings + version unification
  assert.equal(SIGED_VERSION, '2.1.0', 'La versión del núcleo debe corresponder a 2.1.0.');
  const initialCount = (db.prepare('SELECT COUNT(*) as c FROM equipment').get() as { c: number }).c;
  assert.equal(initialCount, 0, 'Una instalación limpia no debe inventar equipos ficticios.');

  for (const dir of [
    STORAGE_PATHS.equiposDir,
    STORAGE_PATHS.plantillasExcelDir,
    STORAGE_PATHS.plantillasWordDir,
    STORAGE_PATHS.plantillasPdfDir,
    STORAGE_PATHS.generadosDir,
    STORAGE_PATHS.programasDir,
    STORAGE_PATHS.dbDir,
    STORAGE_PATHS.historialDir,
    STORAGE_PATHS.respaldosDir,
  ]) {
    assert.ok(fs.existsSync(dir), `Debe existir la carpeta estándar ANAM: ${dir}`);
  }
  assert.ok(fs.existsSync(STORAGE_PATHS.dbFile), 'La base de datos debe ubicarse en 05_BASE_DATOS/siged.sqlite.');

  const settings = getSettings(db);
  assert.equal(settings.version_sistema, SIGED_VERSION, 'La versión en settings debe coincidir con package.json.');
  assert.equal(settings.supervision_habilitada, false, 'El envío diario automático debe iniciar deshabilitado por defecto.');

  const usersTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'")
    .get();
  assert.equal(usersTable, undefined, 'Una instalación nueva no debe crear tabla users ni requerir login.');

  // 1b. Security & Storage Architecture validations (host vs LAN attribution + never SQLite WAL on UNC)
  assert.equal(isUncPath('\\\\SERVIDOR\\ANAM_SIGED'), true);
  assert.equal(isUncPath('D:\\ANAM\\SIGED_DATA'), false);
  assert.equal(isLoopbackAddress('127.0.0.1'), true);
  assert.equal(isLoopbackAddress('::ffff:127.0.0.1'), true);
  assert.equal(isLoopbackAddress('192.168.10.25'), false);

  const hostActor = resolveRequestActor('127.0.0.1');
  const lanActor = resolveRequestActor('::ffff:10.20.30.45');
  assert.equal(hostActor.isLocalHost, true);
  assert.equal(lanActor.isLocalHost, false);
  assert.equal(lanActor.prefillResponsible, '', 'Un cliente LAN remoto no debe asumir el usuario Windows del anfitrión.');
  assert.ok(lanActor.auditUser.includes('10.20.30.45'), 'La auditoría debe registrar la IP real de origen en LAN.');

  const prevEnvDataDir = process.env.SIGED_DATA_DIR;
  delete process.env.SIGED_DATA_DIR;
  try {
    assert.throws(
      () => saveConfiguredRepositoryRoot(tmpDir, '\\\\SERVIDOR\\SQLiteInseguro'),
      /SMB\/UNC/i,
      'Debe rechazar configurar siged.sqlite en una ruta compartida SMB/UNC.'
    );
  } finally {
    process.env.SIGED_DATA_DIR = prevEnvDataDir;
  }

  // 2. Complete 35+ EPA000018 annexes & Master Applicability Matrix
  const docTypes = db.prepare('SELECT id, codigo FROM document_types WHERE activo = 1').all() as Array<{
    id: number;
    codigo: string;
  }>;
  assert.ok(docTypes.length >= 35, 'Deben existir los 35 anexos EPA000018 Rev. 26 y tipos complementarios.');

  const rules = hydrateApplicabilityRules(db);
  assert.ok(rules.some((r) => r.estado_validacion === 'Pendiente de validación'), 'Debe conservar reglas pendientes sin inventar obligatoriedad.');
  assert.equal(rules.some((r) => r.regla_activa), false, 'Sin la fuente institucional controlada, ninguna regla precargada debe activarse.');
  assert.ok(
    db.prepare("SELECT 1 FROM pragma_table_info('applicability_rules') WHERE name = 'referencia_fuente'").get(),
    'La matriz debe persistir una referencia verificable de fuente.'
  );
  db.prepare(`
    UPDATE applicability_rules
    SET regla_activa = 1, estado_validacion = 'Obligatorio'
    WHERE codigo_documento = 'E000023'
  `).run();
  const legacyRule = hydrateApplicabilityRules(db).find((r) => r.codigo_documento === 'E000023');
  assert.equal(legacyRule?.estado_validacion, 'Pendiente de validación', 'Las reglas históricas sin fuente se deben presentar como pendientes.');
  assert.equal(legacyRule?.regla_activa, false, 'Las reglas históricas sin fuente no deben considerarse activas.');
  assert.equal(
    (db.prepare("SELECT regla_activa FROM applicability_rules WHERE codigo_documento = 'E000023'").get() as { regla_activa: number }).regla_activa,
    1,
    'La compatibilidad no debe sobrescribir el estado almacenado de instalaciones existentes.'
  );
  assert.ok(
    suggestIdentificationForm('Instrumentos de medición', 'Logística y Muestreo').includes('E000023'),
    'Logística y Muestreo debe sugerir E000023.'
  );
  assert.ok(
    suggestIdentificationForm('Patrones físicos', 'Metrología y Masas').includes('E000077'),
    'Patrones físicos debe sugerir E000077.'
  );

  // 3. Isolated Demo Load & Clear
  const demoLoaded = loadDemoData(db, 'Windows\\operador_test', 'Operador Windows');
  assert.ok(demoLoaded.created > 0, 'Debe poder cargar datos de demostración bajo solicitud explícita.');
  const demoSupervision = evaluateSupervisionFindings(db);
  assert.equal(demoSupervision.findings.length, 0, 'Los datos [DEMO] no deben contaminar hallazgos reales.');

  clearDemoData(db, 'Windows\\operador_test', 'Operador Windows');
  const afterClear = (db.prepare('SELECT COUNT(*) as c FROM equipment').get() as { c: number }).c;
  assert.equal(afterClear, 0, 'Limpiar demostración debe dejar el inventario sin registros demo.');

  // 4. Real Equipment + Selective Checklist Generation from Validated Matrix Rules Only
  const insertEq = db
    .prepare(`
      INSERT INTO equipment (
        codigo_interno, nombre, marca, modelo, numero_serie, categoria_equipo,
        area, ubicacion, responsable, responsable_email, fecha_ingreso, estado_operativo,
        observaciones, es_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0)
    `)
    .run(
      'ANAM-BAL-001',
      'Balanza Analítica Real',
      'Mettler',
      'XPR205',
      'SN-ANAM-001',
      'Instrumentos de medición',
      'Metrología y Masas',
      'Sala Balanzas',
      'Analista Metrología',
      'metrologia@anam.local',
      '2026-12-01',
      'Operativo'
    );
  const realEqId = Number(insertEq.lastInsertRowid);

  assert.throws(() => {
    db.prepare(`
      INSERT INTO equipment (
        codigo_interno, nombre, marca, modelo, numero_serie, categoria_equipo,
        area, ubicacion, responsable, fecha_ingreso, estado_operativo
      ) VALUES ('ANAM-BAL-001', 'Duplicado', 'M', 'M', 'S1', 'Instrumentos de medición', 'A', 'U', 'R', '2026-01-01', 'Operativo')
    `).run();
  }, 'No debe permitir reutilizar un código interno.');

  generateEquipmentChecklistFromMatrix(db, realEqId, 'Instrumentos de medición', 'Metrología y Masas');
  let chk = hydrateChecklist(db, realEqId);
  assert.equal(chk.length, 0, 'Las reglas pendientes no deben generar requisitos documentales automáticos.');

  // Legacy checklist rows from previously active rules must not keep an
  // unverified obligation visible as mandatory after the source guard is added.
  const legacyE1Rule = db
    .prepare("SELECT base_normativa FROM applicability_rules WHERE codigo_documento = 'E000001'")
    .get() as { base_normativa: string };
  const e000001Id = docTypes.find((d) => d.codigo === 'E000001')!.id;
  db.prepare(`
    INSERT INTO checklist_items (
      equipo_id, tipo_documental_id, aplicabilidad, estado_documental,
      regla_validada, referencia_documental, observacion
    ) VALUES (?, ?, 'Obligatorio', 'Pendiente', 1, ?, 'Regla anterior')
  `).run(realEqId, e000001Id, legacyE1Rule.base_normativa);
  chk = hydrateChecklist(db, realEqId);
  assert.equal(chk[0]?.aplicabilidad, 'Condicional', 'El checklist legado debe bajar a condicional hasta cotejar la fuente.');
  assert.equal(chk[0]?.regla_validada, false, 'El checklist legado debe indicar que su regla no está validada.');
  assert.equal(computeEquipmentDocumentarySummary(chk).estadoGeneral, 'Pendiente', 'Un requisito legado sin fuente no debe permitir estado completo.');
  db.prepare('DELETE FROM checklist_items WHERE equipo_id = ? AND tipo_documental_id = ?').run(realEqId, e000001Id);

  // Simulate explicit review of two rules to retain coverage of the validated-rule flow.
  db.prepare(`
    UPDATE applicability_rules
    SET regla_activa = 1, estado_validacion = 'Obligatorio',
        referencia_fuente = 'EPA000018 Rev. 26 §6.1.5 (fuente verificada en prueba)'
    WHERE codigo_documento IN ('E000001', 'E000002')
  `).run();
  generateEquipmentChecklistFromMatrix(db, realEqId, 'Instrumentos de medición', 'Metrología y Masas');
  chk = hydrateChecklist(db, realEqId);
  assert.ok(
    chk.some((c) => c.tipo_documental_codigo === 'E000001') &&
      chk.some((c) => c.tipo_documental_codigo === 'E000002'),
    'Debe generar requisitos iniciales únicamente desde reglas activas validadas.'
  );
  assert.equal(
    chk.some((c) => c.tipo_documental_codigo === 'E000004'),
    false,
    'Programas generales del laboratorio no deben duplicarse dentro de cada equipo.'
  );

  let summary = computeEquipmentDocumentarySummary(chk);
  assert.equal(summary.estadoGeneral, 'Pendiente', 'Sin documentos validados debe detectarse como Pendiente.');

  // 5. Document incorporation with manual signature state & document_relations + activity missing antecedents
  const e000001Type = docTypes.find((d) => d.codigo === 'E000001')!;
  const e000002Type = docTypes.find((d) => d.codigo === 'E000002')!;

  const doc1Id = Number(
    db
      .prepare(`
        INSERT INTO documents (
          grupo_documental_id, equipo_id, tipo_documental_id, tipo_antecedente, titulo,
          nombre_archivo_original, ruta_relativa, extension, tamano_bytes, sha256,
          fecha_emision, fecha_vencimiento, revision, version_numero, es_vigente,
          responsable, estado_revision, observaciones_revision, origen, requiere_firma,
          estado_firma, es_demo, incorporado_por
        ) VALUES ('GRP-1', ?, ?, 'Otro antecedente', 'Identificación E000001', 'id.pdf',
          '01_EQUIPOS/ANAM-BAL-001/id.pdf', '.pdf', 120, 'sha1', '2026-12-01', NULL, 'Rev. 26', 1, 1,
          'Analista Metrología', 'Validado', '', 'Carga manual', 1, 'Documento firmado incorporado', 0, 'Windows\\operador_test')
      `)
      .run(realEqId, e000001Type.id).lastInsertRowid
  );

  const doc2Id = Number(
    db
      .prepare(`
        INSERT INTO documents (
          grupo_documental_id, equipo_id, tipo_documental_id, tipo_antecedente, titulo,
          nombre_archivo_original, ruta_relativa, extension, tamano_bytes, sha256,
          fecha_emision, fecha_vencimiento, revision, version_numero, es_vigente,
          responsable, estado_revision, observaciones_revision, origen, requiere_firma,
          estado_firma, es_demo, incorporado_por
        ) VALUES ('GRP-2', ?, ?, 'Otro antecedente', 'Registro E000002', 'reg.xlsx',
          '01_EQUIPOS/ANAM-BAL-001/reg.xlsx', '.xlsx', 240, 'sha2', '2026-12-01', NULL, 'Rev. 26', 1, 1,
          'Analista Metrología', 'Validado', '', 'Carga manual', 1, 'Firmado', 0, 'Windows\\operador_test')
      `)
      .run(realEqId, e000002Type.id).lastInsertRowid
  );

  // Mark extra checklist items No aplica or validate via documents
  chk = hydrateChecklist(db, realEqId);
  summary = computeEquipmentDocumentarySummary(chk);
  assert.equal(summary.estadoGeneral, 'Completo', 'Con ambos requisitos obligatorios validados pasa a Completo.');

  // Activity with required antecedents + document relation
  const actId = Number(
    db
      .prepare(`
        INSERT INTO activities (
          equipo_id, tipo, modalidad_programacion, periodo_objetivo, titulo, responsable,
          proveedor_o_ejecutor, fecha_programada, estado, frecuencia_validada,
          antecedentes_requeridos_json, es_demo
        ) VALUES (?, 'Calibración', 'Fecha de vencimiento', 'Diciembre 2026', 'Calibración externa ISO/IEC 17025',
          'Analista Metrología', 'Lab Externo', '2026-12-15', 'Programada', 0, ?, 0)
      `)
      .run(realEqId, JSON.stringify(['Certificado', 'Verificación']))
      .lastInsertRowid
  );

  db.prepare(`
    INSERT INTO document_relations (documento_id, actividad_id, documento_relacionado_id, tipo_relacion, nota)
    VALUES (?, ?, ?, 'Antecedente vinculado', 'Vínculo de prueba')
  `).run(doc2Id, actId, doc1Id);

  const hydratedActs = hydrateActivities(db, 'WHERE a.id = ?', [actId]);
  assert.equal(hydratedActs[0].antecedentes_vinculados?.length, 1, 'Debe listar el antecedente vinculado.');
  assert.ok(
    hydratedActs[0].antecedentes_faltantes?.includes('Certificado'),
    'Debe advertir los antecedentes faltantes requeridos por la actividad.'
  );

  const hydratedDocs = hydrateDocuments(db, 'WHERE d.id = ?', [doc2Id]);
  assert.equal(hydratedDocs[0].relaciones?.length, 1, 'Debe exponer las relaciones documentales.');

  // 6. General Programs (04_PROGRAMAS)
  const savedProg = saveProgramFile('E000004', 2026, 'Programa_Mantencion_2026.xlsx', Buffer.from('demo-xlsx'));
  db.prepare(`
    INSERT INTO laboratory_programs (
      codigo_documento, nombre, anio, periodo, nombre_archivo_original,
      ruta_relativa, extension, tamano_bytes, sha256, fecha_emision,
      estado_firma, observaciones, incorporado_por
    ) VALUES ('E000004', 'Programa Anual de Mantención', 2026, 'Anual (Marzo)', 'Programa_Mantencion_2026.xlsx',
      ?, ?, ?, ?, '2026-03-10', 'Pendiente de firma', '', 'Windows\\operador_test')
  `).run(savedProg.relativePath, savedProg.extension, savedProg.sizeBytes, savedProg.sha256);

  const programs = hydratePrograms(db);
  assert.equal(programs.length, 1, 'Debe listar programas generales almacenados en 04_PROGRAMAS.');
  assert.ok(programs[0].ruta_relativa.startsWith('04_PROGRAMAS/'), 'La ruta debe quedar dentro de 04_PROGRAMAS/.');

  // 7. Word & Excel Master Templates Integrity & Lossless Generation + Path Confinement
  assert.throws(() => {
    resolveConfinedPath(STORAGE_PATHS.equiposDir, '../../etc/passwd');
  }, 'Debe bloquear rutas fuera del directorio operativo.');

  const templates = hydrateWordTemplates(db);
  const forLab = templates.find((t) => t.codigo_documental === 'FOR-LAB-01');
  const excelE2 = templates.find((t) => t.codigo_documental === 'E000002' && t.formato === 'EXCEL');
  assert.ok(forLab && forLab.integridad_verificada, 'La plantilla Word FOR-LAB-01 debe verificar SHA-256.');
  assert.equal(forLab?.estado_validacion, 'Pendiente de validación', 'Una plantilla generada localmente no debe presentarse como formato institucional validado.');
  assert.ok(excelE2 && excelE2.integridad_verificada, 'La plantilla Excel E000002 debe verificar SHA-256.');

  const genWord = generateDocumentFromMasterTemplate({
    formato: 'WORD',
    masterFileName: forLab.nombre_archivo_maestro,
    expectedSha256: forLab.sha256_maestro,
    data: {
      codigo_interno: 'ANAM-BAL-001',
      nombre_equipo: 'Balanza Analítica Real',
      marca_modelo: 'Mettler XPR205',
      numero_serie: 'SN-ANAM-001',
      area: 'Metrología y Masas',
      ubicacion: 'Sala Balanzas',
      responsable: 'Analista Metrología',
      fecha_ingreso: '2026-12-01',
      estado_operativo: 'Operativo',
      rango_medicion: '0 - 220 g',
      resolucion_nominal: '0.01 mg',
      fecha_emision: '2026-12-10',
      elaborado_por: 'Analista Metrología',
      aprobado_por: 'Jefatura Laboratorio',
      observaciones_tecnicas: 'Operación normal.',
    },
  });
  const zipWord = new PizZip(genWord.buffer);
  assert.ok(zipWord.file('word/document.xml')?.asText().includes('ANAM-BAL-001'));
  assert.ok(zipWord.file('word/header1.xml')?.asText().includes('FOR-LAB-01'));

  const genExcel = generateDocumentFromMasterTemplate({
    formato: 'EXCEL',
    masterFileName: excelE2.nombre_archivo_maestro,
    expectedSha256: excelE2.sha256_maestro,
    data: {
      codigo_interno: 'ANAM-BAL-001',
      nombre_equipo: 'Balanza Analítica Real',
      categoria_equipo: 'Instrumentos de medición',
      marca_modelo: 'Mettler XPR205',
      numero_serie: 'SN-ANAM-001',
      area: 'Metrología y Masas',
      ubicacion: 'Sala Balanzas',
      responsable: 'Analista Metrología',
      estado_operativo: 'Operativo',
      fecha_emision: '2026-12-10',
      observaciones: 'Verificado sin alterar formato.',
    },
  });
  const zipExcel = new PizZip(genExcel.buffer);
  const excelXmlContent =
    (zipExcel.file('xl/sharedStrings.xml')?.asText() || '') +
    (zipExcel.file('xl/worksheets/sheet1.xml')?.asText() || '');
  assert.ok(
    excelXmlContent.includes('ANAM-BAL-001'),
    'La planilla Excel generada debe contener el código del equipo sin perder su estructura.'
  );

  // 8. Repository backup in 07_RESPALDOS (SQLite Online Backup API) & Immutable audit_log triggers
  const backupWritten = await writeRepositoryBackupFiles(db, JSON.stringify({ ok: true }), {
    includeDocuments: true,
  });
  assert.ok(
    fs.existsSync(path.join(STORAGE_PATHS.respaldosDir, backupWritten.jsonFileName)),
    'El respaldo JSON debe escribirse en 07_RESPALDOS.'
  );
  const backedUpSqlitePath = path.join(STORAGE_PATHS.respaldosDir, backupWritten.sqliteFileName);
  assert.ok(fs.existsSync(backedUpSqlitePath), 'El respaldo SQLite consistente debe existir en 07_RESPALDOS.');
  assert.ok(backupWritten.paqueteDirName, 'Debe generarse carpeta de respaldo completo con documentos.');
  assert.ok(
    fs.existsSync(path.join(STORAGE_PATHS.respaldosDir, backupWritten.paqueteDirName, 'MANIFIESTO_RESPALDO.json')),
    'Debe existir el manifiesto de respaldo.'
  );

  const verifyBackupDb = new Database(backedUpSqlitePath, { readonly: true });
  const backedEq = verifyBackupDb
    .prepare("SELECT codigo_interno FROM equipment WHERE codigo_interno = 'ANAM-BAL-001'")
    .get() as { codigo_interno: string } | undefined;
  verifyBackupDb.close();
  assert.equal(
    backedEq?.codigo_interno,
    'ANAM-BAL-001',
    'El archivo SQLite respaldado en caliente debe contener los datos reales sin depender de -wal externo.'
  );

  const auditRow = db.prepare('SELECT id FROM audit_log LIMIT 1').get() as { id: number };
  assert.ok(auditRow?.id, 'Debe existir historial de auditoría.');
  assert.throws(() => {
    db.prepare('DELETE FROM audit_log WHERE id = ?').run(auditRow.id);
  }, 'El trigger debe impedir eliminar registros de auditoría.');
  assert.throws(() => {
    db.prepare("UPDATE audit_log SET detalle = 'alterado' WHERE id = ?").run(auditRow.id);
  }, 'El trigger debe impedir modificar registros de auditoría.');

  console.log('[SIGED TESTS] Todas las pruebas ANAM (35 anexos EPA000018, matriz selectiva, relaciones, Word/Excel, respaldo SQLite API, carpetas y auditoría) pasaron correctamente.');
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

runTests().catch((err) => {
  console.error('[SIGED TESTS] Error:', err);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  process.exit(1);
});
