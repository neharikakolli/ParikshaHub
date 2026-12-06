import {generateOMR} from './omr-image.js';
import QRCode from 'qrcode';
export function registerScanningHub(route: any) {
    route('post', '/hub/upload', async (r: any) => {
        const {
            id,
            shift = '1',
            interrupt = false,
            duplicate = false,
            seed = 42
        } = r.body;
        if (typeof id !== 'string' || !id.trim()) {
            throw Error('Sheet ID required');
        }
        const options = ['A', 'B', 'C', 'D', null];
        let state = Number(seed) >>> 0;
        const answers = Array.from({ length: 150 }, () => {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
            return options[state % options.length];
        });
        const parts = [
            answers.slice(0, 50),
            answers.slice(50, 100),
            answers.slice(100, 150)
        ];
        async function send(path: string, body: any) {
            const response = await fetch(
                'http://scoring:3000' + path,
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: r.headers.authorization,
                        'X-Correlation-ID': r.correlationId || r.headers['x-correlation-id'] || globalThis.crypto.randomUUID()
                    },
                    body: JSON.stringify(body)
                }
            );
            if (!response.ok) {
                throw Error(await response.text());
            }
            return response.json();
        }
                const image = r.body.image ||
            generateOMR(id,shift,answers);
        await send('/upload/image',{id,image});for (let i = 0; i < parts.length; i++) {
            await send('/upload/part', {
                id,
                part: i,
                data: parts[i]
            });
            if (duplicate) {
                await send('/upload/part', {
                    id,
                    part: i,
                    data: parts[i]
                });
            }
            if (interrupt && i === 0) {
                return {
                    status: 'Interrupted',
                    uploadedParts: 1,
                    totalParts: 3
                };
            }
        }
        await send('/upload/finish', {
            id,
            parts: 3,
            shift
        });
        return {
            status: 'Completed',
            id,
            shift,
            questions: 150
        };
    });
}
