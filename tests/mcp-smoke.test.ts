import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDocEngineMcpServer } from '../src/server.js';

let tempDir = '';

beforeEach(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flyfish-doc-engine-mcp-'));
});

afterEach(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

const parseTextResult = (result: any) => JSON.parse(result.content[0].text);

describe('MCP server smoke', () => {
  it('runs doc_analyze -> doc_search -> doc_context over MCP', async () => {
    const file = path.join(tempDir, 'notes.txt');
    await fs.writeFile(file, 'Alpha section\n\nThe quick document engine returns anchors.\n\nBeta section');

    const { server } = createDocEngineMcpServer();
    const client = new Client({ name: 'smoke-client', version: '0.1.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const tools = await client.listTools();
    expect(tools.tools.map(tool => tool.name)).toContain('doc_analyze');

    const formats = parseTextResult(await client.callTool({
      name: 'doc_list_formats',
      arguments: {},
    }));
    expect(formats.supportedExtensionCount).toBeGreaterThanOrEqual(206);
    expect(formats.byExtension.pdf).toBe('pdf');

    const analyze = parseTextResult(await client.callTool({
      name: 'doc_analyze',
      arguments: { path: file },
    }));
    expect(analyze.profile.indexId).toBeTruthy();

    const search = parseTextResult(await client.callTool({
      name: 'doc_search',
      arguments: { indexId: analyze.profile.indexId, query: 'anchors' },
    }));
    expect(search.hits[0].anchorId).toBeTruthy();

    const context = parseTextResult(await client.callTool({
      name: 'doc_context',
      arguments: { indexId: analyze.profile.indexId, anchorId: search.hits[0].anchorId },
    }));
    expect(context.windows[0].blocks.map((block: any) => block.text).join('\n')).toContain('document engine');

    const resource = await client.readResource({
      uri: `doc://${analyze.profile.indexId}/profile`,
    });
    const resourceContent = resource.contents[0] as { text: string };
    expect(JSON.parse(resourceContent.text).filename).toBe('notes.txt');

    await client.close();
    await server.close();
  });
});
