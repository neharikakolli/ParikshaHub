import { createHash, createHmac } from 'node:crypto';
const hash = (value: string) =>
    createHash('sha256').update(value).digest('hex');
export function registerNotificationRoutes(
    route: any,
    q: any,
    role: string
) {
    if (role === 'simulator') {
        route('post', '/notify/send', async (r: any) => {
            const { id, channel } = r.body;
            if (!id || !['sms','whatsapp','department'].includes(channel)) {
                throw Error('Invalid notification');
            }
            const delivered =
                channel !== 'sms' ||
                parseInt(hash(id).slice(0,8),16) % 100 >= 2;
            await q(`
                INSERT INTO simulator.deliveries
                (id,channel,delivered)
                VALUES($1,$2,$3)
                ON CONFLICT(id) DO NOTHING
            `, [id,channel,delivered]);
            return { accepted: true };
        });
        route('post', '/notify/status', async (r: any) => {
            const result = await q(`
                SELECT delivered
                FROM simulator.deliveries
                WHERE id=$1
            `, [r.body.id]);
            return {
                delivered: result.rows[0]?.delivered ?? false
            };
        });
        route('post', '/notify/department', async (r: any) => {
            const expected = createHmac(
                'sha256',
                process.env.DEMO_TOKEN!
            ).update(JSON.stringify(r.body.payload)).digest('hex');
            if (expected !== r.body.signature) {
                throw Error('Invalid department signature');
            }
            await q(`
                INSERT INTO simulator.deliveries
                (id,channel,delivered)
                VALUES($1,'department',true)
                ON CONFLICT(id) DO NOTHING
            `, [r.body.id]);
            return { accepted: true };
        });
    }
    if (role === 'scoring') {
        route('post', '/notifications/start', async (r: any) => {
            const { version } = r.body;
            const result = await q(`
                SELECT data FROM scoring.publications
                WHERE version=$1 AND release_at <= NOW()
            `, [version]);
            if (!result.rowCount) {
                throw Error('Published result required');
            }
            for (const candidate of result.rows[0].data) {
                await q(`
                    INSERT INTO scoring.notifications
                    (id,candidate_id,version,channel)
                    VALUES($1,$2,$3,'sms')
                    ON CONFLICT DO NOTHING
                `, [
                    hash(JSON.stringify([candidate.id,version,'sms'])),
                    candidate.id,
                    version
                ]);
            }
            return { queued: result.rows[0].data.length };
        });
        route('get', '/notifications/status', async () => {
            return (await q(`
                SELECT channel,status,COUNT(*) AS count
                FROM scoring.notifications
                GROUP BY channel,status
            `)).rows;
        });
        let running = false;
        setInterval(async () => {
            if (running) return;
            running = true;
            try {
                const rows = (await q(`
                    SELECT * FROM scoring.notifications
                    WHERE status='pending'
                    ORDER BY created_at
                    LIMIT 100
                `)).rows;
                for (const row of rows) {
                    try {
                        const headers = {
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${process.env.DEMO_TOKEN}`
                        };
                        const sent = await fetch(
                            'http://simulator:3000/notify/send',
                            {
                                method: 'POST',
                                headers,
                                body: JSON.stringify({
                                    id: row.id,
                                    channel: row.channel
                                })
                            }
                        );
                        if (!sent.ok) throw Error('Vendor unavailable');
                        const receipt = await fetch(
                            'http://simulator:3000/notify/status',
                            {
                                method: 'POST',
                                headers,
                                body: JSON.stringify({ id: row.id })
                            }
                        );
                        if (!receipt.ok) throw Error('Receipt unavailable');
                        const result = await receipt.json();
                        if (result.delivered) {
                            await q(`
                                UPDATE scoring.notifications
                                SET status='delivered'
                                WHERE id=$1
                            `, [row.id]);
                        } else if (row.channel === 'sms') {
                            await q(`
                                INSERT INTO scoring.notifications
                                (id,candidate_id,version,channel)
                                VALUES($1,$2,$3,'whatsapp')
                                ON CONFLICT DO NOTHING
                            `, [
                                hash(JSON.stringify([
                                    row.candidate_id,
                                    row.version,
                                    'whatsapp'
                                ])),
                                row.candidate_id,
                                row.version
                            ]);
                            await q(`
                                UPDATE scoring.notifications
                                SET status='fallback'
                                WHERE id=$1
                            `, [row.id]);
                        }
                    } catch (error) {
                        await q(`
                            UPDATE scoring.notifications
                            SET attempts=attempts+1
                            WHERE id=$1
                        `, [row.id]);
                        console.error(error);
                    }
                }
            } finally {
                running = false;
            }
        }, 1000);
    }
}
