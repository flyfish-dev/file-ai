import JSZip from 'jszip';
import mammoth from 'mammoth';
import { XMLParser } from 'fast-xml-parser';
import type { DocumentExtractor, ExtractorInput, ExtractorResult } from '../schema.js';
import { blocksToOutline, createAnchor, createBlock, normalizeWhitespace } from '../engine/text.js';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  textNodeName: '#text',
});

const asArray = <T>(value: T | T[] | undefined): T[] => {
  if (!value) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
};

const walk = (value: unknown, visit: (node: Record<string, any>) => void) => {
  if (!value || typeof value !== 'object') {
    return;
  }
  if (Array.isArray(value)) {
    value.forEach(item => walk(item, visit));
    return;
  }
  const node = value as Record<string, any>;
  visit(node);
  Object.values(node).forEach(item => walk(item, visit));
};

const collectHeadings = async (buffer: Buffer) => {
  const headings: Array<{ text: string; level: number }> = [];
  try {
    const zip = await JSZip.loadAsync(buffer);
    const documentXml = await zip.file('word/document.xml')?.async('text');
    if (!documentXml) {
      return headings;
    }
    const parsed = parser.parse(documentXml);
    const paragraphs = asArray(parsed?.['w:document']?.['w:body']?.['w:p']);
    paragraphs.forEach((paragraph: any) => {
      const style = paragraph?.['w:pPr']?.['w:pStyle']?.['w:val'] || '';
      if (!/^Heading/i.test(style)) {
        return;
      }
      const parts: string[] = [];
      walk(paragraph, node => {
        const text = node['w:t'];
        if (typeof text === 'string') {
          parts.push(text);
        } else if (text && typeof text === 'object' && typeof text['#text'] === 'string') {
          parts.push(text['#text']);
        }
      });
      const normalized = normalizeWhitespace(parts.join(''));
      if (normalized) {
        const level = Number(style.replace(/\D+/g, '')) || 1;
        headings.push({ text: normalized, level: Math.min(6, level) });
      }
    });
  } catch {
    return headings;
  }
  return headings;
};

export const docxExtractor: DocumentExtractor = {
  id: 'docx',
  extensions: ['docx', 'docm', 'dotx', 'dotm'],
  async extract(input: ExtractorInput): Promise<ExtractorResult> {
    const [raw, headings] = await Promise.all([
      mammoth.extractRawText({ buffer: input.buffer }),
      collectHeadings(input.buffer),
    ]);
    const sections = raw.value
      .replace(/\r\n?/g, '\n')
      .split(/\n{2,}/)
      .map(item => item.trim())
      .filter(Boolean);
    const anchors = sections.map((section, index) => createAnchor(index, section, {
      id: `docx-${index + 1}`,
      type: 'block',
      source: { path: 'word/document.xml' },
    }));
    const headingTexts = new Map(headings.map(item => [item.text, item.level]));
    const blocks = anchors.map((anchor, index) => {
      const level = headingTexts.get(normalizeWhitespace(anchor.text));
      return createBlock(index, anchor, anchor.text, {
        kind: level ? 'heading' : 'text',
        level,
      });
    });

    return {
      title: headings[0]?.text || input.filename,
      anchors,
      blocks,
      outline: blocksToOutline(blocks),
      warnings: raw.messages.map(message => message.message),
    };
  },
};
