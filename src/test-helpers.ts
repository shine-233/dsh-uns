export interface RecordedCall {
  url: string
  method: string
  body: unknown
}

export interface MockedFetch {
  calls: RecordedCall[]
  restore(): void
}

export type CustomResponder = (
  callIndex: number,
) => { ok: boolean; status: number; text(): Promise<string> } | undefined

export function mockFetchSequence(payloads: unknown[], custom?: CustomResponder): MockedFetch {
  const calls: RecordedCall[] = []
  const original = globalThis.fetch
  globalThis.fetch = (async (url: RequestInfo | URL, req?: RequestInit) => {
    const index = calls.length
    const rawBody = typeof req?.body === 'string' ? req.body : undefined
    calls.push({
      url: String(url),
      method: req?.method ?? 'GET',
      body: rawBody === undefined ? undefined : (JSON.parse(rawBody) as unknown),
    })
    const override = custom?.(index)
    if (override) return override as unknown as Response
    const payload = payloads[index] ?? {}
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(payload),
    } as unknown as Response
  }) as typeof fetch
  return {
    calls,
    restore: () => {
      globalThis.fetch = original
    },
  }
}
