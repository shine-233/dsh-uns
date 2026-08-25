import type {
  BlobQueryCondition,
  FieldDefInput,
  NodeCreateInput,
  NodeUpdateInput,
  SchemaTarget,
  SuposAdmin,
  SuposConfig,
  UnsAdapter,
  UnsFieldDef,
  UnsNodeInfo,
  UnsPoint,
  UnsTreeNode,
  UnsWriteEntry,
} from './types.js'

interface HttpLike {
  ok: boolean
  status: number
  json(): Promise<unknown>
}

const MAX_BATCH = 100

export function unwrapArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>
    for (const key of ['data', 'result', 'rows', 'list', 'records', 'results']) {
      const candidate = obj[key]
      if (Array.isArray(candidate)) return candidate
    }
    if (obj.data && typeof obj.data === 'object') return unwrapArray(obj.data)
  }
  return []
}

export function pickString(source: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = source[key]
    if (typeof value === 'string' && value.length > 0) return value
  }
  return undefined
}

export function pickNumber(source: Record<string, unknown>, keys: string[]): number | undefined {
  for (const key of keys) {
    const value = source[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.length > 0 && Number.isFinite(Number(value))) return Number(value)
  }
  return undefined
}

export function toIso(ms: number): string {
  return new Date(ms).toISOString()
}

export function omitUndefined<T extends Record<string, unknown>>(input: T): T {
  const output: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) output[key] = value
  }
  return output as T
}

export interface SuposWriteFrame {
  alias: string
  data: Record<string, unknown>
}

export function buildWriteFrames(
  entries: UnsWriteEntry[],
  resolved: Map<string, string>,
  defaultField: string,
): SuposWriteFrame[] {
  return entries.map((entry) => {
    const alias = resolved.get(entry.path)
    if (!alias) throw new Error(`无法解析位号别名：${entry.path}（需先经 uns_describe/byPath 获取）`)
    const data: Record<string, unknown> = {}
    data[entry.field ?? defaultField] = entry.value
    if (entry.timestampMs !== undefined) data.timeStamp = entry.timestampMs
    return { alias, data }
  })
}

export interface SuposHistoryRequest {
  select: string[]
  where?: { and: Record<string, Record<string, string>> }
  limit: number
  offset: number
  order: 'asc' | 'desc'
  fill?: { strategy: string }
  groupBy?: { time: string }
}

export function buildHistoryRequest(options: {
  alias: string
  field?: string
  startMs?: number
  endMs?: number
  limit: number
  order?: 'asc' | 'desc'
  fill?: string
  groupBy?: string
}): SuposHistoryRequest {
  const request: SuposHistoryRequest = {
    select: [options.field ? `${options.alias}.${options.field}` : options.alias],
    limit: Math.min(options.limit, 10000),
    offset: 0,
    order: options.order ?? 'asc',
  }
  const range: Record<string, string> = {}
  if (options.startMs !== undefined) range.gte = toIso(options.startMs)
  if (options.endMs !== undefined) range.lte = toIso(options.endMs)
  if (Object.keys(range).length > 0) {
    request.where = { and: { time: range } }
  }
  if (options.fill) request.fill = { strategy: options.fill }
  if (options.groupBy) request.groupBy = { time: options.groupBy }
  return request
}

export function toNode(record: Record<string, unknown>): UnsNodeInfo {
  const path = pickString(record, ['path', 'fullPath', 'namePath']) ?? ''
  const alias = pickString(record, ['alias', 'pathName', 'id'])
  const id = pickNumber(record, ['id', 'parentId'])
  const pathType = typeof record.pathType === 'number' ? record.pathType : undefined
  const kind = pathType === 0 ? 'folder' : pathType === 1 ? 'template' : pathType === 2 ? 'file' : undefined
  const fieldsRaw = Array.isArray(record.fields) ? record.fields : []
  const fields: UnsFieldDef[] = fieldsRaw.map((field) => {
    const f = field as Record<string, unknown>
    return {
      name: String(f.name ?? ''),
      type: typeof f.type === 'string' ? f.type : undefined,
      unit: typeof f.unit === 'string' ? f.unit : undefined,
    }
  })
  return { path, id: id !== undefined ? String(id) : alias, alias, kind, fields }
}

export function toPoint(record: Record<string, unknown>): UnsPoint {
  const path = pickString(record, ['path', 'topic', 'alias']) ?? ''
  const timeRaw = record.timeStamp ?? record.timestamp ?? record.time ?? record.createTime
  const timestampMs =
    typeof timeRaw === 'number'
      ? timeRaw
      : typeof timeRaw === 'string'
        ? Number(timeRaw) || Date.parse(timeRaw) || undefined
        : undefined
  return {
    path,
    value: record.value ?? record.currentValue ?? record,
    timestampMs,
    quality: record.status ?? record.qos,
    raw: record,
  }
}

export class SuposAdapter implements UnsAdapter, SuposAdmin {
  private aliasCache = new Map<string, string>()

  constructor(private readonly config: SuposConfig) {}

  private url(path: string): string {
    const base = this.config.apiUrl.replace(/\/+$/, '')
    return `${base}${path}`
  }

  private async call(path: string, method: string, body?: unknown): Promise<HttpLike & { payload: unknown }> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs)
    try {
      const response = await fetch(this.url(path), {
        method,
        headers: {
          apikey: this.config.apiKey,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      })
      let payload: unknown = null
      const text = await response.text()
      if (text.length > 0) {
        try {
          payload = JSON.parse(text)
        } catch {
          payload = text
        }
      }
      if (!response.ok) {
        throw new Error(`supOS ${method} ${path} -> HTTP ${response.status}: ${text.slice(0, 400)}`)
      }
      return { ok: response.ok, status: response.status, json: async () => payload, payload }
    } finally {
      clearTimeout(timer)
    }
  }

  async browse(prefix: string | undefined, limit: number): Promise<UnsNodeInfo[]> {
    const body: Record<string, unknown> = { searchType: 1, pageNo: 1, pageSize: Math.min(limit, 1000) }
    if (prefix !== undefined && prefix.length > 0) body.keyword = prefix
    const result = await this.call('/open-api/uns/condition/tree', 'POST', body)
    const rows = unwrapArray(result.payload)
    return rows.slice(0, limit).map((row) => toNode(row as Record<string, unknown>))
  }

  async browseChildren(parent: string | undefined, limit: number): Promise<UnsNodeInfo[]> {
    const body: Record<string, unknown> = { searchType: 1, pageNo: 1, pageSize: Math.min(limit, 1000) }
    if (parent !== undefined && parent.length > 0) {
      const numeric = Number(parent)
      body.parentId = Number.isFinite(numeric) && parent.trim() !== '' ? numeric : 0
    } else {
      body.parentId = 0
    }
    const result = await this.call('/open-api/uns/condition/tree', 'POST', body)
    const rows = unwrapArray(result.payload)
    return rows.slice(0, limit).map((row) => toNode(row as Record<string, unknown>))
  }

  async browseTree(maxDepth: number, maxNodes: number): Promise<UnsTreeNode[]> {
    let fetched = 0
    const walk = async (parentId: number, depth: number): Promise<UnsTreeNode[]> => {
      if (depth > maxDepth || fetched >= maxNodes) return []
      const rows = await this.browseChildren(String(parentId), Math.min(maxNodes - fetched, 1000))
      const nodes: UnsTreeNode[] = []
      for (const row of rows) {
        if (fetched >= maxNodes) break
        fetched += 1
        const node: UnsTreeNode = { ...row }
        const numericId = row.id !== undefined ? Number(row.id) : Number.NaN
        if (row.kind === 'folder' && Number.isFinite(numericId)) {
          node.children = await walk(numericId, depth + 1)
        }
        nodes.push(node)
      }
      return nodes
    }
    return walk(0, 1)
  }

  async describe(path: string): Promise<UnsNodeInfo> {
    const encoded = encodeURIComponent(path)
    const byPath = await this.call(`/open-api/uns/file/byPath?path=${encoded}`, 'GET')
    const record = (byPath.payload && typeof byPath.payload === 'object'
      ? ((byPath.payload as Record<string, unknown>).data ?? byPath.payload)
      : {}) as Record<string, unknown>
    if (record.path || record.alias || record.name) return toNode(record)
    const fallback = await this.call(`/open-api/uns/file/${encodeURIComponent(path)}`, 'GET')
    const fallbackRecord = (fallback.payload && typeof fallback.payload === 'object'
      ? ((fallback.payload as Record<string, unknown>).data ?? fallback.payload)
      : {}) as Record<string, unknown>
    return toNode(fallbackRecord)
  }

  async read(paths: string[]): Promise<UnsPoint[]> {
    const result = await this.call('/open-api/uns/file/current/batchQuery/byPath', 'POST', paths)
    const rows = unwrapArray(result.payload)
    return rows.map((row) => toPoint(row as Record<string, unknown>))
  }

  async write(path: string, value: unknown, timestampMs: number | undefined, field: string | undefined): Promise<void> {
    await this.writeMany([{ path, value, timestampMs, field }])
  }

  async resolveAlias(path: string): Promise<string> {
    const cached = this.aliasCache.get(path)
    if (cached) return cached
    const node = await this.describe(path)
    const alias = node.alias
    if (!alias) throw new Error(`supOS 未返回位号别名：${path}`)
    this.aliasCache.set(path, alias)
    return alias
  }

  async writeMany(entries: UnsWriteEntry[]): Promise<number> {
    if (entries.length > MAX_BATCH) {
      throw new Error(`supOS batchUpdate accepts at most ${MAX_BATCH} entries per call, got ${entries.length}`)
    }
    const resolved = new Map<string, string>()
    for (const entry of entries) {
      if (resolved.has(entry.path)) continue
      resolved.set(entry.path, await this.resolveAlias(entry.path))
    }
    const payload = buildWriteFrames(entries, resolved, this.config.writeField)
    await this.call('/open-api/uns/file/current/batchUpdate', 'POST', payload)
    return entries.length
  }

  async history(path: string, startMs: number | undefined, endMs: number | undefined, limit: number): Promise<UnsPoint[]> {
    const alias = await this.resolveAlias(path)
    const request = buildHistoryRequest({ alias, startMs, endMs, limit, order: 'asc' })
    const result = await this.call('/open-api/uns/file/history/batch/query', 'POST', request)
    const rows = unwrapArray(result.payload)
    return rows.map((row) => {
      const record = row as Record<string, unknown>
      let normalized = record
      if (record.value === undefined && record.currentValue === undefined) {
        const nestedKey = Object.keys(record).find(
          (key) => record[key] !== null && typeof record[key] === 'object' && !Array.isArray(record[key]),
        )
        if (nestedKey) {
          normalized = { alias: nestedKey, ...(record[nestedKey] as Record<string, unknown>) }
        }
      }
      const point = toPoint(normalized)
      return { ...point, path }
    })
  }

  async watch(topics: string[], durationMs: number, limit: number): Promise<UnsPoint[]> {
    const aliases = await Promise.all(topics.map((topic) => this.resolveAlias(topic)))
    const aliasToPath = new Map<string, string>()
    topics.forEach((topic, index) => aliasToPath.set(aliases[index]!, topic))
    const wsUrl = `${this.config.apiUrl.replace(/^http/, 'ws').replace(/\/+$/, '')}/open-api/uns/ws?apikey=${encodeURIComponent(this.config.apiKey)}`
    const socket = new WebSocket(wsUrl)
    const points: UnsPoint[] = []
    let settled = false
    return new Promise<UnsPoint[]>((resolve, reject) => {
      const finish = () => {
        if (settled) return
        settled = true
        try {
          socket.close()
        } catch {}
        resolve(points.slice(0, limit))
      }
      const timer = setTimeout(finish, Math.max(durationMs, 500))
      const heartbeat = setInterval(() => {
        try {
          socket.send('ping')
        } catch {}
      }, 5000)
      socket.onopen = () => {
        socket.send(
          JSON.stringify({
            head: { cmd: 1, version: '1' },
            data: { sub_real_value: Object.fromEntries(aliases.map((alias) => [alias, {}])) },
          }),
        )
      }
      socket.onmessage = (event) => {
        const raw = typeof event.data === 'string' ? event.data : ''
        if (raw === 'pong' || raw.length === 0) return
        let frame: { head?: { cmd?: number }; data?: unknown }
        try {
          frame = JSON.parse(raw)
        } catch {
          return
        }
        if (frame.head?.cmd !== 3 || !Array.isArray(frame.data)) return
        for (const item of frame.data as Record<string, unknown>[]) {
          const alias = typeof item.alias === 'string' ? item.alias : undefined
          const path = (alias && aliasToPath.get(alias)) || aliasToPath.get(String(item.id ?? '')) || alias || 'unknown'
          const point = toPoint(item)
          points.push({ ...point, path })
          if (points.length >= limit) {
            clearTimeout(timer)
            clearInterval(heartbeat)
            finish()
            return
          }
        }
      }
      socket.onerror = () => {
        clearTimeout(timer)
        clearInterval(heartbeat)
        if (!settled) {
          settled = true
          reject(new Error(`supOS WebSocket 连接失败：${wsUrl.replace(/apikey=[^&]+/, 'apikey=***')}`))
        }
      }
      socket.onclose = () => {
        clearTimeout(timer)
        clearInterval(heartbeat)
        finish()
      }
    })
  }

  async getSchema(target: SchemaTarget): Promise<unknown> {
    const result = await this.call(`/open-api/uns/${target}/schema`, 'GET')
    return result.payload
  }

  async createFolder(input: NodeCreateInput): Promise<unknown> {
    const result = await this.call('/open-api/uns/folder', 'POST', {
      name: input.name,
      alias: input.alias,
      displayName: input.displayName ?? input.name,
      parentAlias: input.parentAlias,
      description: input.description,
      definition: input.fields,
      templateAlias: input.templateAlias,
    })
    return result.payload
  }

  async createFile(input: NodeCreateInput): Promise<unknown> {
    const result = await this.call('/open-api/uns/file', 'POST', {
      name: input.name,
      alias: input.alias,
      displayName: input.displayName ?? input.name,
      parentAlias: input.parentAlias,
      dataType: input.dataType ?? 1,
      description: input.description,
      definition: input.fields,
      persistence: input.persistence ?? false,
      dashBoard: input.dashBoard ?? false,
      addFlow: input.addFlow ?? false,
      templateAlias: input.templateAlias,
    })
    return result.payload
  }

  async updateNode(kind: 'folder' | 'file', alias: string, input: NodeUpdateInput): Promise<unknown> {
    const result = await this.call(`/open-api/uns/${kind}/detail/${encodeURIComponent(alias)}`, 'PUT', omitUndefined({
      name: input.name,
      displayName: input.displayName,
      parentAlias: input.parentAlias,
      description: input.description,
      definition: input.fields,
    }))
    return result.payload
  }

  async removeNodes(aliases: string[]): Promise<unknown> {
    const result = await this.call('/open-api/uns/batch/alias', 'DELETE', { aliasList: aliases })
    return result.payload
  }

  async listTemplates(key: string | undefined, limit: number): Promise<unknown> {
    const params = new URLSearchParams({ pageNo: '1', pageSize: String(Math.min(limit, 1000)) })
    if (key) params.set('key', key)
    const result = await this.call(`/open-api/uns/template?${params}`, 'GET')
    return result.payload
  }

  async getTemplate(alias: string): Promise<unknown> {
    const result = await this.call(`/open-api/uns/template/${encodeURIComponent(alias)}`, 'GET')
    return result.payload
  }

  async createTemplate(input: { name: string; alias?: string; description?: string; fields?: FieldDefInput[] }): Promise<unknown> {
    const result = await this.call('/open-api/uns/template', 'POST', {
      name: input.name,
      alias: input.alias,
      description: input.description,
      fields: input.fields,
    })
    return result.payload
  }

  async updateTemplate(alias: string, input: { name?: string; description?: string; fields?: FieldDefInput[] }): Promise<unknown> {
    const result = await this.call(`/open-api/uns/template/${encodeURIComponent(alias)}`, 'PUT', omitUndefined({
      name: input.name,
      description: input.description,
      fields: input.fields,
    }))
    return result.payload
  }

  async deleteTemplate(alias: string): Promise<unknown> {
    const result = await this.call(`/open-api/uns/template/${encodeURIComponent(alias)}`, 'DELETE')
    return result.payload
  }

  async listLabels(key: string | undefined, limit: number): Promise<unknown> {
    const params = new URLSearchParams({ pageNo: '1', pageSize: String(Math.min(limit, 1000)) })
    if (key) params.set('key', key)
    const result = await this.call(`/open-api/uns/label?${params}`, 'GET')
    return result.payload
  }

  async createLabel(labelName: string): Promise<unknown> {
    const result = await this.call('/open-api/uns/label', 'POST', { labelName })
    return result.payload
  }

  async updateLabel(id: string, labelName: string): Promise<unknown> {
    const result = await this.call(`/open-api/uns/label/${encodeURIComponent(id)}`, 'PUT', { labelName })
    return result.payload
  }

  async deleteLabel(id: string): Promise<unknown> {
    const result = await this.call(`/open-api/uns/label/${encodeURIComponent(id)}`, 'DELETE')
    return result.payload
  }

  async makeLabels(fileAlias: string, labelNames: string[]): Promise<unknown> {
    const result = await this.call('/open-api/uns/batch/makeLabel', 'POST', [{ fileAlias, labelNames }])
    return result.payload
  }

  async cancelLabels(alias: string, labelNames: string[]): Promise<unknown> {
    const result = await this.call(`/open-api/uns/cancelLabel/${encodeURIComponent(alias)}`, 'PUT', labelNames)
    return result.payload
  }

  async queryBlob(fileAlias: string, eqConditions: BlobQueryCondition[]): Promise<unknown> {
    const result = await this.call('/open-api/uns/file/blob', 'POST', {
      fileAlias,
      eqConditions,
    })
    return result.payload
  }

  async eventSubscribe(topics: string[], durationMs: number, limit: number): Promise<unknown[]> {
    const wsUrl = `${this.config.apiUrl.replace(/^http/, 'ws').replace(/\/+$/, '')}/open-api/uns/event/ws?apikey=${encodeURIComponent(this.config.apiKey)}`
    const socket = new WebSocket(wsUrl)
    const messages: unknown[] = []
    let settled = false
    return new Promise<unknown[]>((resolve, reject) => {
      const finish = () => {
        if (settled) return
        settled = true
        try {
          socket.close()
        } catch {}
        resolve(messages.slice(0, limit))
      }
      const timer = setTimeout(finish, Math.max(durationMs, 500))
      socket.onopen = () => {
        socket.send(
          JSON.stringify({
            head: { cmd: 5, version: '1' },
            data: { source: { topic: topics } },
          }),
        )
      }
      socket.onmessage = (event) => {
        const raw = typeof event.data === 'string' ? event.data : ''
        if (raw.length === 0) return
        try {
          const frame = JSON.parse(raw) as Record<string, unknown>
          const head = frame.head as { cmd?: number } | undefined
          if (head && (head.cmd === 4 || head.cmd === 5 || head.cmd === 2)) return
          messages.push(frame)
        } catch {
          messages.push(raw)
        }
        if (messages.length >= limit) {
          clearTimeout(timer)
          finish()
        }
      }
      socket.onerror = () => {
        clearTimeout(timer)
        if (!settled) {
          settled = true
          reject(new Error(`supOS 事件 WS 连接失败：${wsUrl.replace(/apikey=[^&]+/, 'apikey=***')}`))
        }
      }
      socket.onclose = () => {
        clearTimeout(timer)
        finish()
      }
    })
  }
}
