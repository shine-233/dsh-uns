import type { SuposAdmin, UnsAdapter } from './types.js';
export interface ToolDefinitionLike {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
    output: unknown;
    execute(args: Record<string, unknown>): Promise<unknown>;
}
export type DefineToolFn = <T extends ToolDefinitionLike>(definition: T) => T;
export type AdminAction = 'get_schema' | 'create_folder' | 'create_file' | 'update_node' | 'remove_nodes' | 'list_templates' | 'describe_template' | 'create_template' | 'update_template' | 'delete_template' | 'list_labels' | 'create_label' | 'update_label' | 'delete_label' | 'make_labels' | 'cancel_labels' | 'query_blob' | 'event_subscribe';
export declare function buildAdminTool(admin: SuposAdmin, defineTool: DefineToolFn): ToolDefinitionLike;
export declare function buildTools(adapter: UnsAdapter, defineTool: DefineToolFn): ToolDefinitionLike[];
