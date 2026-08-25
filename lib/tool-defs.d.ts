import type { UnsAdapter } from './types.js';
export interface ToolDefinitionLike {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
    output: unknown;
    execute(args: Record<string, unknown>): Promise<unknown>;
}
export type DefineToolFn = <T extends ToolDefinitionLike>(definition: T) => T;
export declare function buildTools(adapter: UnsAdapter, defineTool: DefineToolFn): ToolDefinitionLike[];
