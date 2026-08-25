export function mockFetchSequence(payloads, custom) {
    const calls = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (url, req) => {
        const index = calls.length;
        const rawBody = typeof req?.body === 'string' ? req.body : undefined;
        calls.push({
            url: String(url),
            method: req?.method ?? 'GET',
            body: rawBody === undefined ? undefined : JSON.parse(rawBody),
        });
        const override = custom?.(index);
        if (override)
            return override;
        const payload = payloads[index] ?? {};
        return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify(payload),
        };
    });
    return {
        calls,
        restore: () => {
            globalThis.fetch = original;
        },
    };
}
