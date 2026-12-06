import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
const context = new AsyncLocalStorage<string>();
export function traceId(): string {
    return context.getStore() || randomUUID();
}
export function withTrace<T>(
    id: string,
    callback: () => T
): T {
    return context.run(id, callback);
}
export function traceLog(
    event: string,
    fields: Record<string, unknown> = {}
) {
    console.log(JSON.stringify({
        ...fields,
        event,
        correlationId: traceId()
    }));
}