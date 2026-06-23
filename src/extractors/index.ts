import type { DocumentExtractor } from '../schema.js';
import { archiveExtractor } from './archive.js';
import { docxExtractor } from './docx.js';
import { emailExtractor } from './email.js';
import { fallbackExtractor } from './fallback.js';
import { pdfExtractor } from './pdf.js';
import { plainTextExtractor } from './plainText.js';
import { pptxExtractor } from './pptx.js';
import { spreadsheetExtractor } from './spreadsheet.js';

export const extractors: DocumentExtractor[] = [
  plainTextExtractor,
  pdfExtractor,
  docxExtractor,
  spreadsheetExtractor,
  pptxExtractor,
  emailExtractor,
  archiveExtractor,
  fallbackExtractor,
];

export const getExtractor = (extension: string) => {
  const normalized = extension.toLowerCase();
  return extractors.find(extractor => extractor.extensions.includes(normalized)) || fallbackExtractor;
};

export const listExtractorFormats = () => extractors
  .filter(extractor => extractor.id !== 'fallback')
  .flatMap(extractor => extractor.extensions.map(extension => ({
    extractor: extractor.id,
    extension,
  })));
