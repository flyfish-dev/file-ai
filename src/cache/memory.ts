import type { DocumentIndex } from '../schema.js';

export class DocumentIndexCache {
  private readonly byId = new Map<string, DocumentIndex>();
  private readonly pathToId = new Map<string, string>();

  get(indexId: string) {
    return this.byId.get(indexId) || null;
  }

  getByPath(filePath: string) {
    const indexId = this.pathToId.get(filePath);
    return indexId ? this.get(indexId) : null;
  }

  set(index: DocumentIndex) {
    this.byId.set(index.profile.indexId, index);
    this.pathToId.set(index.profile.path, index.profile.indexId);
    return index;
  }

  list() {
    return Array.from(this.byId.values());
  }

  clear() {
    this.byId.clear();
    this.pathToId.clear();
  }
}
