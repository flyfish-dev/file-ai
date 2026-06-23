import crypto from 'node:crypto';
import path from 'node:path';
import {
  DEFAULT_RENDERER_DEFINITIONS,
  buildFileViewerDocumentTextChunks,
  normalizeFileExtension,
} from '@file-viewer/core/headless';
import type { FileViewerAiOptions } from '@file-viewer/core/headless';
import type {
  AnalyzeOptions,
  DocumentAnchor,
  DocumentBlock,
  DocumentChunk,
  DocumentOutlineItem,
  DocumentProfile,
  ExtractorResult,
} from '../schema.js';

export const normalizeWhitespace = (value: string) => value.replace(/\s+/g, ' ').trim();

export const trimLabel = (value: string, max = 96) => {
  const normalized = normalizeWhitespace(value);
  return normalized.length > max ? `${normalized.slice(0, max - 1)}...` : normalized;
};

export const countWords = (value: string) => {
  const cjk = value.match(/[\u3400-\u9fff]/g)?.length || 0;
  const latin = value.match(/[A-Za-z0-9_]+/g)?.length || 0;
  return cjk + latin;
};

export const sha256 = (buffer: Buffer | string) => crypto.createHash('sha256').update(buffer).digest('hex');

export const stableIndexId = (filePath: string, digest: string) => {
  const basename = path.basename(filePath).replace(/[^A-Za-z0-9_.-]+/g, '-').slice(0, 80);
  return `${basename}-${digest.slice(0, 16)}`;
};

export const findFormatDefinition = (extension: string) => {
  const normalized = normalizeFileExtension(extension);
  return (DEFAULT_RENDERER_DEFINITIONS as any[]).find(definition =>
    definition.extensions.some((item: string) => normalizeFileExtension(item) === normalized)
  );
};

export const createAnchor = (
  index: number,
  text: string,
  patch: Partial<DocumentAnchor> = {}
): DocumentAnchor => ({
  id: patch.id || `anchor-${index + 1}`,
  index,
  line: patch.line ?? index + 1,
  type: patch.type || 'block',
  label: patch.label || trimLabel(text),
  text,
  page: patch.page,
  top: patch.top ?? index,
  left: patch.left ?? 0,
  width: patch.width ?? 0,
  height: patch.height ?? 0,
  source: patch.source,
});

export const createBlock = (
  index: number,
  anchor: DocumentAnchor,
  text: string,
  patch: Partial<DocumentBlock> = {}
): DocumentBlock => ({
  id: patch.id || `block-${index + 1}`,
  anchorId: patch.anchorId || anchor.id,
  kind: patch.kind || 'text',
  text,
  label: patch.label || anchor.label,
  level: patch.level,
  source: patch.source || anchor.source,
  metadata: patch.metadata,
});

export const buildChunks = (
  anchors: DocumentAnchor[],
  options: AnalyzeOptions = {}
): DocumentChunk[] => {
  const aiOptions: FileViewerAiOptions = {
    enabled: true,
    collectText: true,
    maxTextLength: options.maxTextLength,
    chunkSize: options.chunkSize,
    chunkOverlap: options.chunkOverlap,
  };
  return buildFileViewerDocumentTextChunks(anchors as any, aiOptions).map((chunk: any) => ({
    id: chunk.id,
    text: chunk.text,
    anchorId: chunk.anchor.id,
    startLine: chunk.startLine,
    endLine: chunk.endLine,
    source: (chunk.anchor as DocumentAnchor).source,
  }));
};

export const buildProfile = (
  filePath: string,
  buffer: Buffer,
  result: ExtractorResult,
  chunks: DocumentChunk[]
): DocumentProfile => {
  const extension = normalizeFileExtension(path.extname(filePath).slice(1));
  const digest = sha256(buffer);
  const definition = findFormatDefinition(extension);
  const text = result.blocks.map(block => block.text).join('\n');

  return {
    indexId: stableIndexId(filePath, digest),
    path: filePath,
    filename: path.basename(filePath),
    extension,
    size: buffer.byteLength,
    sha256: digest,
    title: result.title || path.basename(filePath),
    createdAt: new Date().toISOString(),
    format: {
      id: definition?.id || 'unknown',
      label: definition?.label || extension.toUpperCase() || 'Unknown',
      category: definition?.category || 'fallback',
      known: !!definition,
    },
    stats: {
      anchors: result.anchors.length,
      blocks: result.blocks.length,
      chunks: chunks.length,
      characters: text.length,
      words: countWords(text),
    },
    warnings: result.warnings || [],
  };
};

export const blocksToOutline = (blocks: DocumentBlock[]): DocumentOutlineItem[] =>
  blocks
    .filter(block => block.kind === 'heading' || block.kind === 'sheet' || block.kind === 'slide' || block.kind === 'page')
    .map((block, index) => ({
      id: `outline-${index + 1}`,
      anchorId: block.anchorId,
      label: block.label,
      level: block.level || 1,
      source: block.source,
    }));
