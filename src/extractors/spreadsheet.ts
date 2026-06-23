import XLSX from 'xlsx';
import type { DocumentExtractor, ExtractorInput, ExtractorResult } from '../schema.js';
import { createAnchor, createBlock, trimLabel } from '../engine/text.js';

const SHEET_ROW_LIMIT = 200;
const SHEET_COL_LIMIT = 30;

const cellText = (value: unknown) => {
  if (value === null || value === undefined) {
    return '';
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return String(value);
};

export const spreadsheetExtractor: DocumentExtractor = {
  id: 'spreadsheet',
  extensions: ['xlsx', 'xltx', 'xlsm', 'xlsb', 'xls', 'xlt', 'xltm', 'csv', 'ods', 'fods', 'numbers'],
  async extract(input: ExtractorInput): Promise<ExtractorResult> {
    const workbook = XLSX.read(input.buffer, {
      type: 'buffer',
      cellDates: true,
      cellStyles: false,
      dense: false,
    });
    const anchors = [];
    const blocks = [];
    const outline = [];
    const warnings: string[] = [];

    for (const sheetName of workbook.SheetNames) {
      const worksheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
        header: 1,
        defval: '',
        blankrows: false,
      });
      const clippedRows = rows.slice(0, SHEET_ROW_LIMIT);
      const textRows = clippedRows.map(row => row.slice(0, SHEET_COL_LIMIT).map(cellText));
      const text = textRows.map(row => row.join('\t')).join('\n');
      const anchor = createAnchor(anchors.length, text || `[${sheetName} is empty]`, {
        id: `sheet-${anchors.length + 1}`,
        type: 'block',
        label: sheetName,
        source: { sheet: sheetName },
      });
      anchors.push(anchor);
      blocks.push(createBlock(blocks.length, anchor, text, {
        kind: 'sheet',
        label: `${sheetName} (${rows.length} rows)`,
        source: { sheet: sheetName },
        metadata: {
          rowCount: rows.length,
          clippedRows: clippedRows.length,
        },
      }));
      outline.push({
        id: `sheet-outline-${outline.length + 1}`,
        anchorId: anchor.id,
        label: sheetName,
        level: 1,
        source: { sheet: sheetName },
      });
      if (rows.length > clippedRows.length) {
        warnings.push(`${sheetName} was clipped to ${SHEET_ROW_LIMIT} rows for MCP context.`);
      }
    }

    return {
      title: workbook.Props?.Title || input.filename,
      anchors,
      blocks,
      outline,
      metadata: {
        sheetNames: workbook.SheetNames,
        props: workbook.Props,
      },
      warnings,
    };
  },
};
