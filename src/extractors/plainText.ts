import type { DocumentExtractor, ExtractorInput, ExtractorResult } from '../schema.js';
import { blocksToOutline, createAnchor, createBlock, normalizeWhitespace } from '../engine/text.js';

const TEXT_EXTENSIONS = [
  'txt', 'md', 'markdown', 'json', 'jsonc', 'json5', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx',
  'css', 'html', 'htm', 'xml', 'yaml', 'yml', 'toml', 'ini', 'log', 'sh', 'bash', 'sql',
  'py', 'java', 'go', 'rs', 'php', 'c', 'cpp', 'cc', 'h', 'hpp', 'cs', 'diff', 'patch',
  'csv',
] as const;

const decodeText = (buffer: Buffer) => {
  if (buffer.includes(0)) {
    return buffer.toString('utf16le').replace(/\u0000/g, '');
  }
  return buffer.toString('utf8');
};

const splitParagraphs = (text: string) => {
  const normalized = text.replace(/\r\n?/g, '\n');
  const paragraphs = normalized.split(/\n{2,}/).map(item => item.trim()).filter(Boolean);
  if (paragraphs.length > 1) {
    return paragraphs;
  }
  return normalized.split('\n').map(item => item.trim()).filter(Boolean);
};

const detectHeading = (text: string) => {
  const markdown = /^(#{1,6})\s+(.+)$/.exec(text);
  if (markdown) {
    return { level: markdown[1].length, label: markdown[2].trim() };
  }
  const numbered = /^(\d+(?:\.\d+){0,5})[.)]?\s+(.{2,120})$/.exec(text);
  if (numbered) {
    return { level: Math.min(6, numbered[1].split('.').length), label: normalizeWhitespace(text) };
  }
  return null;
};

export const extractPlainText = async (input: ExtractorInput): Promise<ExtractorResult> => {
  const text = decodeText(input.buffer);
  const sections = splitParagraphs(text);
  const anchors = sections.map((section, index) => {
    const heading = detectHeading(section);
    return createAnchor(index, section, {
      id: `text-${index + 1}`,
      type: heading ? 'block' : 'line',
      label: heading?.label,
      source: { path: input.filename },
    });
  });
  const blocks = anchors.map((anchor, index) => {
    const heading = detectHeading(anchor.text);
    return createBlock(index, anchor, anchor.text, {
      kind: heading ? 'heading' : 'text',
      level: heading?.level,
      label: heading?.label,
    });
  });

  return {
    title: blocks.find(block => block.kind === 'heading')?.label || input.filename,
    anchors,
    blocks,
    outline: blocksToOutline(blocks),
  };
};

export const plainTextExtractor: DocumentExtractor = {
  id: 'plain-text',
  extensions: TEXT_EXTENSIONS,
  extract: extractPlainText,
};
