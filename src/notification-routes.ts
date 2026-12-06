import { createHash, createHmac } from 'node:crypto';
const hash = (value: string) =>
    createHash('sha256').update(value).digest('hex');
export function registerNotificationRoutes(
    route: any,
    q: any,
    role: string
) {
    if (role === 'simulator') {
        const smsWindow: number[] = [];

        route('post', '/notify/send', async (r: any) => {
            const { id, channel } = r.body;
            if (!id || !['sms','whatsapp','department'].includes(channel)) {
                throw Error('Invalid notification');
            }
            const previous = await q(
                'SELECT delivered FROM simulator.deliveries WHERE id=$1',
                [id]
            );
            if (previous.rowCount) {
                return { accepted: true, duplicate: true };
            }
            if (channel === 'sms') {
                const now = Date.now();
                while (smsWindow.length && smsWindow[0] <= now - 1000) {
                    smsWindow.shift();
                }
                if (smsWindow.length >= 100) {
                    throw Error('SMS rate limit exceeded; retry later');
                }
                smsWindow.push(now);
            }
            if (channel === 'whatsapp') {

            }
            const delivered =
                channel !== 'sms' ||
                parseInt(hash(id).slice(0,8),16) % 100 >= 2;
            await q(`
                INSERT INTO simulator.deliveries
                (id,channel,delivered,available_at)
                VALUES($1,$2,$3,$4)
                ON CONFLICT(id) DO NOTHING
            `, [id,channel,delivered,new Date(Date.now() + (channel === 'whatsapp' ? 3000 : 0))]);
            return { accepted: true };
        });
        route('post', '/notify/status', async (r: any) => {
            const result = await q(`
                SELECT delivered, available_at
                FROM simulator.deliveries
                WHERE id=$1
            `, [r.body.id]);
            return {
                delivered: (result.rows[0]?.delivered ?? false) &&
                    Date.now() >= new Date(result.rows[0]?.available_at ?? 0).getTime(),
                pending: Date.now() < new Date(result.rows[0]?.available_at ?? 0).getTime()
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
                (id,channel,delivered,available_at)
                VALUES($1,'department',true,now())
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
                WHERE version=$1 AND release_at <= public.exam_now()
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
        route('post', '/notifications/departments', async (r: any) => {
            const { version } = r.body;
            const result = await q(`
                SELECT version,reason,release_at
                FROM scoring.publications
                WHERE version=$1 AND release_at <= public.exam_now()
            `, [version]);
            if (!result.rowCount) {
                throw Error('Published result required');
            }
            const publication = result.rows[0];
            const deliveries = [];
            for (let i = 1; i <= 40; i++) {
                const department = `DEPT-${i}`;
                const id = hash(JSON.stringify([
                    department, version
                ]));
                const payload = {
                    department,
                    version,
                    reason: publication.reason,
                    releasedAt: publication.release_at
                };
                const signature = createHmac(
                    'sha256',
                    process.env.DEMO_TOKEN!
                ).update(JSON.stringify(payload)).digest('hex');
                try {
                    const response = await fetch(
                        'http://simulator:3000/notify/department',
                        {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                Authorization: `Bearer ${process.env.DEMO_TOKEN}`
                            },
                            body: JSON.stringify({
                                id,payload,signature
                            }),
                            signal: AbortSignal.timeout(5000)
                        }
                    );
                    deliveries.push({
                        department,
                        delivered: response.ok
                    });
                } catch {
                    deliveries.push({
                        department,
                        delivered: false
                    });
                }
            }
            return {
                version,
                total: deliveries.length,
                delivered: deliveries.filter(x => x.delivered).length,
                failed: deliveries.filter(x => !x.delivered).length,
                deliveries
            };
        });
        }
    if (role === 'notifications') {
        let departmentRunning = false;
        setInterval(async () => {
            if (departmentRunning) return;
            departmentRunning = true;
            try {
                const publications = (await q(`
                    SELECT version,reason,release_at
                    FROM scoring.publications
                    WHERE release_at <= public.exam_now()
                `)).rows;
                for (const publication of publications) {
                    for (let i=1; i<=40; i++) {
                        const department = `DEPT-${i}`;
                        const version = publication.version;
                        const id = hash(JSON.stringify([department,version]));
                        const existing = await q(`
                            SELECT status FROM scoring.notifications
                            WHERE id=$1
                        `,[id]);
                        if (existing.rows[0]?.status === 'delivered') continue;
                        await q(`
                            INSERT INTO scoring.notifications
                            (id,candidate_id,version,channel)
                            VALUES($1,$2,$3,'department')
                            ON CONFLICT DO NOTHING
                        `,[id,department,version]);
                        const payload = {
                            department,version,
                            reason:publication.reason,
                            releasedAt:publication.release_at
                        };
                        const signature = createHmac('sha256',process.env.DEMO_TOKEN!)
                            .update(JSON.stringify(payload)).digest('hex');
                        try {
                            const response = await fetch(
                                'http://simulator:3000/notify/department',{
                                    method:'POST',
                                    headers:{
                                        'Content-Type':'application/json',
                                        Authorization:`Bearer ${process.env.DEMO_TOKEN}`
                                    },
                                    body:JSON.stringify({id,payload,signature}),
                                    signal:AbortSignal.timeout(5000)
                                }
                            );
                            if (!response.ok) throw Error('Department unavailable');
                            await q(`UPDATE scoring.notifications SET status='delivered' WHERE id=$1`,[id]);
                        } catch {
                            await q(`UPDATE scoring.notifications SET attempts=attempts+1 WHERE id=$1`,[id]);
                        }
                    }
                }
            } catch(e) {
                console.error('Department retry:',e);
            } finally {
                departmentRunning = false;
            }
        },30000);
        let running = false;
        setInterval(async () => {
            if (running) return;
            running = true;
            try {
                const rows = (await q(`
                    SELECT * FROM scoring.notifications
                    WHERE status='pending' AND channel IN ('sms','whatsapp')
                    ORDER BY attempts,created_at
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
                                }),
                                signal: AbortSignal.timeout(5000)
                            }
                        );
                        if (!sent.ok) throw Error('Vendor unavailable');
                        const receipt = await fetch(
                            'http://simulator:3000/notify/status',
                            {
                                method: 'POST',
                                headers,
                                body: JSON.stringify({ id: row.id }), signal: AbortSignal.timeout(5000)
                            }
                        );
                        if (!receipt.ok) throw Error('Receipt unavailable');
                        const result = await receipt.json();
                        if (result.pending) {
                            continue;
                        }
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
