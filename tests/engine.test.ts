import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import XLSX from 'xlsx';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DocumentEngine } from '../src/engine/documentEngine.js';

let tempDir = '';

const writeFile = async (name: string, data: string | Buffer) => {
  const filePath = path.join(tempDir, name);
  await fs.writeFile(filePath, data);
  return filePath;
};

const createPptx = async () => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  zip.file('ppt/slides/slide1.xml', `
    <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Quarterly Roadmap</a:t></a:r></a:p><a:p><a:r><a:t>Launch document engine</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>
    </p:sld>
  `);
  return await zip.generateAsync({ type: 'nodebuffer' });
};

const createZip = async () => {
  const zip = new JSZip();
  zip.file('docs/readme.md', '# Nested Readme\nhello');
  zip.file('assets/spec.json', '{"ok":true}');
  return await zip.generateAsync({ type: 'nodebuffer' });
};

const createXlsx = () => {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Name', 'Status'],
    ['Document engine', 'Ready'],
    ['Windows previewer', 'Planned'],
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, 'Plan');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
};

const createPdf = () => {
  const objects: string[] = [];
  const add = (body: string) => {
    objects.push(`${objects.length + 1} 0 obj\n${body}\nendobj\n`);
  };
  const stream = 'BT /F1 24 Tf 100 700 Td (Hello PDF Engine) Tj ET';
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += object;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index <= objects.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf);
};

beforeEach(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flyfish-doc-engine-'));
});

afterEach(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

describe('DocumentEngine', () => {
  it('lists File Viewer core format registry with 206 supported extensions', () => {
    const engine = new DocumentEngine();
    const formats = engine.listFormats();
    expect(formats.source).toBe('@file-viewer/core/headless');
    expect(formats.supportedExtensionCount).toBeGreaterThanOrEqual(206);
    expect(formats.supportedExtensions).toContain('dwg');
    expect(formats.supportedExtensions).toContain('xmind');
    expect(formats.supportedExtensions).toContain('webarchive');
    expect(formats.byExtension.docx).toBe('office-word-openxml');
    expect(formats.byExtension.dwg).toBe('cad');
  });

  it('analyzes markdown into headings, chunks, and search hits', async () => {
    const file = await writeFile('plan.md', '# Product Plan\n\nThe document engine indexes anchors.\n\n## Scope\n\nRead-only context.');
    const engine = new DocumentEngine();
    const index = await engine.analyze(file, { chunkSize: 80 });
    expect(index.profile.format.known).toBe(true);
    expect(index.profile.format.source).toBe('file-viewer-core');
    expect(index.profile.extraction.extractor).toBe('plain-text');
    expect(index.outline[0].label).toBe('Product Plan');
    expect(index.chunks.length).toBeGreaterThan(0);
    const search = await engine.search({ indexId: index.profile.indexId, query: 'anchors' });
    expect(search.hits[0].anchorId).toBeTruthy();
  });

  it('recognizes renderer-only File Viewer formats even without structured text extraction', async () => {
    const file = await writeFile('floorplan.dwg', 'DWG placeholder bytes for format recognition');
    const engine = new DocumentEngine();
    const index = await engine.analyze(file);
    expect(index.profile.format.known).toBe(true);
    expect(index.profile.format.id).toBe('cad');
    expect(index.profile.format.supportedExtensionCount).toBeGreaterThanOrEqual(206);
    expect(index.profile.extraction.extractor).toBe('fallback');
    expect(index.profile.extraction.structured).toBe(false);
    expect(index.profile.warnings.join('\n')).toContain('Recognized by File Viewer as CAD');
  });

  it('extracts spreadsheet sheet context', async () => {
    const file = await writeFile('plan.xlsx', createXlsx());
    const engine = new DocumentEngine();
    const index = await engine.analyze(file);
    expect(index.outline[0].label).toBe('Plan');
    expect(index.blocks[0].text).toContain('Document engine');
  });

  it('extracts pptx slide context', async () => {
    const file = await writeFile('roadmap.pptx', await createPptx());
    const engine = new DocumentEngine();
    const index = await engine.analyze(file);
    expect(index.blocks[0].label).toBe('Quarterly Roadmap');
    expect(index.blocks[0].text).toContain('Launch document engine');
  });

  it('extracts email body and attachments', async () => {
    const file = await writeFile('message.eml', [
      'From: Alice <alice@example.com>',
      'To: Bob <bob@example.com>',
      'Subject: Engine Notes',
      '',
      'Please review the MCP anchors.',
    ].join('\n'));
    const engine = new DocumentEngine();
    const index = await engine.analyze(file);
    expect(index.profile.title).toBe('Engine Notes');
    expect(index.blocks[0].text).toContain('MCP anchors');
  });

  it('extracts archive manifests', async () => {
    const file = await writeFile('bundle.zip', await createZip());
    const engine = new DocumentEngine();
    const index = await engine.analyze(file);
    expect(index.blocks[0].text).toContain('docs/readme.md');
    expect(index.blocks[0].text).toContain('assets/spec.json');
  });

  it('extracts PDF page text when PDF text is available', async () => {
    const file = await writeFile('sample.pdf', createPdf());
    const engine = new DocumentEngine();
    const index = await engine.analyze(file);
    expect(index.blocks[0].text).toContain('Hello PDF Engine');
    expect(index.blocks[0].source?.page).toBe(1);
  });
});
