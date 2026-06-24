import {
  DEFAULT_RENDERER_DEFINITIONS,
  DEFAULT_SUPPORTED_EXTENSIONS,
  createRendererRegistry,
  normalizeFileExtension,
} from '@file-viewer/core/headless';
import { extractors } from '../extractors/index.js';
import type { DocumentExtractor } from '../schema.js';

type RendererDefinition = (typeof DEFAULT_RENDERER_DEFINITIONS)[number];

export interface FileViewerFormatInfo {
  id: string;
  label: string;
  category: string;
  known: boolean;
  source: 'file-viewer-core';
  extensions: readonly string[];
  capabilities: Record<string, unknown>;
  supportedExtensionCount: number;
}

export interface ExtractionCoverage {
  extractor: string;
  mode: 'structured' | 'text' | 'manifest' | 'metadata' | 'best-effort';
  structured: boolean;
  note: string;
}

const rendererRegistry = createRendererRegistry(DEFAULT_RENDERER_DEFINITIONS);

const serializeDefinition = (definition: RendererDefinition) => ({
  id: definition.id,
  label: definition.label,
  category: definition.category,
  extensions: [...definition.extensions].sort(),
  capabilities: definition.capabilities as Record<string, unknown>,
});

export const FILE_VIEWER_SUPPORTED_EXTENSION_COUNT = DEFAULT_SUPPORTED_EXTENSIONS.length;

export const resolveFileViewerFormat = (extension: string): FileViewerFormatInfo => {
  const normalized = normalizeFileExtension(extension);
  const definition = rendererRegistry.getByExtension(normalized);
  if (!definition) {
    return {
      id: 'unknown',
      label: normalized ? normalized.toUpperCase() : 'Unknown',
      category: 'unknown',
      known: false,
      source: 'file-viewer-core',
      extensions: normalized ? [normalized] : [],
      capabilities: {},
      supportedExtensionCount: FILE_VIEWER_SUPPORTED_EXTENSION_COUNT,
    };
  }

  return {
    id: definition.id,
    label: definition.label,
    category: definition.category,
    known: true,
    source: 'file-viewer-core',
    extensions: definition.extensions,
    capabilities: definition.capabilities as Record<string, unknown>,
    supportedExtensionCount: FILE_VIEWER_SUPPORTED_EXTENSION_COUNT,
  };
};

export const resolveExtractionCoverage = (
  extension: string,
  extractor: DocumentExtractor
): ExtractionCoverage => {
  const normalized = normalizeFileExtension(extension);
  if (extractor.id === 'fallback') {
    const format = resolveFileViewerFormat(normalized);
    return {
      extractor: extractor.id,
      mode: format.known ? 'metadata' : 'best-effort',
      structured: false,
      note: format.known
        ? `Recognized by File Viewer as ${format.label}; File AI does not yet expose a structured text extractor for this renderer-only format.`
        : 'Extension is not registered by File Viewer; File AI returned best-effort text only.',
    };
  }

  if (extractor.id === 'plain-text') {
    return {
      extractor: extractor.id,
      mode: 'text',
      structured: true,
      note: 'Text-like format recognized by File Viewer and indexed directly.',
    };
  }

  if (extractor.id === 'archive') {
    return {
      extractor: extractor.id,
      mode: 'manifest',
      structured: true,
      note: 'Archive format recognized by File Viewer; File AI indexes a safe manifest instead of extracting entries.',
    };
  }

  return {
    extractor: extractor.id,
    mode: 'structured',
    structured: true,
    note: 'Structured document extractor is available for File AI content awareness.',
  };
};

export const listFileViewerFormats = () => {
  const definitions = (DEFAULT_RENDERER_DEFINITIONS as readonly RendererDefinition[]).map(serializeDefinition);
  const byExtension = Object.fromEntries(
    DEFAULT_SUPPORTED_EXTENSIONS.map((extension: string) => {
      const definition = rendererRegistry.getByExtension(extension);
      return [extension, definition ? definition.id : 'unknown'];
    })
  );
  const extractorCoverage = extractors
    .filter(extractor => extractor.id !== 'fallback')
    .map(extractor => ({
      extractor: extractor.id,
      extensions: [...extractor.extensions].sort(),
    }));

  return {
    source: '@file-viewer/core/headless',
    supportedExtensionCount: FILE_VIEWER_SUPPORTED_EXTENSION_COUNT,
    rendererDefinitionCount: definitions.length,
    supportedExtensions: DEFAULT_SUPPORTED_EXTENSIONS,
    rendererDefinitions: definitions,
    byExtension,
    extractorCoverage,
  };
};
