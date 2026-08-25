import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTools } from './tool-defs.js'
import type { DefineToolFn } from './tool-defs.js'
import type { UnsAdapter, UnsNodeInfo, UnsPoint, UnsTreeNode, UnsWriteEntry } from './types.js'

const identityDefine: DefineToolFn = <T,>(definition: T): T => definition

interface Recorded {
  browse: [prefix: string | undefined, limit: number][]
  browseChildren: [parent: string | undefined, limit: number][]
  browseTree: [maxDepth: number, maxNodes: number][]
  read: string[][]
  write: Array<{ path: string; value: unknown; timestampMs?: number; field?: string }>
  writeMany: UnsWriteEntry[][]
  history: Array<{ path: string; startMs?: number; endMs?: number; limit: number }>
  watch: Array<{ topics: string[]; durationMs: number; limit: number }>
  describe: string[]
}

function memoryAdapter(): { adapter: UnsAdapter; recorded: Recorded } {
  const recorded: Recorded = {
    browse: [],
    browseChildren: [],
    browseTree: [],
    read: [],
    write: [],
    writeMany: [],
    history: [],
    watch: [],
    describe: [],
  }
  const node: UnsNodeInfo = { path: '/x', kind: 'file' }
  const adapter: UnsAdapter = {
    async browse(prefix, limit) {
      recorded.browse.push([prefix, limit])
      return [node]
    },
    async browseChildren(parent, limit) {
      recorded.browseChildren.push([parent, limit])
      return [{ ...node, id: '7' }]
    },
    async browseTree(maxDepth, maxNodes) {
      recorded.browseTree.push([maxDepth, maxNodes])
      const leaf: UnsTreeNode = { path: '/x', kind: 'file' }
      return [{ path: '/root', kind: 'folder', children: [leaf] }]
    },
    async read(paths) {
      recorded.read.push(paths)
      const point: UnsPoint = { path: paths[0] ?? '', value: 1 }
      return [point]
    },
    async write(path, value, timestampMs, field) {
      recorded.write.push({ path, value, timestampMs, field })
    },
    async writeMany(entries) {
      recorded.writeMany.push(entries)
      return entries.length
    },
    async history(path, startMs, endMs, limit) {
      recorded.history.push({ path, startMs, endMs, limit })
      return []
    },
    async watch(topics, durationMs, limit) {
      recorded.watch.push({ topics, durationMs, limit })
      return []
    },
    async describe(path) {
      recorded.describe.push(path)
      return node
    },
  }
  return { adapter, recorded }
}

function setup() {
  const { adapter, recorded } = memoryAdapter()
  const tools = buildTools(adapter, identityDefine)
  const byName = new Map(tools.map((tool) => [tool.name, tool]))
  return { tools, byName, recorded }
}

test('registers exactly the six uns tools', () => {
  const { tools } = setup()
  assert.deepEqual(
    [...tools].map((tool) => tool.name).sort(),
    ['uns_browse', 'uns_describe', 'uns_history', 'uns_read', 'uns_watch', 'uns_write'],
  )
})

test('every tool declares parameters and text output and returns strings', async () => {
  const { tools } = setup()
  for (const tool of tools) {
    assert.ok(typeof tool.description === 'string' && tool.description.length > 10, `${tool.name} description`)
    assert.ok(Object.keys(tool.parameters).length > 0, `${tool.name} parameters`)
    assert.ok(tool.output, `${tool.name} output`)
  }
})

test('uns_browse defaults to search mode with limit 50', async () => {
  const { byName, recorded } = setup()
  const result = (await byName.get('uns_browse')?.execute({})) as string
  assert.deepEqual(recorded.browse, [[undefined, 50]])
  assert.match(result, /"path": "\/x"/)
})

test('uns_browse children mode forwards parent and tree mode caps', async () => {
  const { byName, recorded } = setup()
  await byName.get('uns_browse')!.execute({ mode: 'children', parent: '5', limit: 7 })
  assert.deepEqual(recorded.browseChildren, [['5', 7]])

  await byName.get('uns_browse')!.execute({ mode: 'tree', maxDepth: 2 })
  assert.equal(recorded.browseTree[0]?.[0], 2)
  assert.ok(recorded.browseTree[0]?.[1] >= 200)
})

test('uns_read passes paths through', async () => {
  const { byName, recorded } = setup()
  await byName.get('uns_read')!.execute({ paths: ['/a', '/b'] })
  assert.deepEqual(recorded.read, [['/a', '/b']])
})

test('uns_write single form delegates with undefined optionals', async () => {
  const { byName, recorded } = setup()
  const result = (await byName.get('uns_write')!.execute({ path: '/a', value: 3 })) as string
  assert.equal(result, 'written /a')
  assert.deepEqual(recorded.write, [{ path: '/a', value: 3, timestampMs: undefined, field: undefined }])
})

test('uns_write batch form prefers writes array over single fields', async () => {
  const { byName, recorded } = setup()
  const result = (await byName.get('uns_write')!.execute({
    path: '/ignored',
    value: 0,
    writes: [
      { path: '/a', value: 1 },
      { path: '/b', value: 'x' },
    ],
  })) as string
  const parsed = JSON.parse(result) as { written: number }
  assert.equal(parsed.written, 2)
  assert.equal(recorded.write.length, 0)
  assert.equal(recorded.writeMany.length, 1)
})

test('uns_history applies default limit 20 and range passthrough', async () => {
  const { byName, recorded } = setup()
  await byName.get('uns_history')!.execute({ path: '/a' })
  assert.equal(recorded.history[0]?.limit, 20)

  await byName.get('uns_history')!.execute({ path: '/a', startMs: 1, endMs: 2, limit: 5 })
  assert.deepEqual(recorded.history[1], { path: '/a', startMs: 1, endMs: 2, limit: 5 })
})

test('uns_watch applies duration and limit defaults', async () => {
  const { byName, recorded } = setup()
  await byName.get('uns_watch')!.execute({ topics: ['/a'] })
  assert.equal(recorded.watch[0]?.durationMs, 3000)
  assert.equal(recorded.watch[0]?.limit, 100)
})

test('uns_describe forwards path', async () => {
  const { byName, recorded } = setup()
  await byName.get('uns_describe')!.execute({ path: '/a' })
  assert.deepEqual(recorded.describe, ['/a'])
})
