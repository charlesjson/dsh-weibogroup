import z from '@deepseek-ai/schemastery';
export declare const DEFAULT_IMAGE_TIMEOUT_MS = 90000;
export declare const DEFAULT_EXPORT_TIMEOUT_MS = 120000;
export declare const DEFAULT_MAX_EXPORT_BYTES: number;
export interface Config {
    connectionFile: string;
    timeoutMs: number;
    maxResponseBytes: number;
    maxMessages: number;
    postTimeoutMs?: number;
    exportTimeoutMs?: number;
    maxExportBytes?: number;
    imageTimeoutMs?: number;
    maxImageBytes?: number;
}
export declare const Config: z<Config>;
export declare function validateConfig(config: Config): void;
/** Collector-backed post reads may wait up to 45 seconds in the account queue. */
export declare function archiveTimeout(name: string, config: Config): number;
