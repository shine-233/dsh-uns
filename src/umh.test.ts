import test from 'node:test'
import assert from 'node:assert/strict'
import { buildClientConfig, fullTopic, parsePayload, parseTopic } from './umh.js'
import type { UmhConfig } from './types.js'

const baseConfig: UmhConfig = {
  brokers: ['127.0.0.1:9092'],
  schemaRegistryUrl: 'http://registry.test',
  clientId: 'dsh-uns-test',
  requestTimeoutMs: 1000,
}

test('parseTopic extracts contract segment', () => {
  assert.equal(parseTopic('umh.v1.plant.area._raw.temp').contract, '_raw')
  assert.equal(parseTopic('umh.v1.plant.area._timeseries-number_v1.temp').contract, '_timeseries-number_v1')
})

test('parseTopic splits location chain and tag parts', () => {
  const parsed = parseTopic('umh.v1.enterprise.site.area._raw.line1.temp')
  assert.deepEqual(parsed.location, ['enterprise', 'site', 'area'])
  assert.deepEqual(parsed.tagParts, ['line1', 'temp'])
})

test('parseTopic returns undefined contract for non-contract topics', () => {
  assert.equal(parseTopic('umh.v1.plant.area.temp').contract, undefined)
})

test('parseTopic keeps non-prefixed topics intact', () => {
  const parsed = parseTopic('custom.topic')
  assert.equal(parsed.path, 'custom.topic')
  assert.equal(parsed.contract, undefined)
})

test('fullTopic is idempotent on prefixed paths', () => {
  assert.equal(fullTopic('plant.area.temp'), 'umh.v1.plant.area.temp')
  assert.equal(fullTopic('umh.v1.plant.area.temp'), 'umh.v1.plant.area.temp')
})

test('parsePayload unwraps umh value envelopes', () => {
  const payload = Buffer.from(JSON.stringify({ timestamp_ms: 1700000000000, value: 42 }))
  assert.deepEqual(parsePayload(payload), { value: 42, timestampMs: 1700000000000 })
})

test('parsePayload passes objects without value field through', () => {
  const payload = Buffer.from(JSON.stringify({ temperature: 21.5 }))
  assert.deepEqual(parsePayload(payload), { value: { temperature: 21.5 } })
})

test('parsePayload falls back to raw string for invalid JSON', () => {
  assert.deepEqual(parsePayload(Buffer.from('not-json')), { value: 'not-json' })
})

test('buildClientConfig omits auth when unconfigured', () => {
  const client = buildClientConfig(baseConfig)
  assert.equal(client.sasl, undefined)
  assert.equal(client.ssl, undefined)
  assert.equal(client.requestTimeout, 1000)
  assert.deepEqual(client.brokers, ['127.0.0.1:9092'])
})

test('buildClientConfig maps tls boolean and object forms', () => {
  assert.equal(buildClientConfig({ ...baseConfig, tls: true }).ssl, true)
  assert.equal(buildClientConfig({ ...baseConfig, tls: false }).ssl, false)
  const strict = buildClientConfig({ ...baseConfig, tls: { rejectUnauthorized: false } })
  assert.deepEqual(strict.ssl, { rejectUnauthorized: false })
})

test('buildClientConfig enables ssl implicitly with sasl and passes mechanism', () => {
  const client = buildClientConfig({
    ...baseConfig,
    sasl: { mechanism: 'scram-sha-256', username: 'u', password: 'p' },
  })
  assert.deepEqual(client.sasl, { mechanism: 'scram-sha-256', username: 'u', password: 'p' })
  assert.equal(client.ssl, true)
})

test('buildClientConfig respects explicit tls=false alongside sasl', () => {
  const client = buildClientConfig({
    ...baseConfig,
    tls: { rejectUnauthorized: false },
    sasl: { mechanism: 'plain', username: 'u', password: 'p' },
  })
  assert.deepEqual(client.ssl, { rejectUnauthorized: false })
})
