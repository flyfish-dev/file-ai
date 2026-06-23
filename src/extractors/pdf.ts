import type { DocumentExtractor, ExtractorInput, ExtractorResult } from '../schema.js';
import { blocksToOutline, createAnchor, createBlock, trimLabel } from '../engine/text.js';

export const pdfExtractor: DocumentExtractor = {
  id: 'pdf',
  extensions: ['pdf'],
  async extract(input: ExtractorInput): Promise<ExtractorResult> {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(input.buffer),
      disableFontFace: true,
      useWorkerFetch: false,
    } as any);
    const pdf = await loadingTask.promise;
    const metadata = await pdf.getMetadata().catch(() => null as any);
    const outline = await pdf.getOutline().catch(() => null);
    const anchors: import('../schema.js').DocumentAnchor[] = [];
    const blocks: import('../schema.js').DocumentBlock[] = [];

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .map(item => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      const pageText = text || `[Page ${pageNumber} has no extractable text]`;
      const anchor = createAnchor(anchors.length, pageText, {
        id: `pdf-page-${pageNumber}`,
        type: 'page',
        page: pageNumber,
        label: `Page ${pageNumber}: ${trimLabel(pageText, 72)}`,
        source: { page: pageNumber },
      });
      anchors.push(anchor);
      blocks.push(createBlock(blocks.length, anchor, pageText, {
        kind: 'page',
        label: `Page ${pageNumber}`,
        source: { page: pageNumber },
      }));
    }

    const outlineItems = Array.isArray(outline)
      ? outline.slice(0, 200).map((item: any, index: number) => ({
        id: `pdf-outline-${index + 1}`,
        anchorId: anchors[Math.min(index, Math.max(0, anchors.length - 1))]?.id || 'pdf-page-1',
        label: item.title || `Outline ${index + 1}`,
        level: 1,
      }))
      : blocksToOutline(blocks);

    await loadingTask.destroy().catch(() => undefined);

    return {
      title: metadata?.info?.Title || input.filename,
      anchors,
      blocks,
      outline: outlineItems,
      metadata: metadata?.info,
      warnings: anchors.some(anchor => anchor.text.includes('no extractable text'))
        ? ['Some PDF pages contain no extractable text. They may be scanned images.']
        : [],
    };
  },
};
