import type {
  FieldDefInput,
  NodeUpdateInput,
  SchemaTarget,
  SuposAdmin,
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

export type AdminAction =
  | 'get_schema'
  | 'create_folder'
  | 'create_file'
  | 'update_node'
  | 'remove_nodes'
  | 'list_templates'
  | 'describe_template'
  | 'create_template'
  | 'update_template'
  | 'delete_template'
  | 'list_labels'
  | 'create_label'
  | 'update_label'
  | 'delete_label'
  | 'make_labels'
  | 'cancel_labels'
  | 'query_blob'
  | 'event_subscribe'

export function buildAdminTool(admin: SuposAdmin, defineTool: DefineToolFn): ToolDefinitionLike {
  return defineTool({
    name: 'uns_admin',
    description:
      'supOS management & advanced data plane (destructive parts disabled unless enableManagement). Actions: get_schema(target), create_folder/create_file(name, parentAlias?, alias?, dataType?, fields?), update_node(target folder|file, alias, fields?/displayName?), remove_nodes(aliases[]), list_templates(key?)/describe_template(alias)/create_template/update_template/delete_template, list_labels/create_label(labelName)/update_label(id)/delete_label(id)/make_labels(fileAlias,labelNames[])/cancel_labels(alias,labelNames[]), query_blob(fileAlias, eqConditions[{fieldName,value}]), event_subscribe(topics[], durationMs?, limit?) via the platform event WS.',
    parameters: {
      action: {
        type: 'string',
        description:
          'One of: get_schema, create_folder, create_file, update_node, remove_nodes, list_templates, describe_template, create_template, update_template, delete_template, list_labels, create_label, update_label, delete_label, make_labels, cancel_labels',
      },
      target: { type: 'string', description: 'folder | file | template | label (get_schema / update_node kind)' },
      name: { type: 'string', description: 'Node/template/label name (create/update).' },
      alias: { type: 'string', description: 'Alias of the node/template to update/describe/delete, or desired alias on create.' },
      displayName: { type: 'string', description: 'Display name (create/update node).' },
      parentAlias: { type: 'string', description: 'Parent folder alias (create/update node).' },
      description: { type: 'string', description: 'Description text.' },
      dataType: { type: 'number', description: 'File data type: 1 timeseries, 2 relation, 3 realtime-calc, 4 history-calc, 5 aggregate, 6 reference.' },
      templateAlias: { type: 'string', description: 'Template alias to instantiate on file creation.' },
      fields: { type: 'array', description: 'Field definitions [{name, type: int|long|float|string|boolean, unit?, displayName?, remark?}].' },
      aliases: { type: 'array', description: 'Aliases to delete (remove_nodes).' },
      key: { type: 'string', description: 'Fuzzy search keyword (list_templates/list_labels).' },
      id: { type: 'string', description: 'Label id (update_label/delete_label).' },
      labelName: { type: 'string', description: 'Label name (create_label/update_label).' },
      labelNames: { type: 'array', description: 'Label names (make_labels/cancel_labels).' },
      fileAlias: { type: 'string', description: 'File alias (make_labels / query_blob).' },
      eqConditions: { type: 'array', description: 'Blob equality filters [{fieldName, value}] (query_blob).' },
      topics: { type: 'array', description: 'External event topics (event_subscribe).' },
      durationMs: { type: 'number', description: 'Collection window ms (event_subscribe); defaults to 3000.' },
      limit: { type: 'number', description: 'Page size for list actions / max messages; defaults to 50.' },
    },
    output: textOutput(),
    async execute(args) {
      const action = args.action as AdminAction
      const target = args.target as SchemaTarget | undefined
      const limit = typeof args.limit === 'number' ? args.limit : 50
      const fields = args.fields as import('./types.js').FieldDefInput[] | undefined
      const aliases = args.aliases as string[] | undefined
      const labelNames = args.labelNames as string[] | undefined
      switch (action) {
        case 'get_schema':
          return JSON.stringify(await admin.getSchema(requireTarget(target)), null, 2)
        case 'create_folder':
          return JSON.stringify(
            await admin.createFolder({
              name: requireString(args.name, 'name'),
              displayName: (args.displayName as string) ?? (args.name as string),
              alias: args.alias as string,
              parentAlias: args.parentAlias as string,
              description: args.description as string,
              templateAlias: args.templateAlias as string,
              fields,
            }),
            null,
            2,
          )
        case 'create_file':
          return JSON.stringify(
            await admin.createFile({
              name: requireString(args.name, 'name'),
              displayName: (args.displayName as string) ?? (args.name as string),
              alias: args.alias as string,
              parentAlias: args.parentAlias as string,
              dataType: args.dataType as number | undefined,
              description: args.description as string,
              templateAlias: args.templateAlias as string,
              fields,
            }),
            null,
            2,
          )
        case 'update_node': {
          const kind = target === 'folder' || target === 'file' ? target : undefined
          if (!kind) throw new Error("update_node 需要 target='folder' 或 'file'")
          return JSON.stringify(
            await admin.updateNode(kind, requireString(args.alias, 'alias'), compact({
              name: args.name,
              displayName: args.displayName,
              parentAlias: args.parentAlias,
              description: args.description,
              fields,
            }) as NodeUpdateInput),
            null,
            2,
          )
        }
        case 'remove_nodes':
          return JSON.stringify(await admin.removeNodes(aliases ?? []), null, 2)
        case 'list_templates':
          return JSON.stringify(await admin.listTemplates(args.key as string | undefined, limit), null, 2)
        case 'describe_template':
          return JSON.stringify(await admin.getTemplate(requireString(args.alias, 'alias')), null, 2)
        case 'create_template':
          return JSON.stringify(
            await admin.createTemplate({ name: requireString(args.name, 'name'), alias: args.alias as string, description: args.description as string, fields }),
            null,
            2,
          )
        case 'update_template':
          return JSON.stringify(
            await admin.updateTemplate(requireString(args.alias, 'alias'), compact({
              name: args.name,
              description: args.description,
              fields,
            })),
            null,
            2,
          )
        case 'delete_template':
          return JSON.stringify(await admin.deleteTemplate(requireString(args.alias, 'alias')), null, 2)
        case 'list_labels':
          return JSON.stringify(await admin.listLabels(args.key as string | undefined, limit), null, 2)
        case 'create_label':
          return JSON.stringify(await admin.createLabel(requireString(args.labelName, 'labelName')), null, 2)
        case 'update_label':
          return JSON.stringify(await admin.updateLabel(requireString(args.id, 'id'), requireString(args.labelName, 'labelName')), null, 2)
        case 'delete_label':
          return JSON.stringify(await admin.deleteLabel(requireString(args.id, 'id')), null, 2)
        case 'make_labels':
          return JSON.stringify(await admin.makeLabels(requireString(args.fileAlias, 'fileAlias'), labelNames ?? []), null, 2)
        case 'cancel_labels':
          return JSON.stringify(await admin.cancelLabels(requireString(args.alias, 'alias'), labelNames ?? []), null, 2)
        case 'query_blob':
          return JSON.stringify(
            await admin.queryBlob(requireString(args.fileAlias, 'fileAlias'), (args.eqConditions as Array<{ fieldName: string; value: string }>) ?? []),
            null,
            2,
          )
        case 'event_subscribe':
          return JSON.stringify(
            await admin.eventSubscribe(
              (args.topics as string[]) ?? [],
              typeof args.durationMs === 'number' ? args.durationMs : 3000,
              limit,
            ),
            null,
            2,
          )
        default:
          throw new Error(`未知 uns_admin action：${String(action)}`)
      }
    },
  })
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error(`uns_admin ${field} 参数缺失`)
  return value
}

function compact(input: Record<string, unknown>): Record<string, unknown> {
  const output: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) output[key] = value
  }
  return output
}

function requireTarget(target: SchemaTarget | undefined): SchemaTarget {
  if (target !== 'folder' && target !== 'file' && target !== 'template' && target !== 'label') {
    throw new Error("get_schema 需要 target='folder'|'file'|'template'|'label'")
  }
  return target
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
        value: { type: 'json', description: 'Value to write (number/string/boolean/JSON); single-write form.' },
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
