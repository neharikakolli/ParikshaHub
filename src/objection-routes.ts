import { randomUUID } from 'node:crypto';
export function registerObjectionRoutes(route: any, pool: any) {
    route('post', '/objections', async (r: any) => {
        if (r.user?.role !== 'candidate') {
            throw Error('Candidate access required');
        }
        const { version, question, reason } = r.body;
        if (
            typeof version !== 'string' ||
            !Number.isInteger(question) ||
            question < 1 ||
            question > 150 ||
            typeof reason !== 'string' ||
            !reason.trim()
        ) {
            throw Error('Invalid objection');
        }
        const key = await pool.query(
            'SELECT version FROM scoring.keys WHERE version=$1',
            [version]
        );
        if (!key.rowCount) {
            throw Error('Answer key not found');
        }
        const c = await pool.connect();
        try {
        await c.query('BEGIN');
        await c.query(`
            INSERT INTO scoring.objections
            (id,candidate_id,key_version,question,reason)
            VALUES($1,$2,$3,$4,$5)
            ON CONFLICT(candidate_id,key_version,question)
            DO NOTHING
        `, [
            randomUUID(),
            r.user.id,
            version,
            question,
            reason
        ]);
        const result = await c.query(`
            SELECT * FROM scoring.objections
            WHERE candidate_id=$1
            AND key_version=$2
            AND question=$3
        `, [r.user.id, version, question]);
        const objection = result.rows[0];
        await c.query(`
            INSERT INTO scoring.objection_payments
            (objection_id,amount,status)
            VALUES($1,100,'paid')
            ON CONFLICT(objection_id) DO NOTHING
        `, [objection.id]);
        const payment = await c.query('SELECT status FROM scoring.objection_payments WHERE objection_id=$1', [objection.id]);
        await c.query('COMMIT');
        return {...objection, paymentStatus: payment.rows[0].status};
        } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    });
    route('get', '/me/objections', async (r: any) => {
        if (r.user?.role !== 'candidate') {
            throw Error('Candidate access required');
        }
        const result = await pool.query(`
            SELECT o.*, f.amount AS refunded
            FROM scoring.objections o
            LEFT JOIN scoring.refunds f
            ON f.objection_id=o.id
            WHERE o.candidate_id=$1
            ORDER BY o.created_at DESC
        `, [r.user.id]);
        return result.rows;
    });
    route('get', '/objections/pending', async (r: any) => {
        if (r.user?.role !== 'admin') {
            throw Error('Administrator required');
        }
        return (
            await pool.query(`
                SELECT * FROM scoring.objections
                WHERE status='pending'
                ORDER BY created_at
                LIMIT 100
            `)
        ).rows;
    });
    route('post', '/objections/decide', async (r: any) => {
        if (r.user?.role !== 'admin') {
            throw Error('Administrator required');
        }
        const { id, upheld } = r.body;
        if (typeof upheld !== 'boolean') {
            throw Error('Decision required');
        }
        const c = await pool.connect();
        try {
            await c.query('BEGIN');
            const result = await c.query(`
                SELECT * FROM scoring.objections
                WHERE id=$1 FOR UPDATE
            `, [id]);
            const objection = result.rows[0];
            if (!objection) {
                throw Error('Objection not found');
            }
            const decision = upheld ? 'upheld' : 'rejected';
            if (
                objection.status !== 'pending' &&
                objection.status !== decision
            ) {
                throw Error('Objection already decided');
            }
            await c.query(`
                UPDATE scoring.objections
                SET status=$2 WHERE id=$1
            `, [id, decision]);
            const payment = await c.query(`
                SELECT * FROM scoring.objection_payments
                WHERE objection_id=$1 FOR UPDATE
            `, [id]);
            if (!payment.rowCount) {
                throw Error('Objection payment required');
            }
            if (upheld) {
                await c.query(`
                    UPDATE scoring.objection_payments
                    SET status='refunded'
                    WHERE objection_id=$1
                `, [id]);
                await c.query(`
                    INSERT INTO scoring.refunds
                    (objection_id,amount)
                    VALUES($1,100)
                    ON CONFLICT(objection_id)
                    DO NOTHING
                `, [id]);
            }
            await c.query('COMMIT');
            return {
                status: decision,
                refund: upheld ? 100 : 0
            };
        } catch (error) {
            await c.query('ROLLBACK');
            throw error;
        } finally {
            c.release();
        }
    });
}
