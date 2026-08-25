import type { BlobQueryCondition, FieldDefInput, NodeCreateInput, NodeUpdateInput, SchemaTarget, SuposAdmin, SuposConfig, UnsAdapter, UnsNodeInfo, UnsPoint, UnsTreeNode, UnsWriteEntry } from './types.js';
export declare function unwrapArray(payload: unknown): unknown[];
export declare function pickString(source: Record<string, unknown>, keys: string[]): string | undefined;
export declare function pickNumber(source: Record<string, unknown>, keys: string[]): number | undefined;
export declare function toIso(ms: number): string;
export declare function omitUndefined<T extends Record<string, unknown>>(input: T): T;
export interface SuposWriteFrame {
    alias: string;
    data: Record<string, unknown>;
}
export declare function buildWriteFrames(entries: UnsWriteEntry[], resolved: Map<string, string>, defaultField: string): SuposWriteFrame[];
export interface SuposHistoryRequest {
    select: string[];
    where?: {
        and: Record<string, Record<string, string>>;
    };
    limit: number;
    offset: number;
    order: 'asc' | 'desc';
    fill?: {
        strategy: string;
    };
    groupBy?: {
        time: string;
    };
}
export declare function buildHistoryRequest(options: {
    alias: string;
    field?: string;
    startMs?: number;
    endMs?: number;
    limit: number;
    order?: 'asc' | 'desc';
    fill?: string;
    groupBy?: string;
}): SuposHistoryRequest;
export declare function toNode(record: Record<string, unknown>): UnsNodeInfo;
export declare function toPoint(record: Record<string, unknown>): UnsPoint;
export declare class SuposAdapter implements UnsAdapter, SuposAdmin {
    private readonly config;
    private aliasCache;
    constructor(config: SuposConfig);
    private url;
    private call;
    browse(prefix: string | undefined, limit: number): Promise<UnsNodeInfo[]>;
    browseChildren(parent: string | undefined, limit: number): Promise<UnsNodeInfo[]>;
    browseTree(maxDepth: number, maxNodes: number): Promise<UnsTreeNode[]>;
    describe(path: string): Promise<UnsNodeInfo>;
    read(paths: string[]): Promise<UnsPoint[]>;
    write(path: string, value: unknown, timestampMs: number | undefined, field: string | undefined): Promise<void>;
    resolveAlias(path: string): Promise<string>;
    writeMany(entries: UnsWriteEntry[]): Promise<number>;
    history(path: string, startMs: number | undefined, endMs: number | undefined, limit: number): Promise<UnsPoint[]>;
    watch(topics: string[], durationMs: number, limit: number): Promise<UnsPoint[]>;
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
