import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAdminTool } from './tool-defs.js'
import type { DefineToolFn, ToolDefinitionLike } from './tool-defs.js'
import type { FieldDefInput, NodeCreateInput, NodeUpdateInput, SchemaTarget, SuposAdmin } from './types.js'

const identityDefine: DefineToolFn = <T,>(definition: T): T => definition

interface Recorded {
  getSchema: SchemaTarget[]
  createFolder: NodeCreateInput[]
  createFile: NodeCreateInput[]
  updateNode: Array<{ kind: string; alias: string; input: NodeUpdateInput }>
  removeNodes: string[][]
  listTemplates: Array<[string | undefined, number]>
  getTemplate: string[]
  createTemplate: Array<Record<string, unknown>>
  updateTemplate: Array<{ alias: string; input: Record<string, unknown> }>
  deleteTemplate: string[]
  listLabels: Array<[string | undefined, number]>
  createLabel: string[]
  updateLabel: Array<[string, string]>
  deleteLabel: string[]
  makeLabels: Array<[string, string[]]>
  cancelLabels: Array<[string, string[]]>
  queryBlob: Array<[string, Array<{ fieldName: string; value: string }>]>
  eventSubscribe: Array<[string[], number, number]>
}

function memoryAdmin(): { admin: SuposAdmin; recorded: Recorded } {
  const recorded: Recorded = {
    getSchema: [],
    createFolder: [],
    createFile: [],
    updateNode: [],
    removeNodes: [],
    listTemplates: [],
    getTemplate: [],
    createTemplate: [],
    updateTemplate: [],
    deleteTemplate: [],
    listLabels: [],
    createLabel: [],
    updateLabel: [],
    deleteLabel: [],
    makeLabels: [],
    cancelLabels: [],
    queryBlob: [],
    eventSubscribe: [],
  }
  const admin: SuposAdmin = {
    async getSchema(target) {
      recorded.getSchema.push(target)
      return { target }
    },
    async createFolder(input) {
      recorded.createFolder.push(input)
      return { ok: true }
    },
    async createFile(input) {
      recorded.createFile.push(input)
      return { ok: true }
    },
    async updateNode(kind, alias, input) {
      recorded.updateNode.push({ kind, alias, input })
      return { ok: true }
    },
    async removeNodes(aliases) {
      recorded.removeNodes.push(aliases)
      return { removed: aliases.length }
    },
    async listTemplates(key, limit) {
      recorded.listTemplates.push([key, limit])
      return []
    },
    async getTemplate(alias) {
      recorded.getTemplate.push(alias)
      return { alias }
    },
    async createTemplate(input) {
      recorded.createTemplate.push(input)
      return { ok: true }
    },
    async updateTemplate(alias, input) {
      recorded.updateTemplate.push({ alias, input })
      return { ok: true }
    },
    async deleteTemplate(alias) {
      recorded.deleteTemplate.push(alias)
      return { ok: true }
    },
    async listLabels(key, limit) {
      recorded.listLabels.push([key, limit])
      return []
    },
    async createLabel(labelName) {
      recorded.createLabel.push(labelName)
      return { labelName }
    },
    async updateLabel(id, labelName) {
      recorded.updateLabel.push([id, labelName])
      return { ok: true }
    },
    async deleteLabel(id) {
      recorded.deleteLabel.push(id)
      return { ok: true }
    },
    async makeLabels(fileAlias, labelNames) {
      recorded.makeLabels.push([fileAlias, labelNames])
      return { ok: true }
    },
    async cancelLabels(alias, labelNames) {
      recorded.cancelLabels.push([alias, labelNames])
      return { ok: true }
    },
    async queryBlob(fileAlias, eqConditions) {
      recorded.queryBlob.push([fileAlias, eqConditions])
      return { datas: [] }
    },
    async eventSubscribe(topics, durationMs, limit) {
      recorded.eventSubscribe.push([topics, durationMs, limit])
      return [{ topic: topics[0], payload: 1 }]
    },
  }
  return { admin, recorded }
}

function setup() {
  const { admin, recorded } = memoryAdmin()
  const tool = buildAdminTool(admin, identityDefine) as ToolDefinitionLike
  const run = (args: Record<string, unknown>) => tool.execute(args) as Promise<string>
  return { tool, recorded, run }
}

test('admin tool is named uns_admin and declares action enum', () => {
  const { tool } = setup()
  assert.equal(tool.name, 'uns_admin')
  assert.match(String(tool.description), /destructive/)
})

test('get_schema dispatches target', async () => {
  const { recorded, run } = setup()
  const out = JSON.parse(await run({ action: 'get_schema', target: 'file' })) as { target: string }
  assert.deepEqual(recorded.getSchema, ['file'])
  assert.equal(out.target, 'file')
  await assert.rejects(run({ action: 'get_schema' }), /target=/)
})

test('create_file passes dataType and fields through', async () => {
  const { recorded, run } = setup()
  const fields: FieldDefInput[] = [{ name: 'temp', type: 'float', unit: 'C' }]
  await run({ action: 'create_file', name: '温度', parentAlias: 'SAF01', dataType: 1, fields })
  const input = recorded.createFile[0]!
  assert.equal(input.name, '温度')
  assert.equal(input.parentAlias, 'SAF01')
  assert.equal(input.dataType, 1)
  assert.deepEqual(input.fields, fields)
})

test('create_folder defaults displayName to name', async () => {
  const { recorded, run } = setup()
  await run({ action: 'create_folder', name: '车间B' })
  assert.equal(recorded.createFolder[0]!.displayName, '车间B')
})

test('update_node requires folder|file target and alias', async () => {
  const { recorded, run } = setup()
  await run({ action: 'update_node', target: 'file', alias: 'SA9', fields: [{ name: 'v', type: 'int' }] })
  assert.equal(recorded.updateNode[0]!.kind, 'file')
  assert.equal(recorded.updateNode[0]!.alias, 'SA9')
  await assert.rejects(run({ action: 'update_node', target: 'label', alias: 'x' }), /folder.*file/)
  await assert.rejects(run({ action: 'update_node', target: 'file' }), /alias 参数缺失/)
})

test('remove_nodes forwards alias list', async () => {
  const { recorded, run } = setup()
  const out = JSON.parse(await run({ action: 'remove_nodes', aliases: ['SA1', 'SA2'] })) as { removed: number }
  assert.deepEqual(recorded.removeNodes, [['SA1', 'SA2']])
  assert.equal(out.removed, 2)
})

test('template lifecycle actions dispatch with paging defaults', async () => {
  const { recorded, run } = setup()
  await run({ action: 'list_templates', key: '泵' })
  assert.deepEqual(recorded.listTemplates, [['泵', 50]])
  await run({ action: 'describe_template', alias: 'TP1' })
  assert.deepEqual(recorded.getTemplate, ['TP1'])
  await run({ action: 'create_template', name: '泵模板', fields: [{ name: 'v', type: 'int' }] })
  assert.equal(recorded.createTemplate[0]!.name, '泵模板')
  await run({ action: 'update_template', alias: 'TP1', description: 'x' })
  assert.deepEqual(recorded.updateTemplate[0], { alias: 'TP1', input: { description: 'x' } })
  await run({ action: 'delete_template', alias: 'TP1' })
  assert.deepEqual(recorded.deleteTemplate, ['TP1'])
})

test('label lifecycle and apply/cancel dispatch', async () => {
  const { recorded, run } = setup()
  await run({ action: 'create_label', labelName: '重点设备' })
  assert.deepEqual(recorded.createLabel, ['重点设备'])
  await run({ action: 'update_label', id: '3', labelName: ' renamed ' })
  assert.deepEqual(recorded.updateLabel, [['3', ' renamed ']])
  await run({ action: 'delete_label', id: '3' })
  assert.deepEqual(recorded.deleteLabel, ['3'])
  await run({ action: 'make_labels', fileAlias: 'SA7', labelNames: ['a', 'b'] })
  assert.deepEqual(recorded.makeLabels, [['SA7', ['a', 'b']]])
  await run({ action: 'cancel_labels', alias: 'SA7', labelNames: ['a'] })
  assert.deepEqual(recorded.cancelLabels, [['SA7', ['a']]])
})

test('unknown action and missing params fail loudly', async () => {
  const { run } = setup()
  await assert.rejects(run({ action: 'nope' }), /未知 uns_admin action/)
  await assert.rejects(run({ action: 'create_label' }), /labelName 参数缺失/)
})

test('query_blob forwards fileAlias and equality conditions', async () => {
  const { recorded, run } = setup()
  const out = JSON.parse(await run({
    action: 'query_blob',
    fileAlias: 'SA8',
    eqConditions: [{ fieldName: 'name', value: 'x' }],
  })) as { datas: unknown[] }
  assert.deepEqual(recorded.queryBlob, [['SA8', [{ fieldName: 'name', value: 'x' }]]])
  assert.deepEqual(out.datas, [])
  await assert.rejects(run({ action: 'query_blob' }), /fileAlias 参数缺失/)
})

test('event_subscribe forwards topics with window defaults', async () => {
  const { recorded, run } = setup()
  const out = JSON.parse(await run({ action: 'event_subscribe', topics: ['ext.a', 'ext.b'] })) as unknown[]
  assert.deepEqual(recorded.eventSubscribe, [[['ext.a', 'ext.b'], 3000, 50]])
  assert.equal(out.length, 1)
})
