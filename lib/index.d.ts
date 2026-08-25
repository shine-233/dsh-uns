import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import type { UnsConfig } from './types.js';
export declare const name = "dsh-uns";
export declare const inject: string[];
export interface Config extends UnsConfig {
}
export declare const Config: z<UnsConfig>;
export declare function apply(ctx: Context, config: UnsConfig): void;
