const MAX_BATCH = 100;
export function unwrapArray(payload) {
    if (Array.isArray(payload))
        return payload;
    if (payload && typeof payload === 'object') {
        const obj = payload;
        for (const key of ['data', 'result', 'rows', 'list', 'records']) {
            const candidate = obj[key];
            if (Array.isArray(candidate))
                return candidate;
        }
        if (obj.data && typeof obj.data === 'object')
            return unwrapArray(obj.data);
    }
    return [];
}
export function pickString(source, keys) {
    for (const key of keys) {
        const value = source[key];
        if (typeof value === 'string' && value.length > 0)
            return value;
    }
    return undefined;
}
export function pickNumber(source, keys) {
    for (const key of keys) {
        const value = source[key];
        if (typeof value === 'number' && Number.isFinite(value))
            return value;
        if (typeof value === 'string' && value.length > 0 && Number.isFinite(Number(value)))
            return Number(value);
    }
    return undefined;
}
export function toNode(record) {
    const path = pickString(record, ['path', 'fullPath', 'namePath']) ?? '';
    const alias = pickString(record, ['alias', 'pathName', 'id']);
    const id = pickNumber(record, ['id', 'parentId']);
    const pathType = typeof record.pathType === 'number' ? record.pathType : undefined;
    const kind = pathType === 0 ? 'folder' : pathType === 1 ? 'template' : pathType === 2 ? 'file' : undefined;
    const fieldsRaw = Array.isArray(record.fields) ? record.fields : [];
    const fields = fieldsRaw.map((field) => {
        const f = field;
        return {
            name: String(f.name ?? ''),
            type: typeof f.type === 'string' ? f.type : undefined,
            unit: typeof f.unit === 'string' ? f.unit : undefined,
        };
    });
    return { path, id: id !== undefined ? String(id) : alias, alias, kind, fields };
}
export function toPoint(record) {
    const path = pickString(record, ['path', 'topic', 'alias']) ?? '';
    const timeRaw = record.timeStamp ?? record.timestamp ?? record.time;
    const timestampMs = typeof timeRaw === 'number' ? timeRaw : Number(timeRaw) || undefined;
    return {
        path,
        value: record.value ?? record.currentValue ?? record,
        timestampMs,
        quality: record.status ?? record.qos,
        raw: record,
    };
}
export class SuposAdapter {
    config;
    constructor(config) {
        this.config = config;
    }
    url(path) {
        const base = this.config.apiUrl.replace(/\/+$/, '');
        return `${base}${path}`;
    }
    async call(path, method, body) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
        try {
            const response = await fetch(this.url(path), {
                method,
                headers: {
                    apikey: this.config.apiKey,
                    'Content-Type': 'application/json',
                },
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: controller.signal,
            });
            let payload = null;
            const text = await response.text();
            if (text.length > 0) {
                try {
                    payload = JSON.parse(text);
                }
                catch {
                    payload = text;
                }
            }
            if (!response.ok) {
                throw new Error(`supOS ${method} ${path} -> HTTP ${response.status}: ${text.slice(0, 400)}`);
            }
            return { ok: response.ok, status: response.status, json: async () => payload, payload };
        }
        finally {
            clearTimeout(timer);
        }
    }
    async browse(prefix, limit) {
        const body = { searchType: 1, pageNo: 1, pageSize: Math.min(limit, 1000) };
        if (prefix !== undefined && prefix.length > 0)
            body.keyword = prefix;
        const result = await this.call('/open-api/uns/condition/tree', 'POST', body);
        const rows = unwrapArray(result.payload);
        return rows.slice(0, limit).map((row) => toNode(row));
    }
    async browseChildren(parent, limit) {
        const body = { searchType: 1, pageNo: 1, pageSize: Math.min(limit, 1000) };
        if (parent !== undefined && parent.length > 0) {
            const numeric = Number(parent);
            body.parentId = Number.isFinite(numeric) && parent.trim() !== '' ? numeric : 0;
        }
        else {
            body.parentId = 0;
        }
        const result = await this.call('/open-api/uns/condition/tree', 'POST', body);
        const rows = unwrapArray(result.payload);
        return rows.slice(0, limit).map((row) => toNode(row));
    }
    async browseTree(maxDepth, maxNodes) {
        let fetched = 0;
        const walk = async (parentId, depth) => {
            if (depth > maxDepth || fetched >= maxNodes)
                return [];
            const rows = await this.browseChildren(String(parentId), Math.min(maxNodes - fetched, 1000));
            const nodes = [];
            for (const row of rows) {
                if (fetched >= maxNodes)
                    break;
                fetched += 1;
                const node = { ...row };
                const numericId = row.id !== undefined ? Number(row.id) : Number.NaN;
                if (row.kind === 'folder' && Number.isFinite(numericId)) {
                    node.children = await walk(numericId, depth + 1);
                }
                nodes.push(node);
            }
            return nodes;
        };
        return walk(0, 1);
    }
    async describe(path) {
        const encoded = encodeURIComponent(path);
        const byPath = await this.call(`/open-api/uns/file/byPath?path=${encoded}`, 'GET');
        const record = (byPath.payload && typeof byPath.payload === 'object'
            ? (byPath.payload.data ?? byPath.payload)
            : {});
        if (record.path || record.alias || record.name)
            return toNode(record);
        const fallback = await this.call(`/open-api/uns/file/${encodeURIComponent(path)}`, 'GET');
        const fallbackRecord = (fallback.payload && typeof fallback.payload === 'object'
            ? (fallback.payload.data ?? fallback.payload)
            : {});
        return toNode(fallbackRecord);
    }
    async read(paths) {
        const result = await this.call('/open-api/uns/file/current/batchQuery/byPath', 'POST', paths);
        const rows = unwrapArray(result.payload);
        return rows.map((row) => toPoint(row));
    }
    async write(path, value, timestampMs, field) {
        await this.writeMany([{ path, value, timestampMs, field }]);
    }
    async writeMany(entries) {
        if (entries.length > MAX_BATCH) {
            throw new Error(`supOS batchUpdate accepts at most ${MAX_BATCH} entries per call, got ${entries.length}`);
        }
        const payload = entries.map((entry) => {
            const fieldName = entry.field ?? this.config.writeField;
            const item = { path: entry.path };
            item[fieldName] = entry.value;
            if (entry.timestampMs !== undefined)
                item.timeStamp = entry.timestampMs;
            return item;
        });
        await this.call('/open-api/uns/file/current/batchUpdate', 'POST', payload);
        return entries.length;
    }
    async history(path, startMs, endMs, limit) {
        const body = { paths: [path], limit };
        if (startMs !== undefined)
            body.startTime = startMs;
        if (endMs !== undefined)
            body.endTime = endMs;
        const result = await this.call('/open-api/uns/file/history/batch/query', 'POST', body);
        const rows = unwrapArray(result.payload);
        return rows.map((row) => toPoint(row));
    }
    async watch(topics, durationMs, limit) {
        const mqttUrl = this.config.mqttUrl;
        if (!mqttUrl)
            throw new Error('supOS watch requires config.supos.mqttUrl (EMQX broker address)');
        const mqttModule = (await import('mqtt'));
        const connectAsync = mqttModule.connectAsync ?? mqttModule.default?.connectAsync;
        if (!connectAsync)
            throw new Error('mqtt package failed to load');
        const filters = topics.map((topic) => topic.replace(/^\/+/, ''));
        const client = await connectAsync(mqttUrl, { connectTimeout: this.config.timeoutMs });
        const points = [];
        try {
            await new Promise((resolve) => {
                const timer = setTimeout(resolve, durationMs);
                client.on('message', (topic, payload) => {
                    let parsed = payload.toString();
                    try {
                        parsed = JSON.parse(parsed);
                    }
                    catch { }
                    points.push({ path: topic, value: parsed, raw: parsed });
                    if (points.length >= limit) {
                        clearTimeout(timer);
                        resolve();
                    }
                });
                for (const filter of filters) {
                    const full = `${filter}/#`;
                    client.subscribe(full, () => { });
                    client.subscribe(filter, () => { });
                }
            });
        }
        finally {
            await client.endAsync(true);
        }
        return points.slice(0, limit);
    }
}
