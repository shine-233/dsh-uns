const UMH_PREFIX = 'umh.v1.';
export function parseTopic(topic) {
    if (!topic.startsWith(UMH_PREFIX))
        return { path: topic, location: [topic], contract: undefined, tagParts: [] };
    const rest = topic.slice(UMH_PREFIX.length);
    const segments = rest.split('.');
    const contractIndex = segments.findIndex((segment) => segment.startsWith('_'));
    if (contractIndex < 0) {
        return { path: topic, location: segments, contract: undefined, tagParts: [] };
    }
    return {
        path: topic,
        location: segments.slice(0, contractIndex),
        contract: segments[contractIndex],
        tagParts: segments.slice(contractIndex + 1),
    };
}
export function fullTopic(path) {
    return path.startsWith(UMH_PREFIX) ? path : `${UMH_PREFIX}${path}`;
}
export function buildClientConfig(config) {
    const client = {
        clientId: config.clientId,
        brokers: config.brokers,
        requestTimeout: config.requestTimeoutMs,
        retry: { retries: 2 },
    };
    if (config.tls !== undefined) {
        client.ssl = typeof config.tls === 'boolean' ? config.tls : { rejectUnauthorized: config.tls.rejectUnauthorized ?? true };
    }
    if (config.sasl && config.sasl.username) {
        client.sasl = {
            mechanism: config.sasl.mechanism,
            username: config.sasl.username,
            password: config.sasl.password,
        };
        if (client.ssl === undefined)
            client.ssl = true;
    }
    return client;
}
export function parsePayload(value) {
    try {
        const parsed = JSON.parse(value.toString('utf8'));
        if (parsed && typeof parsed === 'object' && 'value' in parsed) {
            return {
                value: parsed.value,
                timestampMs: typeof parsed.timestamp_ms === 'number' ? parsed.timestamp_ms : undefined,
            };
        }
        return { value: parsed };
    }
    catch {
        return { value: value.toString('utf8') };
    }
}
function insertTopic(root, topic) {
    const parsed = parseTopic(topic);
    let node = root;
    const chain = [...parsed.location];
    if (parsed.contract !== undefined)
        chain.push(parsed.contract);
    for (let i = 0; i < chain.length; i += 1) {
        const segment = chain[i];
        const isContract = i === chain.length - 1 && parsed.contract !== undefined;
        let child = node.children.get(segment);
        if (!child) {
            child = {
                name: segment,
                path: `umh.v1.${chain.slice(0, i + 1).join('.')}`,
                kind: 'folder',
                contract: isContract ? segment : undefined,
                children: new Map(),
            };
            node.children.set(segment, child);
        }
        node = child;
    }
    for (let i = 0; i < parsed.tagParts.length; i += 1) {
        const part = parsed.tagParts[i];
        const isLeaf = i === parsed.tagParts.length - 1;
        let child = node.children.get(part);
        if (!child) {
            child = {
                name: part,
                path: isLeaf ? topic : `${node.path}.${part}`,
                kind: isLeaf ? 'topic' : 'folder',
                children: new Map(),
            };
            node.children.set(part, child);
        }
        node = child;
    }
}
export function toTreeNodes(node) {
    const children = [...node.children.values()].sort((a, b) => a.name.localeCompare(b.name)).map(toTreeNodes);
    const info = { path: node.path, kind: node.kind === 'topic' ? 'topic' : 'folder' };
    if (node.contract !== undefined)
        info.contract = node.contract;
    if (children.length > 0)
        info.children = children;
    return info;
}
export class UmhAdapter {
    config;
    kafka = null;
    constructor(config) {
        this.config = config;
    }
    async client() {
        if (!this.kafka) {
            const { Kafka: Client } = await import('kafkajs');
            this.kafka = new Client(buildClientConfig(this.config));
        }
        return this.kafka;
    }
    async listUnsTopics() {
        const admin = (await this.client()).admin();
        await admin.connect();
        try {
            const topics = await admin.listTopics();
            return topics.filter((topic) => topic.startsWith(UMH_PREFIX)).sort();
        }
        finally {
            await admin.disconnect();
        }
    }
    async browse(prefix, limit) {
        let topics = await this.listUnsTopics();
        if (prefix !== undefined && prefix.length > 0) {
            const normalized = fullTopic(prefix);
            topics = topics.filter((topic) => topic.startsWith(normalized));
        }
        return topics.slice(0, limit).map((topic) => {
            const parsed = parseTopic(topic);
            return { path: parsed.path, kind: 'topic', contract: parsed.contract };
        });
    }
    async browseChildren(parent, limit) {
        const topics = await this.listUnsTopics();
        const prefix = parent !== undefined && parent.length > 0 ? fullTopic(parent) : UMH_PREFIX;
        const direct = new Set();
        for (const topic of topics) {
            if (!topic.startsWith(prefix))
                continue;
            const rest = topic.slice(prefix.length).replace(/^\./, '');
            if (rest.length === 0)
                continue;
            direct.add(rest.split('.')[0]);
        }
        return [...direct]
            .sort()
            .slice(0, limit)
            .map((name) => {
            const childPath = `${prefix.replace(/\.$/, '')}.${name}`;
            const isTopicName = topics.includes(childPath);
            return {
                path: childPath,
                kind: isTopicName ? 'topic' : 'folder',
                contract: name.startsWith('_') ? name : undefined,
            };
        });
    }
    async browseTree(maxDepth, maxNodes) {
        const topics = await this.listUnsTopics();
        const root = { name: 'umh.v1', path: 'umh.v1', kind: 'folder', children: new Map() };
        let inserted = 0;
        for (const topic of topics) {
            if (inserted >= maxNodes)
                break;
            insertTopic(root, topic);
            inserted += 1;
        }
        const pruned = toTreeNodes(root);
        const depthPrune = (nodes, depth) => nodes.map((node) => {
            if (depth >= maxDepth) {
                const { children: _children, ...rest } = node;
                void _children;
                return rest;
            }
            if (node.children)
                node.children = depthPrune(node.children, depth + 1);
            return node;
        });
        return depthPrune(pruned.children ?? [], 1);
    }
    async describe(path) {
        const topic = fullTopic(path);
        const parsed = parseTopic(topic);
        const segments = topic.split('.');
        const contractSegment = segments.find((segment) => segment.startsWith('_'));
        let schemaSummary;
        if (contractSegment && contractSegment !== '_raw') {
            const subject = `${contractSegment}-timeseries-number`;
            const response = await fetch(`${this.config.schemaRegistryUrl.replace(/\/+$/, '')}/subjects/${encodeURIComponent(subject)}/versions/latest`);
            if (response.ok)
                schemaSummary = await response.json();
        }
        return {
            path: topic,
            kind: 'topic',
            contract: parsed.contract,
            fields: schemaSummary
                ? [{ name: 'schema', type: JSON.stringify(schemaSummary).slice(0, 500) }]
                : undefined,
        };
    }
    async read(paths) {
        const topics = paths.map(fullTopic);
        const admin = (await this.client()).admin();
        await admin.connect();
        const seekOffsets = new Map();
        try {
            for (const topic of topics) {
                const offsets = await admin.fetchTopicOffsets(topic);
                for (const partition of offsets) {
                    const high = Number(partition.high);
                    if (high > 0)
                        seekOffsets.set(`${topic}@${partition.partition}`, high - 1);
                }
            }
        }
        finally {
            await admin.disconnect();
        }
        return this.consumeOnce(topics, seekOffsets, 5000, topics.length);
    }
    async write(path, value, timestampMs) {
        await this.writeMany([{ path, value, timestampMs }]);
    }
    async writeMany(entries) {
        const producer = (await this.client()).producer();
        await producer.connect();
        try {
            const byTopic = new Map();
            for (const entry of entries) {
                const topic = fullTopic(entry.path);
                const bucket = byTopic.get(topic);
                if (bucket)
                    bucket.push(entry);
                else
                    byTopic.set(topic, [entry]);
            }
            for (const [topic, bucket] of byTopic.entries()) {
                await producer.send({
                    topic,
                    messages: bucket.map((entry) => ({
                        value: JSON.stringify({ timestamp_ms: entry.timestampMs ?? Date.now(), value: entry.value }),
                    })),
                });
            }
        }
        finally {
            await producer.disconnect();
        }
        return entries.length;
    }
    async history() {
        throw new Error('UMH Core does not store history itself; deploy the TimescaleDB historian and query it via SQL, or use uns_watch for live data');
    }
    async watch(topics, durationMs, limit) {
        return this.consumeOnce(topics.map(fullTopic), undefined, durationMs, limit);
    }
    consumeOnce(topics, seekOffsets, durationMs, limit) {
        return new Promise(async (resolve, reject) => {
            const consumer = (await this.client()).consumer({ groupId: `dsh-uns-${Date.now()}`, minBytes: 1 });
            const points = [];
            let settled = false;
            const finish = () => {
                if (settled)
                    return;
                settled = true;
                resolve(points.slice(0, limit));
                consumer.disconnect().catch(() => { });
            };
            const timer = setTimeout(finish, Math.max(durationMs, 500));
            try {
                await consumer.subscribe({ topics, fromBeginning: false });
                if (seekOffsets) {
                    for (const [key, offset] of seekOffsets) {
                        const atIndex = key.lastIndexOf('@');
                        const topic = key.slice(0, atIndex);
                        const partition = Number(key.slice(atIndex + 1));
                        if (offset >= 0)
                            await consumer.seek({ topic, partition, offset: String(offset) });
                    }
                }
                await consumer.run({
                    eachMessage: async ({ topic, message }) => {
                        if (!message.value)
                            return;
                        const parsed = parsePayload(message.value);
                        points.push({
                            path: topic,
                            value: parsed.value,
                            timestampMs: parsed.timestampMs ?? (message.timestamp ? Number(message.timestamp) : undefined),
                        });
                        if (points.length >= limit) {
                            clearTimeout(timer);
                            finish();
                        }
                    },
                });
            }
            catch (error) {
                clearTimeout(timer);
                if (!settled) {
                    settled = true;
                    reject(error instanceof Error ? error : new Error(String(error)));
                }
            }
        });
    }
}
