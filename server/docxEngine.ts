import Docxtemplater from 'docxtemplater';
import fs from 'fs';
import path from 'path';
import PizZip from 'pizzip';
import type { TemplateFieldDefinition, TemplateFormat } from '../src/shared/types.js';
import {
  ensureStorageDirectories,
  resolveConfinedPath,
  sha256Buffer,
  STORAGE_PATHS,
} from './storage.js';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function resolveTemplateDirByFormat(formato: TemplateFormat): string {
  switch (formato) {
    case 'EXCEL':
      return STORAGE_PATHS.plantillasExcelDir;
    case 'PDF':
      return STORAGE_PATHS.plantillasPdfDir;
    case 'WORD':
    default:
      return STORAGE_PATHS.plantillasWordDir;
  }
}

export function resolveMasterTemplateFilePath(formato: TemplateFormat, fileName: string): string {
  const primaryDir = resolveTemplateDirByFormat(formato);
  const primaryPath = resolveConfinedPath(primaryDir, fileName);
  if (fs.existsSync(primaryPath)) return primaryPath;

  const legacyPath = resolveConfinedPath(STORAGE_PATHS.legacyTemplatesDir, fileName);
  if (fs.existsSync(legacyPath)) return legacyPath;

  return primaryPath;
}

interface MasterTemplateBlueprint {
  fileName: string;
  codigoDocumental: string;
  nombre: string;
  revisionInstitucional: string;
  fechaRevision: string;
  headerTitle: string;
  sectionRows: Array<{ label: string; valueExpr: string }>;
  notesBlockTitle: string;
  notesPlaceholder: string;
  signatures: Array<{ role: string; placeholder: string }>;
}

/**
 * Generates an authentic, strictly formatted OOXML (.docx) institutional master template
 * containing protected header, footer, document control box, structured tables, and signature block.
 */
function buildInstitutionalDocxBuffer(bp: MasterTemplateBlueprint): Buffer {
  const zip = new PizZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>
  <Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );

  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
</Relationships>`
  );

  zip.file(
    'word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>
        <w:sz w:val="20"/>
        <w:color w:val="1E293B"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
</w:styles>`
  );

  zip.file(
    'word/header1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:tbl>
    <w:tblPr>
      <w:tblW w:w="9360" w:type="dxa"/>
      <w:tblBorders>
        <w:top w:val="single" w:sz="6" w:color="0F172A"/>
        <w:left w:val="single" w:sz="6" w:color="0F172A"/>
        <w:bottom w:val="single" w:sz="6" w:color="0F172A"/>
        <w:right w:val="single" w:sz="6" w:color="0F172A"/>
        <w:insideH w:val="single" w:sz="4" w:color="64748B"/>
        <w:insideV w:val="single" w:sz="4" w:color="64748B"/>
      </w:tblBorders>
    </w:tblPr>
    <w:tr>
      <w:tc>
        <w:tcPr><w:tcW w:w="2200" w:type="dxa"/><w:shd w:val="clear" w:fill="0F172A"/></w:tcPr>
        <w:p><w:r><w:rPr><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="22"/></w:rPr><w:t>ANAM — LABORATORIO</w:t></w:r></w:p>
        <w:p><w:r><w:rPr><w:color w:val="CBD5E1"/><w:sz w:val="16"/></w:rPr><w:t>Control de Equipos EPA000018</w:t></w:r></w:p>
      </w:tc>
      <w:tc>
        <w:tcPr><w:tcW w:w="4760" w:type="dxa"/></w:tcPr>
        <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="22"/></w:rPr><w:t>${escapeXml(bp.headerTitle)}</w:t></w:r></w:p>
        <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="475569"/></w:rPr><w:t>FORMATO INSTITUCIONAL CONTROLADO — NO ALTERAR DISEÑO</w:t></w:r></w:p>
      </w:tc>
      <w:tc>
        <w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>
        <w:p><w:r><w:rPr><w:b/><w:sz w:val="16"/></w:rPr><w:t>Código: ${escapeXml(bp.codigoDocumental)}</w:t></w:r></w:p>
        <w:p><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:t>Revisión: ${escapeXml(bp.revisionInstitucional)}</w:t></w:r></w:p>
        <w:p><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:t>Vigencia: ${escapeXml(bp.fechaRevision)}</w:t></w:r></w:p>
      </w:tc>
    </w:tr>
  </w:tbl>
</w:hdr>`
  );

  zip.file(
    'word/footer1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p>
    <w:pPr><w:jc w:val="center"/></w:pPr>
    <w:r><w:rPr><w:sz w:val="16"/><w:color w:val="64748B"/></w:rPr>
      <w:t>Documento controlado ANAM / SIGED — ${escapeXml(bp.codigoDocumental)} ${escapeXml(bp.revisionInstitucional)} — Prohibida su modificación no autorizada.</w:t>
    </w:r>
  </w:p>
</w:ftr>`
  );

  const rowsXml = bp.sectionRows
    .map(
      (row) => `
    <w:tr>
      <w:tc>
        <w:tcPr><w:tcW w:w="3200" w:type="dxa"/><w:shd w:val="clear" w:fill="F1F5F9"/></w:tcPr>
        <w:p><w:r><w:rPr><w:b/><w:sz w:val="19"/></w:rPr><w:t>${escapeXml(row.label)}</w:t></w:r></w:p>
      </w:tc>
      <w:tc>
        <w:tcPr><w:tcW w:w="6160" w:type="dxa"/></w:tcPr>
        <w:p><w:r><w:rPr><w:sz w:val="19"/></w:rPr><w:t>${escapeXml(row.valueExpr)}</w:t></w:r></w:p>
      </w:tc>
    </w:tr>`
    )
    .join('');

  const sigCellsXml = bp.signatures
    .map(
      (sig) => `
      <w:tc>
        <w:tcPr><w:tcW w:w="4680" w:type="dxa"/></w:tcPr>
        <w:p><w:r><w:rPr><w:b/><w:sz w:val="18"/></w:rPr><w:t>${escapeXml(sig.role)}</w:t></w:r></w:p>
        <w:p><w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t>Nombre: ${escapeXml(sig.placeholder)}</w:t></w:r></w:p>
        <w:p><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="64748B"/></w:rPr><w:t>Firma física / electrónica manual: _____________________</w:t></w:r></w:p>
      </w:tc>`
    )
    .join('');

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    <w:p>
      <w:r><w:rPr><w:b/><w:sz w:val="24"/><w:color w:val="0F172A"/></w:rPr><w:t>1. IDENTIFICACIÓN Y REGISTRO DEL EQUIPO</w:t></w:r>
    </w:p>
    <w:tbl>
      <w:tblPr>
        <w:tblW w:w="9360" w:type="dxa"/>
        <w:tblBorders>
          <w:top w:val="single" w:sz="4" w:color="94A3B8"/>
          <w:left w:val="single" w:sz="4" w:color="94A3B8"/>
          <w:bottom w:val="single" w:sz="4" w:color="94A3B8"/>
          <w:right w:val="single" w:sz="4" w:color="94A3B8"/>
          <w:insideH w:val="single" w:sz="4" w:color="CBD5E1"/>
          <w:insideV w:val="single" w:sz="4" w:color="CBD5E1"/>
        </w:tblBorders>
      </w:tblPr>
      ${rowsXml}
    </w:tbl>
    <w:p><w:r><w:t xml:space="preserve"> </w:t></w:r></w:p>
    <w:p>
      <w:r><w:rPr><w:b/><w:sz w:val="22"/><w:color w:val="0F172A"/></w:rPr><w:t>2. ${escapeXml(bp.notesBlockTitle)}</w:t></w:r>
    </w:p>
    <w:tbl>
      <w:tblPr>
        <w:tblW w:w="9360" w:type="dxa"/>
        <w:tblBorders>
          <w:top w:val="single" w:sz="4" w:color="94A3B8"/>
          <w:left w:val="single" w:sz="4" w:color="94A3B8"/>
          <w:bottom w:val="single" w:sz="4" w:color="94A3B8"/>
          <w:right w:val="single" w:sz="4" w:color="94A3B8"/>
        </w:tblBorders>
      </w:tblPr>
      <w:tr>
        <w:tc>
          <w:tcPr><w:tcW w:w="9360" w:type="dxa"/></w:tcPr>
          <w:p><w:r><w:rPr><w:sz w:val="19"/></w:rPr><w:t>${escapeXml(bp.notesPlaceholder)}</w:t></w:r></w:p>
        </w:tc>
      </w:tr>
    </w:tbl>
    <w:p><w:r><w:t xml:space="preserve"> </w:t></w:r></w:p>
    <w:p>
      <w:r><w:rPr><w:b/><w:sz w:val="22"/><w:color w:val="0F172A"/></w:rPr><w:t>3. VALIDACIÓN Y FIRMAS INSTITUCIONALES (BLOQUE PROTEGIDO)</w:t></w:r>
    </w:p>
    <w:tbl>
      <w:tblPr>
        <w:tblW w:w="9360" w:type="dxa"/>
        <w:tblBorders>
          <w:top w:val="single" w:sz="4" w:color="94A3B8"/>
          <w:left w:val="single" w:sz="4" w:color="94A3B8"/>
          <w:bottom w:val="single" w:sz="4" w:color="94A3B8"/>
          <w:right w:val="single" w:sz="4" w:color="94A3B8"/>
          <w:insideV w:val="single" w:sz="4" w:color="CBD5E1"/>
        </w:tblBorders>
      </w:tblPr>
      <w:tr>${sigCellsXml}</w:tr>
    </w:tbl>
    <w:sectPr>
      <w:headerReference w:type="default" r:id="rId2"/>
      <w:footerReference w:type="default" r:id="rId3"/>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720"/>
    </w:sectPr>
  </w:body>
</w:document>`
  );

  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/**
 * Generates an authentic OOXML (.xlsx) institutional workbook preserving column widths,
 * borders, headers and {placeholder} cells for lossless cloning into 03_DOCUMENTOS_GENERADOS.
 */
function buildInstitutionalXlsxBuffer(params: {
  codigoDocumental: string;
  titulo: string;
  revision: string;
  sheetName: string;
  rows: Array<{ label: string; valueExpr: string }>;
}): Buffer {
  const zip = new PizZip();

  const strings: string[] = [
    `ANAM — ${params.titulo}`,
    `Código: ${params.codigoDocumental} | ${params.revision}`,
  ];
  for (const r of params.rows) {
    strings.push(r.label, r.valueExpr);
  }
  strings.push('Firma responsable (manual): _____________________');

  const siXml = strings
    .map((s) => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`)
    .join('');

  let rowNum = 1;
  const sheetRows: string[] = [];

  sheetRows.push(`<row r="${rowNum}"><c r="A${rowNum}" t="s" s="1"><v>0</v></c></row>`);
  rowNum++;
  sheetRows.push(`<row r="${rowNum}"><c r="A${rowNum}" t="s" s="2"><v>1</v></c></row>`);
  rowNum += 2;

  let strIdx = 2;
  for (const _r of params.rows) {
    sheetRows.push(
      `<row r="${rowNum}"><c r="A${rowNum}" t="s" s="2"><v>${strIdx}</v></c><c r="B${rowNum}" t="s" s="0"><v>${strIdx + 1}</v></c></row>`
    );
    strIdx += 2;
    rowNum++;
  }

  rowNum += 1;
  sheetRows.push(`<row r="${rowNum}"><c r="A${rowNum}" t="s" s="2"><v>${strIdx}</v></c></row>`);

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.sharedStrings+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.styles+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  );

  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );

  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${escapeXml(params.sheetName)}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`
  );

  zip.file(
    'xl/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="10"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
  </cellXfs>
</styleSheet>`
  );

  zip.file(
    'xl/sharedStrings.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${siXml}</sst>`
  );

  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>
    <col min="1" max="1" width="34" customWidth="1"/>
    <col min="2" max="2" width="52" customWidth="1"/>
  </cols>
  <sheetData>${sheetRows.join('')}</sheetData>
</worksheet>`
  );

  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export interface DefaultMasterTemplateSeed {
  codigo_documental: string;
  nombre: string;
  formato: TemplateFormat;
  estado_validacion: 'Validada' | 'Pendiente de validación';
  hoja_excel: string | null;
  revision_institucional: string;
  fecha_revision: string;
  tipo_documental_codigo: string;
  nombre_archivo_maestro: string;
  sha256_maestro: string;
  campos: TemplateFieldDefinition[];
  elementos_protegidos: string[];
  limitaciones_conocidas: string[];
}

export function ensureDefaultMasterTemplates(): DefaultMasterTemplateSeed[] {
  ensureStorageDirectories();

  const wordDefinitions: Array<{
    blueprint: MasterTemplateBlueprint;
    tipoCodigo: string;
    estadoValidacion: 'Validada' | 'Pendiente de validación';
    campos: TemplateFieldDefinition[];
    protegidos: string[];
    limitaciones: string[];
  }> = [
    {
      tipoCodigo: 'E000001',
      estadoValidacion: 'Pendiente de validación',
      blueprint: {
        fileName: 'E000001_Recepcion_Verificacion_Equipos_Base.docx',
        codigoDocumental: 'E000001',
        nombre: 'Recepción y verificación de equipos (Base SIGED)',
        revisionInstitucional: 'EPA000018 Rev. 26',
        fechaRevision: '2026-01-01',
        headerTitle: 'RECEPCIÓN Y VERIFICACIÓN DE EQUIPOS',
        sectionRows: [
          { label: 'Código interno único', valueExpr: '{codigo_interno}' },
          { label: 'Nombre del equipo', valueExpr: '{nombre_equipo}' },
          { label: 'Categoría EPA000018', valueExpr: '{categoria_equipo}' },
          { label: 'Marca y modelo', valueExpr: '{marca_modelo}' },
          { label: 'Número de serie', valueExpr: '{numero_serie}' },
          { label: 'Área / Ubicación', valueExpr: '{area} — {ubicacion}' },
          { label: 'Fecha de recepción', valueExpr: '{fecha_emision}' },
          { label: 'Motivo (Alta / Post-mantención / Traslado)', valueExpr: '{motivo_recepcion}' },
          { label: 'Estado de llegada y accesorios', valueExpr: '{estado_llegada}' },
        ],
        notesBlockTitle: 'OBSERVACIONES DE RECEPCIÓN Y VERIFICACIÓN INICIAL',
        notesPlaceholder: '{observaciones_tecnicas}',
        signatures: [
          { role: 'Recibido por', placeholder: '{responsable}' },
          { role: 'Verificado por', placeholder: '{aprobado_por}' },
        ],
      },
      campos: [
        { clave: 'codigo_interno', etiqueta: 'Código interno', categoria: 'automatico', origen_equipo: 'codigo_interno', descripcion: 'Recuperado de la ficha.' },
        { clave: 'nombre_equipo', etiqueta: 'Nombre del equipo', categoria: 'automatico', origen_equipo: 'nombre', descripcion: 'Recuperado de la ficha.' },
        { clave: 'categoria_equipo', etiqueta: 'Categoría EPA000018', categoria: 'automatico', origen_equipo: 'categoria_equipo', descripcion: 'Clasificación normativa.' },
        { clave: 'marca_modelo', etiqueta: 'Marca y modelo', categoria: 'automatico', origen_equipo: 'marca_modelo', descripcion: 'Marca y modelo.' },
        { clave: 'numero_serie', etiqueta: 'Número de serie', categoria: 'automatico', origen_equipo: 'numero_serie', descripcion: 'Serie del fabricante.' },
        { clave: 'area', etiqueta: 'Área', categoria: 'automatico', origen_equipo: 'area', descripcion: 'Área asignada.' },
        { clave: 'ubicacion', etiqueta: 'Ubicación física', categoria: 'automatico', origen_equipo: 'ubicacion', descripcion: 'Ubicación.' },
        { clave: 'responsable', etiqueta: 'Responsable del equipo', categoria: 'automatico', origen_equipo: 'responsable', descripcion: 'Responsable.' },
        { clave: 'fecha_emision', etiqueta: 'Fecha de recepción', categoria: 'variable', requerido: true, descripcion: 'Fecha real de recepción o verificación.' },
        { clave: 'motivo_recepcion', etiqueta: 'Motivo de recepción', categoria: 'variable', requerido: true, descripcion: 'Equipo nuevo, reparación, mantención mayor o traslado.' },
        { clave: 'estado_llegada', etiqueta: 'Condición física y conformidad', categoria: 'variable', requerido: true, descripcion: 'Conforme / Con observaciones.' },
        { clave: 'aprobado_por', etiqueta: 'Verificado por', categoria: 'variable', requerido: false, descripcion: 'Nombre de quien verifica.' },
        { clave: 'observaciones_tecnicas', etiqueta: 'Observaciones técnicas', categoria: 'manual', requerido: false, descripcion: 'Detalle de accesorios o anomalías.' },
        { clave: 'codigo_documental', etiqueta: 'Código E000001 / EPA000018 Rev. 26', categoria: 'intacto', descripcion: 'Código oficial protegido.' },
      ],
      protegidos: [
        'Encabezado controlado y tabla de identificación ANAM',
        'Bloque de firmas manuales (SIGED nunca incrusta firmas PNG automáticamente)',
      ],
      limitaciones: [
        'Plantilla base preliminar: antes de uso oficial, reemplace o valide contra el formato Word institucional oficial ANAM en 02_PLANTILLAS/WORD/.',
        'La firma se realiza fuera del sistema y se registra su estado manualmente en SIGED.',
      ],
    },
    {
      tipoCodigo: 'FT-EQ',
      estadoValidacion: 'Pendiente de validación',
      blueprint: {
        fileName: 'FOR-LAB-01_Ficha_Tecnica_Equipo_Rev04.docx',
        codigoDocumental: 'FOR-LAB-01',
        nombre: 'Ficha Técnica de Equipo de Laboratorio',
        revisionInstitucional: 'Rev. 04',
        fechaRevision: '2025-03-15',
        headerTitle: 'FICHA TÉCNICA DE EQUIPO DE LABORATORIO',
        sectionRows: [
          { label: 'Código interno único', valueExpr: '{codigo_interno}' },
          { label: 'Nombre del equipo', valueExpr: '{nombre_equipo}' },
          { label: 'Marca y modelo', valueExpr: '{marca_modelo}' },
          { label: 'Número de serie', valueExpr: '{numero_serie}' },
          { label: 'Área / Unidad', valueExpr: '{area}' },
          { label: 'Ubicación física', valueExpr: '{ubicacion}' },
          { label: 'Responsable asignado', valueExpr: '{responsable}' },
          { label: 'Fecha de ingreso', valueExpr: '{fecha_ingreso}' },
          { label: 'Estado operativo actual', valueExpr: '{estado_operativo}' },
          { label: 'Rango de medición / capacidad', valueExpr: '{rango_medicion}' },
          { label: 'Resolución / precisión nominal', valueExpr: '{resolucion_nominal}' },
          { label: 'Fecha de emisión del registro', valueExpr: '{fecha_emision}' },
        ],
        notesBlockTitle: 'OBSERVACIONES TÉCNICAS Y CONDICIONES DE INSTALACIÓN',
        notesPlaceholder: '{observaciones_tecnicas}',
        signatures: [
          { role: 'Elaborado por', placeholder: '{elaborado_por}' },
          { role: 'Revisado / Aprobado por', placeholder: '{aprobado_por}' },
        ],
      },
      campos: [
        { clave: 'codigo_interno', etiqueta: 'Código interno', categoria: 'automatico', origen_equipo: 'codigo_interno', descripcion: 'Recuperado del inventario maestro.' },
        { clave: 'nombre_equipo', etiqueta: 'Nombre del equipo', categoria: 'automatico', origen_equipo: 'nombre', descripcion: 'Recuperado del inventario maestro.' },
        { clave: 'marca_modelo', etiqueta: 'Marca y modelo', categoria: 'automatico', origen_equipo: 'marca_modelo', descripcion: 'Composición automática de marca y modelo.' },
        { clave: 'numero_serie', etiqueta: 'Número de serie', categoria: 'automatico', origen_equipo: 'numero_serie', descripcion: 'Recuperado del inventario maestro.' },
        { clave: 'area', etiqueta: 'Área de laboratorio', categoria: 'automatico', origen_equipo: 'area', descripcion: 'Recuperado del inventario maestro.' },
        { clave: 'ubicacion', etiqueta: 'Ubicación física', categoria: 'automatico', origen_equipo: 'ubicacion', descripcion: 'Recuperado del inventario maestro.' },
        { clave: 'responsable', etiqueta: 'Responsable del equipo', categoria: 'automatico', origen_equipo: 'responsable', descripcion: 'Recuperado del inventario maestro.' },
        { clave: 'fecha_ingreso', etiqueta: 'Fecha de ingreso', categoria: 'automatico', origen_equipo: 'fecha_ingreso', descripcion: 'Recuperado del inventario maestro.' },
        { clave: 'estado_operativo', etiqueta: 'Estado operativo', categoria: 'automatico', origen_equipo: 'estado_operativo', descripcion: 'Recuperado del estado vigente.' },
        { clave: 'rango_medicion', etiqueta: 'Rango de medición / capacidad', categoria: 'variable', requerido: true, descripcion: 'Dato metrológico específico del equipo.' },
        { clave: 'resolucion_nominal', etiqueta: 'Resolución / precisión nominal', categoria: 'variable', requerido: true, descripcion: 'Especificación del fabricante.' },
        { clave: 'fecha_emision', etiqueta: 'Fecha de emisión', categoria: 'variable', requerido: true, descripcion: 'Fecha oficial del documento generado.' },
        { clave: 'elaborado_por', etiqueta: 'Elaborado por', categoria: 'variable', requerido: true, descripcion: 'Nombre del profesional que emite la ficha.' },
        { clave: 'aprobado_por', etiqueta: 'Revisado / Aprobado por', categoria: 'variable', requerido: true, descripcion: 'Nombre de la jefatura o responsable.' },
        { clave: 'observaciones_tecnicas', etiqueta: 'Observaciones técnicas y condiciones', categoria: 'manual', requerido: false, descripcion: 'Notas de instalación eléctrica, ambiental o accesorios.' },
        { clave: 'codigo_documental', etiqueta: 'Código FOR-LAB-01 / Rev. 04', categoria: 'intacto', descripcion: 'Encabezado institucional fijo; no editable.' },
      ],
      protegidos: [
        'Encabezado institucional con bloque de control documental (FOR-LAB-01 Rev. 04)',
        'Pie de página de documento controlado',
        'Estructura de tablas, anchos de columna, bordes y tipografía Calibri',
        'Sección de firmas físicas/electrónicas manuales',
      ],
      limitaciones: [
        'Plantilla base SIGED: no se ha cotejado con el formato Word institucional original. No utilizar como formato oficial hasta validación documental.',
        'Las firmas gráficas PNG nunca se insertan automáticamente; deben aplicarse manualmente fuera de SIGED y luego incorporarse como versión firmada.',
      ],
    },
    {
      tipoCodigo: 'E000003',
      estadoValidacion: 'Pendiente de validación',
      blueprint: {
        fileName: 'E000003_Ficha_Tecnica_Mantencion_Base.docx',
        codigoDocumental: 'E000003',
        nombre: 'Ficha Técnica de Mantención (Base SIGED)',
        revisionInstitucional: 'EPA000018 Rev. 26',
        fechaRevision: '2026-01-01',
        headerTitle: 'FICHA TÉCNICA DE MANTENCIÓN DE EQUIPO',
        sectionRows: [
          { label: 'Código interno del equipo', valueExpr: '{codigo_interno}' },
          { label: 'Nombre del equipo', valueExpr: '{nombre_equipo}' },
          { label: 'Marca y modelo', valueExpr: '{marca_modelo}' },
          { label: 'Número de serie', valueExpr: '{numero_serie}' },
          { label: 'Área / Ubicación', valueExpr: '{area} — {ubicacion}' },
          { label: 'Tipo de mantención', valueExpr: '{tipo_intervencion}' },
          { label: 'Fecha de intervención', valueExpr: '{fecha_intervencion}' },
          { label: 'Proveedor / Técnico ejecutor', valueExpr: '{proveedor_tecnico}' },
          { label: 'N° Orden de Trabajo / Informe', valueExpr: '{numero_ot}' },
          { label: 'Estado posterior a mantención', valueExpr: '{estado_posterior}' },
        ],
        notesBlockTitle: 'ACTIVIDADES EJECUTADAS, REPUESTOS Y RECOMENDACIONES',
        notesPlaceholder: '{detalle_trabajos}',
        signatures: [
          { role: 'Técnico / Proveedor', placeholder: '{proveedor_tecnico}' },
          { role: 'Recepción conforme Laboratorio', placeholder: '{recepcion_conforme}' },
        ],
      },
      campos: [
        { clave: 'codigo_interno', etiqueta: 'Código interno', categoria: 'automatico', origen_equipo: 'codigo_interno', descripcion: 'Recuperado automáticamente.' },
        { clave: 'nombre_equipo', etiqueta: 'Nombre del equipo', categoria: 'automatico', origen_equipo: 'nombre', descripcion: 'Recuperado automáticamente.' },
        { clave: 'marca_modelo', etiqueta: 'Marca y modelo', categoria: 'automatico', origen_equipo: 'marca_modelo', descripcion: 'Recuperado automáticamente.' },
        { clave: 'numero_serie', etiqueta: 'Número de serie', categoria: 'automatico', origen_equipo: 'numero_serie', descripcion: 'Recuperado automáticamente.' },
        { clave: 'area', etiqueta: 'Área', categoria: 'automatico', origen_equipo: 'area', descripcion: 'Recuperado automáticamente.' },
        { clave: 'ubicacion', etiqueta: 'Ubicación', categoria: 'automatico', origen_equipo: 'ubicacion', descripcion: 'Recuperado automáticamente.' },
        { clave: 'tipo_intervencion', etiqueta: 'Tipo de mantención', categoria: 'variable', requerido: true, descripcion: 'Mantención preventiva o correctiva.' },
        { clave: 'fecha_intervencion', etiqueta: 'Fecha de intervención', categoria: 'variable', requerido: true, descripcion: 'Fecha real en que se realizó el servicio.' },
        { clave: 'proveedor_tecnico', etiqueta: 'Proveedor / Técnico ejecutor', categoria: 'variable', requerido: true, descripcion: 'Empresa o especialista técnico.' },
        { clave: 'numero_ot', etiqueta: 'N° Orden de Trabajo / Informe', categoria: 'variable', requerido: true, descripcion: 'Referencia del servicio técnico.' },
        { clave: 'estado_posterior', etiqueta: 'Estado posterior a mantención', categoria: 'variable', requerido: true, descripcion: 'Operativo / Requiere verificación / Fuera de servicio.' },
        { clave: 'recepcion_conforme', etiqueta: 'Recepción conforme Laboratorio', categoria: 'variable', requerido: true, descripcion: 'Responsable interno que recibe el equipo.' },
        { clave: 'detalle_trabajos', etiqueta: 'Detalle de trabajos y repuestos', categoria: 'manual', requerido: true, descripcion: 'Descripción de limpieza, ajustes y repuestos.' },
        { clave: 'codigo_documental', etiqueta: 'Código E000003 / EPA000018 Rev. 26', categoria: 'intacto', descripcion: 'Encabezado institucional inalterable.' },
      ],
      protegidos: [
        'Encabezado institucional y tabla controlada',
        'Bloque de recepción conforme y firma manual',
      ],
      limitaciones: [
        'Plantilla preliminar E000003 pendiente de validación frente al archivo maestro institucional oficial de ANAM.',
      ],
    },
  ];

  const seeded: DefaultMasterTemplateSeed[] = [];

  for (const def of wordDefinitions) {
    const filePath = resolveConfinedPath(STORAGE_PATHS.plantillasWordDir, def.blueprint.fileName);
    let buf: Buffer;
    if (!fs.existsSync(filePath)) {
      buf = buildInstitutionalDocxBuffer(def.blueprint);
      fs.writeFileSync(filePath, buf);
    } else {
      buf = fs.readFileSync(filePath);
    }

    seeded.push({
      codigo_documental: def.blueprint.codigoDocumental,
      nombre: def.blueprint.nombre,
      formato: 'WORD',
      estado_validacion: def.estadoValidacion,
      hoja_excel: null,
      revision_institucional: def.blueprint.revisionInstitucional,
      fecha_revision: def.blueprint.fechaRevision,
      tipo_documental_codigo: def.tipoCodigo,
      nombre_archivo_maestro: def.blueprint.fileName,
      sha256_maestro: sha256Buffer(buf),
      campos: def.campos,
      elementos_protegidos: def.protegidos,
      limitaciones_conocidas: def.limitaciones,
    });
  }

  // Seed one Excel master template for E000002 (Registro de equipos) in 02_PLANTILLAS/EXCEL/
  const excelFileName = 'E000002_Registro_de_Equipos_Base.xlsx';
  const excelPath = resolveConfinedPath(STORAGE_PATHS.plantillasExcelDir, excelFileName);
  let excelBuf: Buffer;
  if (!fs.existsSync(excelPath)) {
    excelBuf = buildInstitutionalXlsxBuffer({
      codigoDocumental: 'E000002',
      titulo: 'Registro de Equipos (Base SIGED)',
      revision: 'EPA000018 Rev. 26',
      sheetName: 'Registro_Equipo',
      rows: [
        { label: 'Código interno único', valueExpr: '{codigo_interno}' },
        { label: 'Nombre del equipo', valueExpr: '{nombre_equipo}' },
        { label: 'Categoría EPA000018', valueExpr: '{categoria_equipo}' },
        { label: 'Marca / Modelo', valueExpr: '{marca_modelo}' },
        { label: 'Número de serie', valueExpr: '{numero_serie}' },
        { label: 'Área', valueExpr: '{area}' },
        { label: 'Ubicación física', valueExpr: '{ubicacion}' },
        { label: 'Responsable asignado', valueExpr: '{responsable}' },
        { label: 'Estado operativo', valueExpr: '{estado_operativo}' },
        { label: 'Fecha de registro', valueExpr: '{fecha_emision}' },
        { label: 'Observaciones', valueExpr: '{observaciones}' },
      ],
    });
    fs.writeFileSync(excelPath, excelBuf);
  } else {
    excelBuf = fs.readFileSync(excelPath);
  }

  seeded.push({
    codigo_documental: 'E000002',
    nombre: 'Registro de Equipos (Excel Base)',
    formato: 'EXCEL',
    estado_validacion: 'Pendiente de validación',
    hoja_excel: 'Registro_Equipo',
    revision_institucional: 'EPA000018 Rev. 26',
    fecha_revision: '2026-01-01',
    tipo_documental_codigo: 'E000002',
    nombre_archivo_maestro: excelFileName,
    sha256_maestro: sha256Buffer(excelBuf),
    campos: [
      { clave: 'codigo_interno', etiqueta: 'Código interno', categoria: 'automatico', origen_equipo: 'codigo_interno', descripcion: 'Recuperado automáticamente.' },
      { clave: 'nombre_equipo', etiqueta: 'Nombre del equipo', categoria: 'automatico', origen_equipo: 'nombre', descripcion: 'Recuperado automáticamente.' },
      { clave: 'categoria_equipo', etiqueta: 'Categoría EPA000018', categoria: 'automatico', origen_equipo: 'categoria_equipo', descripcion: 'Recuperado automáticamente.' },
      { clave: 'marca_modelo', etiqueta: 'Marca / Modelo', categoria: 'automatico', origen_equipo: 'marca_modelo', descripcion: 'Recuperado automáticamente.' },
      { clave: 'numero_serie', etiqueta: 'Número de serie', categoria: 'automatico', origen_equipo: 'numero_serie', descripcion: 'Recuperado automáticamente.' },
      { clave: 'area', etiqueta: 'Área', categoria: 'automatico', origen_equipo: 'area', descripcion: 'Recuperado automáticamente.' },
      { clave: 'ubicacion', etiqueta: 'Ubicación física', categoria: 'automatico', origen_equipo: 'ubicacion', descripcion: 'Recuperado automáticamente.' },
      { clave: 'responsable', etiqueta: 'Responsable asignado', categoria: 'automatico', origen_equipo: 'responsable', descripcion: 'Recuperado automáticamente.' },
      { clave: 'estado_operativo', etiqueta: 'Estado operativo', categoria: 'automatico', origen_equipo: 'estado_operativo', descripcion: 'Recuperado automáticamente.' },
      { clave: 'fecha_emision', etiqueta: 'Fecha de registro', categoria: 'variable', requerido: true, descripcion: 'Fecha del registro.' },
      { clave: 'observaciones', etiqueta: 'Observaciones', categoria: 'manual', requerido: false, descripcion: 'Notas técnicas adicionales.' },
      { clave: 'codigo_documental', etiqueta: 'Código E000002 / EPA000018 Rev. 26', categoria: 'intacto', descripcion: 'Encabezado institucional inalterable.' },
    ],
    elementos_protegidos: [
      'Estructura de libro Excel, anchos de columna, estilos, bordes y fórmulas originales',
      'Copia maestra inalterable en 02_PLANTILLAS/EXCEL/',
    ],
    limitaciones_conocidas: [
      'Formato preliminar Excel: sustituya por la planilla oficial E000002 de ANAM con marcadores {campo} y marque como Validada antes de emisión oficial.',
    ],
  });

  return seeded;
}

/**
 * Inspects an uploaded .docx buffer to extract {placeholder} tokens without modifying the file.
 */
export function inspectDocxPlaceholders(buffer: Buffer): {
  placeholders: string[];
  hasHeader: boolean;
  hasFooter: boolean;
  warnings: string[];
} {
  const zip = new PizZip(buffer);
  const warnings: string[] = [];
  const docXml = zip.file('word/document.xml')?.asText();
  if (!docXml) {
    throw new Error('El archivo no corresponde a un documento Word (.docx) válido.');
  }

  const hasHeader = Object.keys(zip.files).some((k) => /^word\/header\d+\.xml$/.test(k));
  const hasFooter = Object.keys(zip.files).some((k) => /^word\/footer\d+\.xml$/.test(k));

  const textOnly = docXml.replace(/<[^>]+>/g, '');
  const matches = textOnly.match(/\{[a-zA-Z0-9_]+\}/g) || [];
  const unique = Array.from(new Set(matches.map((m) => m.slice(1, -1))));

  if (unique.length === 0) {
    warnings.push(
      'La plantilla Word no contiene marcadores con formato {campo}. El archivo maestro se conservará intacto, pero requerirá configuración de marcadores antes de autocompletar.'
    );
  }
  warnings.push(
    'Las firmas manuscritas o digitales no se incrustan automáticamente; el estado de firma se controla manualmente en SIGED.'
  );

  return {
    placeholders: unique,
    hasHeader,
    hasFooter,
    warnings,
  };
}

/**
 * Inspects an uploaded .xlsx buffer to extract {placeholder} tokens and sheet names without altering the workbook.
 */
export function inspectXlsxPlaceholders(buffer: Buffer): {
  placeholders: string[];
  sheetNames: string[];
  warnings: string[];
} {
  const zip = new PizZip(buffer);
  const workbookXml = zip.file('xl/workbook.xml')?.asText();
  if (!workbookXml) {
    throw new Error('El archivo no corresponde a un libro Excel (.xlsx) válido.');
  }

  const sheetNames: string[] = [];
  const sheetRegex = /<sheet[^>]*name="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = sheetRegex.exec(workbookXml)) !== null) {
    sheetNames.push(m[1]);
  }

  const found = new Set<string>();
  const sharedStringsXml = zip.file('xl/sharedStrings.xml')?.asText() || '';
  const allXmlTexts = [sharedStringsXml];
  for (const name of Object.keys(zip.files)) {
    if (/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) {
      allXmlTexts.push(zip.file(name)?.asText() || '');
    }
  }

  for (const xml of allXmlTexts) {
    const plain = xml.replace(/<[^>]+>/g, '');
    const tokens = plain.match(/\{[a-zA-Z0-9_]+\}/g) || [];
    for (const t of tokens) {
      found.add(t.slice(1, -1));
    }
  }

  const warnings: string[] = [];
  if (found.size === 0) {
    warnings.push(
      'La planilla Excel no contiene marcadores {campo} configurados. Se conservará intacta en 02_PLANTILLAS/EXCEL/ hasta definir las celdas autorizadas.'
    );
  }
  warnings.push(
    'Las firmas del responsable o revisor se registran manualmente en SIGED y nunca alteran el libro maestro original.'
  );

  return {
    placeholders: Array.from(found),
    sheetNames,
    warnings,
  };
}

/**
 * Generates a filled .docx or .xlsx Buffer from an immutable master template file.
 * Verifies SHA-256 hash of master file before generation and NEVER writes back to the master file.
 */
export function generateDocumentFromMasterTemplate(params: {
  formato?: TemplateFormat;
  masterFileName: string;
  expectedSha256: string;
  data: Record<string, string>;
}): { buffer: Buffer; warnings: string[]; extension: string } {
  const formato: TemplateFormat = params.formato || 'WORD';
  if (formato === 'PDF') {
    throw new Error(
      'Las plantillas PDF de referencia no se modifican ni rellenan automáticamente para preservar íntegramente el diseño oficial.'
    );
  }

  const masterPath = resolveMasterTemplateFilePath(formato, params.masterFileName);
  if (!fs.existsSync(masterPath)) {
    throw new Error('No se encontró la copia maestra inalterada de la plantilla institucional.');
  }

  const masterBuffer = fs.readFileSync(masterPath);
  const actualHash = sha256Buffer(masterBuffer);
  if (actualHash !== params.expectedSha256) {
    throw new Error(
      'Alerta de integridad documental: el hash SHA-256 de la plantilla maestra no coincide con el registro autorizado. Generación bloqueada.'
    );
  }

  if (formato === 'EXCEL') {
    const zip = new PizZip(masterBuffer);
    const inspection = inspectXlsxPlaceholders(masterBuffer);

    const replaceTokensInXml = (xml: string): string => {
      let updated = xml;
      for (const [key, val] of Object.entries(params.data)) {
        const safeVal = escapeXml(val || '');
        updated = updated.split(`{${key}}`).join(safeVal);
      }
      return updated;
    };

    const sharedStrings = zip.file('xl/sharedStrings.xml')?.asText();
    if (sharedStrings) {
      zip.file('xl/sharedStrings.xml', replaceTokensInXml(sharedStrings));
    }
    for (const name of Object.keys(zip.files)) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) {
        const sheetXml = zip.file(name)?.asText();
        if (sheetXml) {
          zip.file(name, replaceTokensInXml(sheetXml));
        }
      }
    }

    const warnings: string[] = [];
    for (const key of Object.keys(params.data)) {
      if (!inspection.placeholders.includes(key)) {
        warnings.push(
          `El campo "${key}" no posee un marcador {${key}} en la planilla Excel original y no fue insertado.`
        );
      }
    }

    return {
      buffer: zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }),
      warnings,
      extension: '.xlsx',
    };
  }

  // WORD (.docx)
  const zip = new PizZip(masterBuffer);
  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    nullGetter: () => '[PENDIENTE]',
  });

  doc.render(params.data);

  const outputBuffer = doc.getZip().generate({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });

  const warnings: string[] = [];
  const inspection = inspectDocxPlaceholders(masterBuffer);
  for (const key of Object.keys(params.data)) {
    if (!inspection.placeholders.includes(key)) {
      warnings.push(
        `El campo "${key}" no posee un marcador autorizado en la plantilla original y no fue insertado para proteger el diseño institucional.`
      );
    }
  }

  return { buffer: outputBuffer, warnings, extension: '.docx' };
}

export function saveMasterTemplateFile(originalName: string, buffer: Buffer): {
  fileName: string;
  formato: TemplateFormat;
  sha256: string;
  placeholders: string[];
  sheetNames: string[];
  hasHeader: boolean;
  hasFooter: boolean;
  warnings: string[];
} {
  ensureStorageDirectories();
  const ext = path.extname(originalName).toLowerCase();

  let formato: TemplateFormat;
  let placeholders: string[] = [];
  let sheetNames: string[] = [];
  let hasHeader = false;
  let hasFooter = false;
  let warnings: string[] = [];

  if (ext === '.docx') {
    formato = 'WORD';
    const inspected = inspectDocxPlaceholders(buffer);
    placeholders = inspected.placeholders;
    hasHeader = inspected.hasHeader;
    hasFooter = inspected.hasFooter;
    warnings = inspected.warnings;
  } else if (ext === '.xlsx') {
    formato = 'EXCEL';
    const inspected = inspectXlsxPlaceholders(buffer);
    placeholders = inspected.placeholders;
    sheetNames = inspected.sheetNames;
    warnings = inspected.warnings;
  } else if (ext === '.pdf') {
    formato = 'PDF';
    warnings = [
      'Archivo PDF registrado como plantilla de referencia oficial (solo descarga/consulta; no se modifica ni autocompleta automáticamente).',
    ];
  } else {
    throw new Error(
      'Formato de plantilla no admitido. Utilice Word (.docx), Excel (.xlsx) o PDF (.pdf de referencia).'
    );
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const cleanBase = path
    .basename(originalName, ext)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .slice(0, 60);
  const fileName = `${stamp}_${cleanBase || 'plantilla'}${ext}`;
  const targetDir = resolveTemplateDirByFormat(formato);
  const targetPath = resolveConfinedPath(targetDir, fileName);
  fs.writeFileSync(targetPath, buffer);

  return {
    fileName,
    formato,
    sha256: sha256Buffer(buffer),
    placeholders,
    sheetNames,
    hasHeader,
    hasFooter,
    warnings,
  };
}
