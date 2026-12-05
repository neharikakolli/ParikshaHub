export function registerPaymentRoutes(route: any, q: any) {
    route('post', '/payment/fee', async (r: any) => {
        const result = await q(
            'SELECT id FROM application.fee_waivers WHERE id=$1',
            [r.body.id]
        );
        const eligible = !!result.rowCount;
        return {
            eligible,
            amount: eligible ? 0 : 500
        };
    });
    route('post', '/payment/waiver', async (r: any) => {
        if (r.user?.role !== 'admin') {
            throw Error('Administrator required');
        }
        await q(`
            INSERT INTO application.fee_waivers(id)
            VALUES($1)
            ON CONFLICT DO NOTHING
        `, [r.body.id]);
        return { eligible: true, amount: 0 };
    });
    route('post', '/payment/reconcile', async (r: any) => {
        const response = await fetch(
            'http://simulator:3000/payment/status',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${process.env.DEMO_TOKEN}`
                },
                body: JSON.stringify({ id: r.body.id })
            }
        );
        if (!response.ok) throw Error('Gateway unavailable');
        const charge = await response.json();
        if (charge.status === 'success') {
            await q(`
                INSERT INTO application.payments(id, gateway)
                VALUES($1, $2)
                ON CONFLICT DO NOTHING
            `, [r.body.id, charge.gateway]);
        }
        const result = await q(
            'SELECT id FROM application.payments WHERE id=$1',
            [r.body.id]
        );
        return {
            paid: !!result.rowCount,
            status: result.rowCount ? 'success' : 'pending'
        };
    });
}
