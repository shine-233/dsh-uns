import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { SuposAdmin, UnsConfig } from './types.js'
import { SuposAdapter } from './supos.js'
import { UmhAdapter } from './umh.js'
import { buildAdminTool, buildTools } from './tool-defs.js'
import type { DefineToolFn } from './tool-defs.js'

export const name = 'dsh-uns'

export const inject = ['tools']

export interface Config extends UnsConfig {}

export const Config: z<UnsConfig> = z.object({
  provider: z.union(['supos', 'umh']).default('supos'),
  supos: z.object({
    apiUrl: z.string().default('http://localhost'),
    apiKey: z.string().default(''),
    timeoutMs: z.number().default(15000),
    writeField: z.string().default('value'),
  }),
  umh: z.object({
    brokers: z.array(z.string()).default(['127.0.0.1:9092']),
    schemaRegistryUrl: z.string().default('http://127.0.0.1:8081'),
    clientId: z.string().default('dsh-uns'),
    requestTimeoutMs: z.number().default(10000),
    sasl: z.object({
      mechanism: z.union(['plain', 'scram-sha-256', 'scram-sha-512']).default('plain'),
      username: z.string().default(''),
      password: z.string().default(''),
    }),
    tls: z.any(),
  }),
  enableManagement: z.any().default(false),
})

export function apply(ctx: Context, config: UnsConfig) {
  const adapter = config.provider === 'umh' ? new UmhAdapter(config.umh) : new SuposAdapter(config.supos)
  const tools = buildTools(adapter, defineTool as unknown as DefineToolFn)
  if (config.enableManagement && config.provider === 'supos') {
    tools.push(buildAdminTool(adapter as unknown as SuposAdmin, defineTool as unknown as DefineToolFn))
  }
  for (const tool of tools) {
    ctx.tools.register(tool)
  }
  ctx.logger.info(`[${name}] provider=%s tools=%d management=%s ready`, config.provider, tools.length, String(config.enableManagement && config.provider === 'supos'))
}
