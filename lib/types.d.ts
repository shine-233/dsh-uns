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
    enableManagement: boolean;
}
export interface FieldDefInput {
    name: string;
    type: string;
    unit?: string;
    displayName?: string;
    remark?: string;
    unique?: boolean;
    [key: string]: unknown;
}
export interface NodeCreateInput {
    name: string;
    alias?: string;
    displayName?: string;
    parentAlias?: string;
    description?: string;
    dataType?: number;
    templateAlias?: string;
    fields?: FieldDefInput[];
    persistence?: boolean;
    dashBoard?: boolean;
    addFlow?: boolean;
}
export interface NodeUpdateInput {
    name?: string;
    displayName?: string;
    parentAlias?: string;
    description?: string;
    fields?: FieldDefInput[];
}
export type SchemaTarget = 'folder' | 'file' | 'template' | 'label';
export interface BlobQueryCondition {
    fieldName: string;
    value: string;
}
export interface SuposAdmin {
    getSchema(target: SchemaTarget): Promise<unknown>;
    createFolder(input: NodeCreateInput): Promise<unknown>;
    createFile(input: NodeCreateInput): Promise<unknown>;
    updateNode(kind: 'folder' | 'file', alias: string, input: NodeUpdateInput): Promise<unknown>;
    removeNodes(aliases: string[]): Promise<unknown>;
    listTemplates(key: string | undefined, limit: number): Promise<unknown>;
    getTemplate(alias: string): Promise<unknown>;
    createTemplate(input: {
        name: string;
        alias?: string;
        description?: string;
        fields?: FieldDefInput[];
    }): Promise<unknown>;
    updateTemplate(alias: string, input: {
        name?: string;
        description?: string;
        fields?: FieldDefInput[];
    }): Promise<unknown>;
    deleteTemplate(alias: string): Promise<unknown>;
    listLabels(key: string | undefined, limit: number): Promise<unknown>;
    createLabel(labelName: string): Promise<unknown>;
    updateLabel(id: string, labelName: string): Promise<unknown>;
    deleteLabel(id: string): Promise<unknown>;
    makeLabels(fileAlias: string, labelNames: string[]): Promise<unknown>;
    cancelLabels(alias: string, labelNames: string[]): Promise<unknown>;
    queryBlob(fileAlias: string, eqConditions: BlobQueryCondition[]): Promise<unknown>;
    eventSubscribe(topics: string[], durationMs: number, limit: number): Promise<unknown[]>;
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
