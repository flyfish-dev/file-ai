import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';
import type { DocumentExtractor, ExtractorInput, ExtractorResult } from '../schema.js';
import { createAnchor, createBlock, normalizeWhitespace, trimLabel } from '../engine/text.js';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  textNodeName: '#text',
});

const collectText = (value: unknown, output: string[] = []) => {
  if (!value || typeof value !== 'object') {
    return output;
  }
  if (Array.isArray(value)) {
    value.forEach(item => collectText(item, output));
    return output;
  }
  const node = value as Record<string, any>;
  const text = node['a:t'];
  if (typeof text === 'string') {
    output.push(text);
  } else if (text && typeof text === 'object' && typeof text['#text'] === 'string') {
    output.push(text['#text']);
  }
  Object.values(node).forEach(item => collectText(item, output));
  return output;
};

const slideNumber = (name: string) => Number(/slide(\d+)\.xml$/.exec(name)?.[1] || '0');

export const pptxExtractor: DocumentExtractor = {
  id: 'pptx',
  extensions: ['pptx', 'pptm', 'potx', 'potm', 'ppsx', 'ppsm'],
  async extract(input: ExtractorInput): Promise<ExtractorResult> {
    const zip = await JSZip.loadAsync(input.buffer);
    const slideFiles = Object.keys(zip.files)
      .filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
      .sort((a, b) => slideNumber(a) - slideNumber(b));
    const anchors = [];
    const blocks = [];
    const outline = [];

    for (const slideFile of slideFiles) {
      const slide = slideNumber(slideFile);
      const xml = await zip.file(slideFile)?.async('text');
      if (!xml) {
        continue;
      }
      const parsed = parser.parse(xml);
      const lines = collectText(parsed)
        .map(item => normalizeWhitespace(item))
        .filter(Boolean);
      const text = lines.join('\n') || `[Slide ${slide} has no extractable text]`;
      const label = lines[0] ? trimLabel(lines[0], 80) : `Slide ${slide}`;
      const anchor = createAnchor(anchors.length, text, {
        id: `slide-${slide}`,
        type: 'block',
        label,
        source: { slide, path: slideFile },
      });
      anchors.push(anchor);
      blocks.push(createBlock(blocks.length, anchor, text, {
        kind: 'slide',
        label,
        source: { slide, path: slideFile },
      }));
      outline.push({
        id: `slide-outline-${outline.length + 1}`,
        anchorId: anchor.id,
        label,
        level: 1,
        source: { slide },
      });
    }

    return {
      title: blocks[0]?.label || input.filename,
      anchors,
      blocks,
      outline,
      warnings: slideFiles.length === 0 ? ['No slides were found in the presentation package.'] : [],
    };
  },
};
