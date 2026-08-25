export interface UnsPoint {
    path: string;
    value: unknown;
    timestampMs?: number;
    quality?: unknown;
    raw?: unknown;
}
export type UnsNodeKind = 'folder' | 'file' | 'template' | 'topic';
export interface UnsNodeInfo {
    path: string;
    id?: string;
    alias?: string;
    kind?: UnsNodeKind;
    fields?: UnsFieldDef[];
    contract?: string;
}
export interface UnsTreeNode extends UnsNodeInfo {
    children?: UnsTreeNode[];
}
export interface UnsFieldDef {
    name: string;
    type?: string;
    unit?: string;
}
export interface UnsWriteEntry {
    path: string;
    value: unknown;
    timestampMs?: number;
    field?: string;
}
export interface SuposConfig {
    apiUrl: string;
    apiKey: string;
    mqttUrl?: string;
    timeoutMs: number;
    writeField: string;
}
export interface UmhSaslConfig {
    mechanism: 'plain' | 'scram-sha-256' | 'scram-sha-512';
    username: string;
    password: string;
}
export interface UmhTlsConfig {
    rejectUnauthorized?: boolean;
}
export interface UmhConfig {
    brokers: string[];
    schemaRegistryUrl: string;
    clientId: string;
    requestTimeoutMs: number;
    sasl?: UmhSaslConfig;
    tls?: boolean | UmhTlsConfig;
}
export interface UnsConfig {
    provider: 'supos' | 'umh';
    supos: SuposConfig;
    umh: UmhConfig;
}
export interface UnsBrowseOptions {
    prefix?: string;
    limit: number;
    mode?: 'search' | 'children' | 'tree';
    parent?: string;
    maxDepth?: number;
}
export interface UnsAdapter {
    browse(prefix: string | undefined, limit: number): Promise<UnsNodeInfo[]>;
    browseChildren(parent: string | undefined, limit: number): Promise<UnsNodeInfo[]>;
    browseTree(maxDepth: number, maxNodes: number): Promise<UnsTreeNode[]>;
    read(paths: string[]): Promise<UnsPoint[]>;
    write(path: string, value: unknown, timestampMs: number | undefined, field: string | undefined): Promise<void>;
    writeMany(entries: UnsWriteEntry[]): Promise<number>;
    history(path: string, startMs: number | undefined, endMs: number | undefined, limit: number): Promise<UnsPoint[]>;
    watch(topics: string[], durationMs: number, limit: number): Promise<UnsPoint[]>;
    describe(path: string): Promise<UnsNodeInfo>;
}
