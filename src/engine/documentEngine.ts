import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_RENDERER_DEFINITIONS,
  DEFAULT_SUPPORTED_EXTENSIONS,
  normalizeFileExtension,
} from '@file-viewer/core/headless';
import { DocumentIndexCache } from '../cache/memory.js';
import { getExtractor, listExtractorFormats } from '../extractors/index.js';
import type {
  AnalyzeOptions,
  ContextOptions,
  DocumentBlock,
  DocumentIndex,
  ReadOptions,
  SearchHit,
  SearchOptions,
} from '../schema.js';
import { blocksToOutline, buildChunks, buildProfile, trimLabel } from './text.js';

const DEFAULT_READ_LIMIT = 40;
const DEFAULT_SEARCH_LIMIT = 20;
const DEFAULT_CONTEXT_BEFORE = 2;
const DEFAULT_CONTEXT_AFTER = 4;

const normalizePath = async (filePath: string) => path.resolve(filePath.replace(/^file:\/\//, ''));

const fileExtension = (filePath: string) => normalizeFileExtension(path.extname(filePath).slice(1));

const clampLimit = (value: number | undefined, fallback: number, max = 200) => {
  if (!Number.isFinite(value || Number.NaN)) {
    return fallback;
  }
  return Math.max(1, Math.min(max, Math.floor(value as number)));
};

const makeExcerpt = (text: string, index: number, queryLength: number, contextChars: number) => {
  const start = Math.max(0, index - contextChars);
  const end = Math.min(text.length, index + queryLength + contextChars);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < text.length ? '...' : '';
  return `${prefix}${text.slice(start, end)}${suffix}`;
};

const asSerializableIndex = (index: DocumentIndex) => ({
  profile: index.profile,
  outline: index.outline,
  anchors: index.anchors,
  blocks: index.blocks,
  chunks: index.chunks,
});

export class DocumentEngine {
  private readonly cache = new DocumentIndexCache();

  async analyze(filePath: string, options: AnalyzeOptions = {}) {
    const absolutePath = await normalizePath(filePath);
    if (!options.refresh) {
      const cached = this.cache.getByPath(absolutePath);
      if (cached) {
        return cached;
      }
    }

    const buffer = await fs.readFile(absolutePath);
    const extension = fileExtension(absolutePath);
    const extractor = getExtractor(extension);
    const result = await extractor.extract({
      buffer,
      filePath: absolutePath,
      filename: path.basename(absolutePath),
      extension,
    });
    const chunks = buildChunks(result.anchors, options);
    const profile = buildProfile(absolutePath, buffer, result, chunks);
    const index: DocumentIndex = {
      profile,
      anchors: result.anchors,
      blocks: result.blocks,
      chunks,
      outline: result.outline?.length ? result.outline : blocksToOutline(result.blocks),
    };
    profile.stats.anchors = index.anchors.length;
    profile.stats.blocks = index.blocks.length;
    profile.stats.chunks = index.chunks.length;
    this.cache.set(index);
    return index;
  }

  async resolve(options: { indexId?: string; path?: string }) {
    if (options.indexId) {
      const byId = this.cache.get(options.indexId);
      if (!byId) {
        throw new Error(`Unknown document index: ${options.indexId}`);
      }
      return byId;
    }
    if (options.path) {
      return await this.analyze(options.path);
    }
    throw new Error('Provide indexId or path.');
  }

  async read(options: ReadOptions) {
    const index = await this.resolve(options);
    const limit = clampLimit(options.limit, DEFAULT_READ_LIMIT);

    if (options.blockId) {
      return {
        profile: index.profile,
        blocks: index.blocks.filter(block => block.id === options.blockId),
      };
    }
    if (options.anchorId) {
      return {
        profile: index.profile,
        anchors: index.anchors.filter(anchor => anchor.id === options.anchorId),
        blocks: index.blocks.filter(block => block.anchorId === options.anchorId),
        chunks: index.chunks.filter(chunk => chunk.anchorId === options.anchorId),
      };
    }
    if (options.chunkId) {
      return {
        profile: index.profile,
        chunks: index.chunks.filter(chunk => chunk.id === options.chunkId),
      };
    }
    return {
      profile: index.profile,
      outline: index.outline,
      blocks: index.blocks.slice(0, limit),
      chunks: index.chunks.slice(0, limit),
    };
  }

  async search(options: SearchOptions) {
    const index = await this.resolve(options);
    const limit = clampLimit(options.limit, DEFAULT_SEARCH_LIMIT);
    const contextChars = clampLimit(options.contextChars, 100, 500);
    const needle = options.caseSensitive ? options.query : options.query.toLowerCase();
    const hits: SearchHit[] = [];

    if (!needle.trim()) {
      return { profile: index.profile, hits };
    }

    for (const block of index.blocks) {
      const haystack = options.caseSensitive ? block.text : block.text.toLowerCase();
      let fromIndex = 0;
      while (hits.length < limit) {
        const found = haystack.indexOf(needle, fromIndex);
        if (found === -1) {
          break;
        }
        hits.push({
          blockId: block.id,
          anchorId: block.anchorId,
          score: 1,
          excerpt: makeExcerpt(block.text, found, options.query.length, contextChars),
          source: block.source,
        });
        fromIndex = found + Math.max(1, needle.length);
      }
      if (hits.length >= limit) {
        break;
      }
    }

    return { profile: index.profile, hits };
  }

  async context(options: ContextOptions) {
    const index = await this.resolve(options);
    const before = clampLimit(options.before, DEFAULT_CONTEXT_BEFORE, 20);
    const after = clampLimit(options.after, DEFAULT_CONTEXT_AFTER, 40);
    const limit = clampLimit(options.limit, 1, 10);
    let anchors = options.anchorId
      ? index.anchors.filter(anchor => anchor.id === options.anchorId)
      : [];

    if (!anchors.length && options.query) {
      const searched = await this.search({
        indexId: index.profile.indexId,
        query: options.query,
        limit,
        contextChars: 80,
      });
      anchors = searched.hits
        .map(hit => index.anchors.find(anchor => anchor.id === hit.anchorId))
        .filter(Boolean) as typeof anchors;
    }

    const windows = anchors.slice(0, limit).map(anchor => {
      const blockIndex = index.blocks.findIndex(block => block.anchorId === anchor.id);
      const start = Math.max(0, blockIndex - before);
      const end = Math.min(index.blocks.length, blockIndex + after + 1);
      return {
        anchor,
        blocks: blockIndex === -1 ? [] : index.blocks.slice(start, end),
      };
    });

    return {
      profile: index.profile,
      windows,
    };
  }

  listFormats() {
    const extractors = listExtractorFormats();
    return {
      viewerDefinitions: (DEFAULT_RENDERER_DEFINITIONS as any[]).map(definition => ({
        id: definition.id,
        label: definition.label,
        category: definition.category,
        extensions: definition.extensions,
        capabilities: definition.capabilities,
      })),
      supportedExtensions: DEFAULT_SUPPORTED_EXTENSIONS,
      extractors,
    };
  }

  listIndexes() {
    return this.cache.list().map(index => index.profile);
  }

  resource(indexId: string, section: 'profile' | 'outline' | 'chunks' | 'index') {
    const index = this.cache.get(indexId);
    if (!index) {
      throw new Error(`Unknown document index: ${indexId}`);
    }
    switch (section) {
      case 'profile':
        return index.profile;
      case 'outline':
        return index.outline;
      case 'chunks':
        return index.chunks;
      case 'index':
        return asSerializableIndex(index);
      default:
        return index.profile;
    }
  }

  summaryBlock(block: DocumentBlock) {
    return {
      ...block,
      text: trimLabel(block.text, 240),
    };
  }
}
