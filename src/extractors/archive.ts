import JSZip from 'jszip';
import type { DocumentExtractor, ExtractorInput, ExtractorResult } from '../schema.js';
import { createAnchor, createBlock } from '../engine/text.js';

const ARCHIVE_EXTENSIONS = ['zip', 'zipx', 'jar', 'war', 'ear', 'apk', 'cbz'] as const;

const formatBytes = (value: number) => {
  if (value < 1024) {
    return `${value} B`;
  }
  if (value < 1024 * 1024) {
    return `${(value / 1024).toFixed(1)} KB`;
  }
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
};

export const archiveExtractor: DocumentExtractor = {
  id: 'archive',
  extensions: ARCHIVE_EXTENSIONS,
  async extract(input: ExtractorInput): Promise<ExtractorResult> {
    const zip = await JSZip.loadAsync(input.buffer);
    const entries = Object.values(zip.files)
      .filter(file => !file.dir)
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 1000);
    const text = entries
      .map(file => `${file.name}\t${formatBytes((file as any)._data?.uncompressedSize || 0)}`)
      .join('\n');
    const anchor = createAnchor(0, text || '[Archive is empty]', {
      id: 'archive-manifest',
      label: `${input.filename} manifest`,
      source: { path: input.filename },
    });
    const block = createBlock(0, anchor, anchor.text, {
      kind: 'archive-entry',
      label: `${entries.length} entries`,
      metadata: {
        clipped: Object.keys(zip.files).length > entries.length,
      },
    });
    return {
      title: input.filename,
      anchors: [anchor],
      blocks: [block],
      outline: [{
        id: 'archive-outline-1',
        anchorId: anchor.id,
        label: block.label,
        level: 1,
      }],
      warnings: Object.keys(zip.files).length > entries.length
        ? ['Archive manifest was clipped to 1000 entries.']
        : [],
    };
  },
};
