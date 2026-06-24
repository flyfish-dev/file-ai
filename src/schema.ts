export type DocumentBlockKind =
  | 'text'
  | 'heading'
  | 'table'
  | 'sheet'
  | 'slide'
  | 'page'
  | 'email'
  | 'attachment'
  | 'archive-entry'
  | 'metadata'
  | 'warning';

export interface DocumentSourceRef {
  page?: number;
  slide?: number;
  sheet?: string;
  row?: number;
  column?: number;
  path?: string;
}

export interface DocumentAnchor {
  id: string;
  index: number;
  line: number;
  type: 'page' | 'line' | 'block';
  label: string;
  text: string;
  page?: number;
  top: number;
  left: number;
  width: number;
  height: number;
  source?: DocumentSourceRef;
}

export interface DocumentBlock {
  id: string;
  anchorId: string;
  kind: DocumentBlockKind;
  text: string;
  label: string;
  level?: number;
  source?: DocumentSourceRef;
  metadata?: Record<string, unknown>;
}

export interface DocumentChunk {
  id: string;
  text: string;
  anchorId: string;
  startLine: number;
  endLine: number;
  source?: DocumentSourceRef;
}

export interface DocumentOutlineItem {
  id: string;
  anchorId: string;
  label: string;
  level: number;
  source?: DocumentSourceRef;
}

export interface DocumentProfile {
  indexId: string;
  path: string;
  filename: string;
  extension: string;
  size: number;
  sha256: string;
  title: string;
  createdAt: string;
  format: {
    id: string;
    label: string;
    category: string;
    known: boolean;
    source?: string;
    extensions?: readonly string[];
    capabilities?: Record<string, unknown>;
    supportedExtensionCount?: number;
  };
  extraction: {
    extractor: string;
    mode: string;
    structured: boolean;
    note: string;
  };
  stats: {
    anchors: number;
    blocks: number;
    chunks: number;
    characters: number;
    words: number;
  };
  warnings: string[];
}

export interface DocumentIndex {
  profile: DocumentProfile;
  outline: DocumentOutlineItem[];
  anchors: DocumentAnchor[];
  blocks: DocumentBlock[];
  chunks: DocumentChunk[];
}

export interface ExtractorInput {
  buffer: Buffer;
  filePath: string;
  filename: string;
  extension: string;
}

export interface ExtractorResult {
  title?: string;
  anchors: DocumentAnchor[];
  blocks: DocumentBlock[];
  outline?: DocumentOutlineItem[];
  warnings?: string[];
  metadata?: Record<string, unknown>;
}

export interface AnalyzeOptions {
  maxTextLength?: number;
  chunkSize?: number;
  chunkOverlap?: number;
  refresh?: boolean;
}

export interface ReadOptions {
  indexId?: string;
  path?: string;
  anchorId?: string;
  blockId?: string;
  chunkId?: string;
  limit?: number;
}

export interface SearchOptions {
  indexId?: string;
  path?: string;
  query: string;
  limit?: number;
  contextChars?: number;
  caseSensitive?: boolean;
}

export interface ContextOptions {
  indexId?: string;
  path?: string;
  anchorId?: string;
  query?: string;
  before?: number;
  after?: number;
  limit?: number;
}

export interface SearchHit {
  blockId: string;
  anchorId: string;
  score: number;
  excerpt: string;
  source?: DocumentSourceRef;
}

export interface DocumentExtractor {
  id: string;
  extensions: readonly string[];
  extract(input: ExtractorInput): Promise<ExtractorResult>;
}
