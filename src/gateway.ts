export function registerGatewayRoutes(route: any, q: any) {
    const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.DEMO_TOKEN}`
    };
    async function callback(body: any) {
        const response = await fetch(
            'http://application:3000/payment/callback',
            {
                method: 'POST',
                headers,
                body: JSON.stringify(body)
            }
        );
        if (!response.ok) throw Error('Callback failed');
    }
    route('post', '/payment', async (r: any) => {
        const id = r.body.id;
        if (typeof id !== 'string' || !id.trim()) {
            throw Error('Candidate ID required');
        }
        const response = await fetch(
            'http://application:3000/payment/fee',
            {
                method: 'POST',
                headers,
                body: JSON.stringify({ id })
            }
        );
        if (!response.ok) throw Error('Fee check failed');
        const fee = await response.json();
        await q(`
            INSERT INTO simulator.charges
            (id, gateway, amount, status)
            VALUES ($1, $2, $3, 'success')
            ON CONFLICT (id) DO NOTHING
        `, [id, 'PAY-' + id, fee.amount]);
        const result = await q(
            'SELECT * FROM simulator.charges WHERE id=$1',
            [id]
        );
        const charge = result.rows[0];
        const body = {
            id,
            gateway: charge.gateway,
            status: 'success',
            amount: charge.amount
        };
        await q(`
            INSERT INTO simulator.pending_callbacks
            (id, payload, due_at)
            VALUES ($1, $2, NOW() + ($3 * INTERVAL '1 second'))
            ON CONFLICT (id) DO NOTHING
        `, [
            id,
            JSON.stringify(body),
            r.body.timeout === true ? 3600 : 0
        ]);
        if (r.body.timeout === true) {
            return { ok: false, status: 'timeout' };
        }
        await callback(body);
        return {
            ok: true,
            status: 'success',
            amount: charge.amount
        };
    });
    route('post', '/payment/status', async (r: any) => {
        const result = await q(
            'SELECT * FROM simulator.charges WHERE id=$1',
            [r.body.id]
        );
        return result.rows[0] || { status: 'pending' };
    });
    route('post', '/payment/advance-clock', async (r: any) => {
        await q(`
            UPDATE simulator.pending_callbacks
            SET due_at=NOW()
            WHERE id=$1
        `, [r.body.id]);
        return { ok: true };
    });
    let running = false;
    setInterval(async () => {
        if (running) return;
        running = true;
        try {
            const result = await q(`
                SELECT * FROM simulator.pending_callbacks
                WHERE due_at <= NOW()
                AND delivered < 2
                LIMIT 100
            `);
            for (const row of result.rows) {
                await callback(row.payload);
                await q(`
                    UPDATE simulator.pending_callbacks
                    SET delivered=delivered+1
                    WHERE id=$1 AND delivered < 2
                `, [row.id]);
            }
        } catch (error) {
            console.error(error);
        } finally {
            running = false;
        }
    }, 1000);
}
