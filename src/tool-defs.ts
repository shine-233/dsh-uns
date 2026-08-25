import type {
  UnsAdapter,
  UnsBrowseOptions,
  UnsWriteEntry,
} from './types.js'

export interface ToolDefinitionLike {
  name: string
  description: string
  parameters: Record<string, unknown>
  output: unknown
  execute(args: Record<string, unknown>): Promise<unknown>
}

export type DefineToolFn = <T extends ToolDefinitionLike>(definition: T) => T

const pathParam = {
  type: 'string' as const,
  description: 'UNS path; supOS uses /-separated tree paths, UMH uses umh.v1.* topics (prefix optional)',
}

function textOutput() {
  return { schema: { type: 'string' }, render: (_args: unknown, value: string) => [{ type: 'text', text: value }] }
}

export function buildTools(adapter: UnsAdapter, defineTool: DefineToolFn): ToolDefinitionLike[] {
  const tools = [
    defineTool({
      name: 'uns_browse',
      description:
        'Browse the industrial Unified Namespace. mode=search (keyword), mode=children (direct children of a node; supOS parent is node id or empty for roots), mode=tree (full hierarchy; UMH rebuilds ISA-95 location chain from topics).',
      parameters: {
        prefix: { type: 'string', description: 'Keyword/prefix filter (search mode).' },
        parent: { type: 'string', description: 'Parent node id (supOS) or topic path (UMH) for children mode.' },
        mode: { type: 'string', description: 'search | children | tree; defaults to search.' },
        limit: { type: 'number', description: 'Max entries per level; defaults to 50.' },
        maxDepth: { type: 'number', description: 'Tree mode only: hierarchy depth cap; defaults to 4.' },
      },
      output: textOutput(),
      async execute(args) {
        const options: UnsBrowseOptions = {
          limit: typeof args.limit === 'number' ? args.limit : 50,
          mode: (args.mode as UnsBrowseOptions['mode']) ?? 'search',
          prefix: args.prefix as string | undefined,
          parent: args.parent as string | undefined,
          maxDepth: typeof args.maxDepth === 'number' ? args.maxDepth : 4,
        }
        if (options.mode === 'children') {
          const nodes = await adapter.browseChildren(options.parent, options.limit)
          return JSON.stringify(nodes, null, 2)
        }
        if (options.mode === 'tree') {
          const nodes = await adapter.browseTree(options.maxDepth ?? 4, Math.max(options.limit * 10, 200))
          return JSON.stringify(nodes, null, 2)
        }
        const nodes = await adapter.browse(options.prefix, options.limit)
        return JSON.stringify(nodes, null, 2)
      },
    }),
    defineTool({
      name: 'uns_read',
      description: 'Read the latest value of one or more UNS tags/topics.',
      parameters: {
        paths: { type: 'array', description: 'Array of UNS paths to read (batch supported).' },
      },
      output: textOutput(),
      async execute(args) {
        const points = await adapter.read(args.paths as string[])
        return JSON.stringify(points, null, 2)
      },
    }),
    defineTool({
      name: 'uns_write',
      description:
        'Write value(s). Single: pass path+value. Batch: pass writes array [{path,value,timestampMs?,field?}] (supOS caps at 100 per call; UMH groups messages per topic).',
      parameters: {
        path: { ...pathParam, description: `${pathParam.description} (single-write form)` },
        value: { description: 'Value to write (number/string/boolean/JSON); single-write form.' },
        timestampMs: { type: 'number', description: 'Optional timestamp in ms; defaults to now.' },
        field: { type: 'string', description: 'supOS only: field name inside the file instance if not the configured default.' },
        writes: {
          type: 'array',
          description: 'Batch form: array of {path, value, timestampMs?, field?}. Takes precedence over single form.',
        },
      },
      output: textOutput(),
      async execute(args) {
        if (Array.isArray(args.writes) && args.writes.length > 0) {
          const entries = args.writes as UnsWriteEntry[]
          const count = await adapter.writeMany(entries)
          return JSON.stringify({ written: count })
        }
        await adapter.write(args.path as string, args.value, args.timestampMs as number | undefined, args.field as string | undefined)
        return `written ${String(args.path)}`
      },
    }),
    defineTool({
      name: 'uns_history',
      description:
        'Query historical values of a tag. Supported on supOS out of the box; UMH requires an external TimescaleDB historian.',
      parameters: {
        path: pathParam,
        startMs: { type: 'number', description: 'Range start in epoch ms.' },
        endMs: { type: 'number', description: 'Range end in epoch ms.' },
        limit: { type: 'number', description: 'Max rows; defaults to 20.' },
      },
      output: textOutput(),
      async execute(args) {
        const points = await adapter.history(
          args.path as string,
          args.startMs as number | undefined,
          args.endMs as number | undefined,
          typeof args.limit === 'number' ? args.limit : 20,
        )
        return JSON.stringify(points, null, 2)
      },
    }),
    defineTool({
      name: 'uns_watch',
      description:
        'Subscribe to live data for a bounded time window and return everything received. Use for real-time inspection instead of a persistent subscription.',
      parameters: {
        topics: { type: 'array', description: 'Array of UNS paths/topics to watch.' },
        durationMs: { type: 'number', description: 'How long to collect, ms; defaults to 3000.' },
        limit: { type: 'number', description: 'Stop early after this many messages.' },
      },
      output: textOutput(),
      async execute(args) {
        const points = await adapter.watch(
          args.topics as string[],
          typeof args.durationMs === 'number' ? args.durationMs : 3000,
          typeof args.limit === 'number' ? args.limit : 100,
        )
        return JSON.stringify(points, null, 2)
      },
    }),
    defineTool({
      name: 'uns_describe',
      description:
        'Describe a tag/topic: fields and types (supOS file instance) or contract/schema info (UMH via Schema Registry).',
      parameters: { path: pathParam },
      output: textOutput(),
      async execute(args) {
        const info = await adapter.describe(args.path as string)
        return JSON.stringify(info, null, 2)
      },
    }),
  ]
  return tools
}
