export function registerReviewRoutes(
    route: any,
    pool: any,
    put: any,
    hash: any
) {
    route('post', '/review/flag', async (r: any) => {
        const { id, shift, reason } = r.body;
        if (!id || !shift || !reason) {
            throw Error('Sheet ID, shift and reason required');
        }
        await pool.query(`
            INSERT INTO scoring.manual_review
            (id, shift, reason)
            VALUES($1,$2,$3)
            ON CONFLICT(id) DO NOTHING
        `, [id, shift, reason]);
        return { status: 'Queued for manual review' };
    });
    route('get', '/review/pending', async () => {
        const result = await pool.query(`
            SELECT * FROM scoring.manual_review
            WHERE status='pending'
            ORDER BY created_at
            LIMIT 100
        `);
        return result.rows;
    });
    route('post', '/review/resolve', async (r: any) => {
        const { id, answers } = r.body;
        if (
            !Array.isArray(answers) ||
            answers.length !== 150 ||
            answers.some(a =>
                !['A','B','C','D',null].includes(a)
            )
        ) {
            throw Error('150 valid answers required');
        }
        const c = await pool.connect();
        try {
            await c.query('BEGIN');
            const result = await c.query(`
                SELECT * FROM scoring.manual_review
                WHERE id=$1 FOR UPDATE
            `, [id]);
            const review = result.rows[0];
            if (!review) {
                throw Error('Review not found');
            }
            if (review.status === 'resolved') {
                await c.query('COMMIT');
                return { status: 'Already resolved' };
            }
            const objectKey =
                `reviewed/${hash(id)}.json`;
            await put(
                objectKey,
                JSON.stringify(answers)
            );
            const inserted = await c.query(`
                INSERT INTO scoring.sheets
                (id, shift, object_key, answers)
                VALUES($1,$2,$3,$4)
                ON CONFLICT(id) DO NOTHING
            `, [
                id,
                review.shift,
                objectKey,
                JSON.stringify(answers)
            ]);
            if (!inserted.rowCount) {
                throw Error('Sheet already exists; manual reconciliation required');
            }
            const keys = await c.query(
                'SELECT version FROM scoring.keys'
            );
            for (const key of keys.rows) {
                await c.query(`
                    INSERT INTO scoring.outbox
                    (id,payload)
                    VALUES($1,$2)
                    ON CONFLICT DO NOTHING
                `, [
                    hash(key.version + id),
                    JSON.stringify({
                        id,
                        version: key.version
                    })
                ]);
            }
            await c.query(`
                UPDATE scoring.manual_review
                SET status='resolved',
                    reviewed_by=$2,
                    reviewed_at=NOW()
                WHERE id=$1
            `, [id, r.user.id]);
            await c.query('COMMIT');
            return { status: 'Resolved and queued for scoring' };
        } catch (error) {
            await c.query('ROLLBACK');
            throw error;
        } finally {
            c.release();
        }
    });
}
