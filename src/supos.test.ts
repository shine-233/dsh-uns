import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SuposAdapter,
  buildHistoryRequest,
  buildWriteFrames,
  pickString,
  toNode,
  toPoint,
  unwrapArray,
} from './supos.js'
import type { RecordedCall } from './test-helpers.js'
import { mockFetchSequence } from './test-helpers.js'

const config = {
  apiUrl: 'http://supos.test',
  apiKey: 'test-key',
  timeoutMs: 1000,
  writeField: 'value',
}

test('unwrapArray passes arrays through', () => {
  assert.deepEqual(unwrapArray([1, 2]), [1, 2])
})

test('unwrapArray unwraps common envelope keys', () => {
  assert.deepEqual(unwrapArray({ data: ['a'] }), ['a'])
  assert.deepEqual(unwrapArray({ result: ['b'] }), ['b'])
  assert.deepEqual(unwrapArray({ rows: ['c'] }), ['c'])
})

test('unwrapArray recurses into nested data envelopes', () => {
  assert.deepEqual(unwrapArray({ data: { rows: ['d'] } }), ['d'])
})

test('unwrapArray returns empty for unusable payloads', () => {
  assert.deepEqual(unwrapArray(null), [])
  assert.deepEqual(unwrapArray('text'), [])
  assert.deepEqual(unwrapArray({ data: { other: 1 } }), [])
})

test('pickString respects key priority and skips empties', () => {
  assert.equal(pickString({ a: '', b: 'x' }, ['a', 'b']), 'x')
  assert.equal(pickString({ a: 'first', b: 'second' }, ['a', 'b']), 'first')
  assert.equal(pickString({}, ['a']), undefined)
  assert.equal(pickString({ a: 5 }, ['a']), undefined)
})

test('toNode maps pathType to kind and extracts fields and id', () => {
  const node = toNode({
    id: 17,
    path: '/Enterprise/Site',
    alias: 'site-alias',
    pathType: 2,
    fields: [{ name: 'temp', type: 'double', unit: 'C' }, { name: 'bad' }],
  })
  assert.equal(node.id, '17')
  assert.equal(node.path, '/Enterprise/Site')
  assert.equal(node.alias, 'site-alias')
  assert.equal(node.kind, 'file')
  assert.deepEqual(node.fields, [
    { name: 'temp', type: 'double', unit: 'C' },
    { name: 'bad', type: undefined, unit: undefined },
  ])
})

test('toNode kind mapping for folder and template', () => {
  assert.equal(toNode({ path: '/x', pathType: 0 }).kind, 'folder')
  assert.equal(toNode({ path: '/x', pathType: 1 }).kind, 'template')
  assert.equal(toNode({ path: '/x' }).kind, undefined)
})

test('toPoint maps timestamp aliases and value fallbacks', () => {
  const point = toPoint({ path: '/p', timeStamp: 1700000000000, value: 42 })
  assert.equal(point.timestampMs, 1700000000000)
  assert.equal(point.value, 42)

  const coerced = toPoint({ topic: '/q', timestamp: '1700000000001' })
  assert.equal(coerced.path, '/q')
  assert.equal(coerced.timestampMs, 1700000000001)

  const fallback = toPoint({ alias: '/r' })
  assert.equal(fallback.value, fallback.raw)
  assert.equal(fallback.timestampMs, undefined)
})

test('browse sends corrected condition payload (keyword, searchType, paging)', async () => {
  const { calls, restore } = await mockFetchSequence([{ rows: [{ path: '/a', pathType: 0 }] }])
  try {
    const adapter = new SuposAdapter(config)
    const nodes = await adapter.browse('/a', 10)
    assert.equal(calls[0]?.url, 'http://supos.test/open-api/uns/condition/tree')
    assert.deepEqual(calls[0]?.body, { searchType: 1, pageNo: 1, pageSize: 10, keyword: '/a' })
    assert.equal(nodes[0]?.path, '/a')
    assert.equal(nodes[0]?.kind, 'folder')
  } finally {
    restore()
  }
})

test('browseChildren queries roots by default and numeric parent when given', async () => {
  const { calls, restore } = await mockFetchSequence([
    { data: [{ id: 5, path: '/SiteA', pathType: 0 }] },
    { data: [{ id: 9, path: '/SiteA/Line1', pathType: 2 }] },
  ])
  try {
    const adapter = new SuposAdapter(config)
    const roots = await adapter.browseChildren(undefined, 50)
    assert.equal(calls[0]?.body && (calls[0].body as Record<string, unknown>).parentId, 0)
    assert.equal(roots[0]?.id, '5')

    const children = await adapter.browseChildren('5', 50)
    assert.equal(calls[1]?.body && (calls[1].body as Record<string, unknown>).parentId, 5)
    assert.equal(children[0]?.path, '/SiteA/Line1')
  } finally {
    restore()
  }
})

test('browseTree walks folders breadth of evidence with caps', async () => {
  const { calls, restore } = await mockFetchSequence([
    { data: [{ id: 1, path: '/Plant', pathType: 0 }, { id: 2, path: '/Other', pathType: 0 }] },
    { data: [{ id: 11, path: '/Plant/Line', pathType: 2 }] },
    { data: [] },
  ])
  try {
    const adapter = new SuposAdapter(config)
    const tree = await adapter.browseTree(3, 500)
    assert.equal(tree.length, 2)
    const plant = tree.find((node) => node.path === '/Plant')
    assert.equal(plant?.children?.length, 1)
    assert.equal(plant?.children?.[0]?.path, '/Plant/Line')
    assert.ok((calls.length as number) >= 3)
  } finally {
    restore()
  }
})

test('writeMany resolves path to alias then posts UpdateFileDTO frames', async () => {
  const { calls, restore } = await mockFetchSequence([
    { data: { path: '/a', alias: 'SA00001', pathType: 2 } },
    { data: { path: '/b', alias: 'SA00002', pathType: 2 } },
    {},
  ])
  try {
    const adapter = new SuposAdapter(config)
    const count = await adapter.writeMany([
      { path: '/a', value: 7, timestampMs: 999 },
      { path: '/b', value: 'x', field: 'setpoint' },
    ])
    assert.equal(count, 2)
    assert.match(calls[0]!.url, /byPath\?path=%2Fa$/)
    assert.deepEqual(calls[2]!.body, [
      { alias: 'SA00001', data: { value: 7, timeStamp: 999 } },
      { alias: 'SA00002', data: { setpoint: 'x' } },
    ])
  } finally {
    restore()
  }
})

test('writeMany reuses alias cache across calls', async () => {
  const { calls, restore } = await mockFetchSequence([
    { data: { path: '/a', alias: 'SA00001', pathType: 2 } },
    {},
    {},
  ])
  try {
    const adapter = new SuposAdapter(config)
    await adapter.write('/a', 1, undefined, undefined)
    await adapter.write('/a', 2, undefined, undefined)
    const updateCalls = calls.filter((call) => String(call.url).includes('batchUpdate'))
    assert.equal(updateCalls.length, 2)
    const describeCalls = calls.filter((call) => String(call.url).includes('byPath'))
    assert.equal(describeCalls.length, 1)
  } finally {
    restore()
  }
})

test('writeMany refuses batches over 100 entries without calling API', async () => {
  const { calls, restore } = await mockFetchSequence([])
  try {
    const adapter = new SuposAdapter(config)
    const entries = Array.from({ length: 101 }, (_, i) => ({ path: `/p${i}`, value: i }))
    await assert.rejects(adapter.writeMany(entries), /at most 100/)
    assert.equal(calls.length, 0)
  } finally {
    restore()
  }
})

test('history posts select/where protocol with ISO range', async () => {
  const { calls, restore } = await mockFetchSequence([
    { data: { path: '/a', alias: 'SA00009', pathType: 2 } },
    { data: { results: [{ SA00009: { value: 1, createTime: '2026-08-25T00:00:00Z' } }] } },
  ])
  try {
    const adapter = new SuposAdapter(config)
    const points = await adapter.history('/a', 1000, 2000, 50)
    assert.equal(calls[1]!.url, 'http://supos.test/open-api/uns/file/history/batch/query')
    const body = calls[1]!.body as Record<string, unknown>
    assert.deepEqual(body.select, ['SA00009'])
    assert.deepEqual(body.where, { and: { time: { gte: '1970-01-01T00:00:01.000Z', lte: '1970-01-01T00:00:02.000Z' } } })
    assert.equal(body.limit, 50)
    assert.equal(body.order, 'asc')
    assert.equal(points[0]?.value, 1)
    assert.equal(points[0]?.path, '/a')
    assert.equal(points[0]?.timestampMs, Date.parse('2026-08-25T00:00:00Z'))
  } finally {
    restore()
  }
})

test('read posts paths array to batchQuery/byPath', async () => {
  const { calls, restore } = await mockFetchSequence([[{ path: '/a', value: 1, timeStamp: 123 }]])
  try {
    const adapter = new SuposAdapter(config)
    const points = await adapter.read(['/a', '/b'])
    assert.equal(calls[0]?.url, 'http://supos.test/open-api/uns/file/current/batchQuery/byPath')
    assert.deepEqual(calls[0]?.body, ['/a', '/b'])
    assert.equal(points[0]?.value, 1)
    assert.equal(points[0]?.timestampMs, 123)
  } finally {
    restore()
  }
})

test('buildHistoryRequest supports field, fill, groupBy and desc order', () => {
  const request = buildHistoryRequest({
    alias: 'SA00001',
    field: 'temp',
    limit: 20000,
    order: 'desc',
    fill: 'previous',
    groupBy: '5s,1s',
  })
  assert.deepEqual(request.select, ['SA00001.temp'])
  assert.equal(request.limit, 10000)
  assert.equal(request.order, 'desc')
  assert.deepEqual(request.fill, { strategy: 'previous' })
  assert.deepEqual(request.groupBy, { time: '5s,1s' })
  assert.equal(request.where, undefined)
})

test('buildWriteFrames rejects unresolved paths explicitly', () => {
  assert.throws(
    () => buildWriteFrames([{ path: '/missing', value: 1 }], new Map(), 'value'),
    /无法解析位号别名/,
  )
})

test('describe uses byPath first and falls back when record is empty', async () => {
  let respondEmpty = true
  const { calls, restore } = await mockFetchSequence([], () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(respondEmpty ? {} : { data: { path: '/a', pathType: 2 } }),
  }))
  try {
    const adapter = new SuposAdapter(config)
    await adapter.describe('/a')
    assert.equal(calls.length, 2)
    assert.match(calls[0]!.url, /\/open-api\/uns\/file\/byPath\?path=%2Fa$/)
    assert.match(calls[1]!.url, /\/open-api\/uns\/file\/%2Fa$/)

    respondEmpty = false
    calls.length = 0
    const node = await adapter.describe('/a')
    assert.equal(calls.length, 1)
    assert.equal(node.path, '/a')
    assert.equal(node.kind, 'file')
  } finally {
    restore()
  }
})

test('non-ok responses throw with status and body snippet', async () => {
  const { restore } = await mockFetchSequence([], () => ({
    ok: false,
    status: 500,
    text: async () => 'boom',
  }))
  try {
    const adapter = new SuposAdapter(config)
    await assert.rejects(adapter.read(['/a']), /HTTP 500: boom/)
  } finally {
    restore()
  }
})
