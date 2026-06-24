#!/usr/bin/env node
import http from 'node:http';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { DocumentEngine } from './engine/documentEngine.js';
import { jsonContent, resourceText } from './engine/json.js';

export interface CreateServerOptions {
  engine?: DocumentEngine;
}

const sectionSchema = z.enum(['profile', 'outline', 'chunks', 'index']).default('profile');

const analyzeSchema = {
  path: z.string().describe('Local file path to analyze.'),
  refresh: z.boolean().optional().describe('Re-parse even if this path is already cached.'),
  maxTextLength: z.number().int().positive().optional().describe('Maximum text characters per source anchor before chunking.'),
  chunkSize: z.number().int().positive().optional().describe('Target chunk size in characters.'),
  chunkOverlap: z.number().int().min(0).optional().describe('Chunk overlap in characters.'),
};

const readSchema = {
  indexId: z.string().optional().describe('Cached document index id from doc_analyze.'),
  path: z.string().optional().describe('Analyze this path if indexId is not supplied.'),
  anchorId: z.string().optional(),
  blockId: z.string().optional(),
  chunkId: z.string().optional(),
  limit: z.number().int().positive().optional(),
};

const searchSchema = {
  indexId: z.string().optional(),
  path: z.string().optional(),
  query: z.string().min(1),
  limit: z.number().int().positive().optional(),
  contextChars: z.number().int().positive().optional(),
  caseSensitive: z.boolean().optional(),
};

const contextSchema = {
  indexId: z.string().optional(),
  path: z.string().optional(),
  anchorId: z.string().optional(),
  query: z.string().optional(),
  before: z.number().int().min(0).optional(),
  after: z.number().int().min(0).optional(),
  limit: z.number().int().positive().optional(),
};

export const createDocEngineMcpServer = (options: CreateServerOptions = {}) => {
  const engine = options.engine || new DocumentEngine();
  const server = new McpServer({
    name: 'file-ai',
    version: '0.1.1',
  });

  server.registerTool(
    'doc_analyze',
    {
      title: 'Analyze document',
      description: 'Parse a local document into a read-only profile, anchors, outline, blocks, and chunks for agent context.',
      inputSchema: analyzeSchema,
    },
    async args => {
      const index = await engine.analyze(args.path, args);
      return jsonContent({
        profile: index.profile,
        outline: index.outline,
        anchors: index.anchors,
        chunks: index.chunks,
        resources: [
          `doc://${index.profile.indexId}/profile`,
          `doc://${index.profile.indexId}/outline`,
          `doc://${index.profile.indexId}/chunks`,
        ],
      });
    }
  );

  server.registerTool(
    'doc_read',
    {
      title: 'Read document index content',
      description: 'Read blocks, chunks, or anchors from a cached index without inspecting source document internals.',
      inputSchema: readSchema,
    },
    async args => jsonContent(await engine.read(args))
  );

  server.registerTool(
    'doc_search',
    {
      title: 'Search document content',
      description: 'Search document blocks and return excerpts tied to stable anchors.',
      inputSchema: searchSchema,
    },
    async args => jsonContent(await engine.search(args))
  );

  server.registerTool(
    'doc_context',
    {
      title: 'Read contextual document window',
      description: 'Return nearby blocks around an anchor or the first anchors matching a query.',
      inputSchema: contextSchema,
    },
    async args => jsonContent(await engine.context(args))
  );

  server.registerTool(
    'doc_list_formats',
    {
      title: 'List supported formats',
      description: 'List File Viewer core registry formats, supported extensions, renderer capabilities, and File AI extractor coverage.',
      inputSchema: {},
    },
    async () => jsonContent(engine.listFormats())
  );

  server.registerResource(
    'doc-index-resource',
    new ResourceTemplate('doc://{indexId}/{section}', {
      list: () => ({
        resources: engine.listIndexes().flatMap(profile => [
          {
            uri: `doc://${profile.indexId}/profile`,
            name: `${profile.filename} profile`,
            mimeType: 'application/json',
          },
          {
            uri: `doc://${profile.indexId}/outline`,
            name: `${profile.filename} outline`,
            mimeType: 'application/json',
          },
          {
            uri: `doc://${profile.indexId}/chunks`,
            name: `${profile.filename} chunks`,
            mimeType: 'application/json',
          },
        ]),
      }),
    }),
    {
      title: 'Cached document awareness resources',
      description: 'Read profile, outline, chunks, or full index for documents previously analyzed with doc_analyze.',
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      const indexId = String(variables.indexId);
      const section = sectionSchema.parse(String(variables.section || 'profile'));
      return resourceText(uri.toString(), engine.resource(indexId, section));
    }
  );

  return { server, engine };
};

const parseArgs = (argv: string[]) => {
  const result = {
    transport: 'stdio',
    port: 8765,
    host: '127.0.0.1',
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--transport') {
      result.transport = argv[index + 1] || result.transport;
      index += 1;
    } else if (arg === '--port') {
      result.port = Number(argv[index + 1] || result.port);
      index += 1;
    } else if (arg === '--host') {
      result.host = argv[index + 1] || result.host;
      index += 1;
    }
  }
  return result;
};

export const runStdio = async () => {
  const { server } = createDocEngineMcpServer();
  await server.connect(new StdioServerTransport());
};

export const runHttp = async (host: string, port: number) => {
  const { server } = createDocEngineMcpServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  await server.connect(transport);
  const httpServer = http.createServer(async (req, res) => {
    if (req.url !== '/mcp') {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Not found');
      return;
    }
    try {
      await transport.handleRequest(req, res);
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
      }
      res.end(JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
      }));
    }
  });
  await new Promise<void>(resolve => httpServer.listen(port, host, resolve));
  process.stderr.write(`File AI MCP listening at http://${host}:${port}/mcp\n`);
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2));
  if (args.transport === 'http') {
    await runHttp(args.host, args.port);
  } else {
    await runStdio();
  }
}
