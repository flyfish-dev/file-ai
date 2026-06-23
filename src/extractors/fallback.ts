import type { DocumentExtractor, ExtractorInput, ExtractorResult } from '../schema.js';
import { createAnchor, createBlock } from '../engine/text.js';

const printableRatio = (value: string) => {
  if (!value.length) {
    return 0;
  }
  const printable = value.replace(/[\x00-\x08\x0e-\x1f]/g, '').length;
  return printable / value.length;
};

export const fallbackExtractor: DocumentExtractor = {
  id: 'fallback',
  extensions: ['*'],
  async extract(input: ExtractorInput): Promise<ExtractorResult> {
    const sample = input.buffer.subarray(0, 256 * 1024).toString('utf8');
    const text = printableRatio(sample) > 0.82
      ? sample
      : `[${input.filename} is not text-readable by the document engine]`;
    const anchor = createAnchor(0, text, {
      id: 'fallback-1',
      label: input.filename,
      source: { path: input.filename },
    });
    return {
      title: input.filename,
      anchors: [anchor],
      blocks: [createBlock(0, anchor, text, { kind: 'warning' })],
      warnings: ['No dedicated extractor matched this file extension; returned best-effort text only.'],
    };
  },
};
