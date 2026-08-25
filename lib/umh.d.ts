import type { UmhConfig, UnsAdapter, UnsNodeInfo, UnsPoint, UnsTreeNode, UnsWriteEntry } from './types.js';
export interface ParsedTopic {
    path: string;
    location: string[];
    contract?: string;
    tagParts: string[];
}
export declare function parseTopic(topic: string): ParsedTopic;
export declare function fullTopic(path: string): string;
export interface KafkaClientConfig {
    clientId: string;
    brokers: string[];
    requestTimeout?: number;
    retry?: {
        retries: number;
    };
    ssl?: boolean | {
        rejectUnauthorized?: boolean;
    };
    sasl?: {
        mechanism: 'plain' | 'scram-sha-256' | 'scram-sha-512';
        username: string;
        password: string;
    };
}
export declare function buildClientConfig(config: UmhConfig): KafkaClientConfig;
export declare function parsePayload(value: Buffer): {
    value: unknown;
    timestampMs?: number;
};
interface TreeNode {
    name: string;
    path: string;
    kind: 'folder' | 'topic';
    contract?: string;
    children: Map<string, TreeNode>;
}
export declare function toTreeNodes(node: TreeNode): UnsTreeNode;
export declare class UmhAdapter implements UnsAdapter {
    private readonly config;
    private kafka;
    constructor(config: UmhConfig);
    private client;
    private listUnsTopics;
    browse(prefix: string | undefined, limit: number): Promise<UnsNodeInfo[]>;
    browseChildren(parent: string | undefined, limit: number): Promise<UnsNodeInfo[]>;
    browseTree(maxDepth: number, maxNodes: number): Promise<UnsTreeNode[]>;
    describe(path: string): Promise<UnsNodeInfo>;
    read(paths: string[]): Promise<UnsPoint[]>;
    write(path: string, value: unknown, timestampMs?: number): Promise<void>;
    writeMany(entries: UnsWriteEntry[]): Promise<number>;
    history(): Promise<UnsPoint[]>;
    watch(topics: string[], durationMs: number, limit: number): Promise<UnsPoint[]>;
    private consumeOnce;
}
export {};
