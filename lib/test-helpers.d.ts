export interface RecordedCall {
    url: string;
    method: string;
    body: unknown;
}
export interface MockedFetch {
    calls: RecordedCall[];
    restore(): void;
}
export type CustomResponder = (callIndex: number) => {
    ok: boolean;
    status: number;
    text(): Promise<string>;
} | undefined;
export declare function mockFetchSequence(payloads: unknown[], custom?: CustomResponder): MockedFetch;
