export function decodeScoreEvent(event: any) {
    const version = event.schemaVersion ?? 1;
    if (version === 1) {
        return {
            id: event.id,
            version: event.version
        };
    }
    if (version === 2) {
        return {
            id: event.payload.candidateId,
            version: event.payload.keyVersion
        };
    }
    throw Error('Unsupported event schema version');
}
export function registerEventRoutes(route: any, pool: any) {
    route('get', '/events/history', async () => {
        return (await pool.query(`
            SELECT event_id,event_type,schema_version,created_at
            FROM scoring.event_history
            ORDER BY created_at DESC
            LIMIT 100
        `)).rows;
    });
    route('post', '/merit/rebuild', async (r: any) => {
        if (r.user?.role !== 'admin') {
            throw Error('Administrator required');
        }
        const { version } = r.body;
        const result = await pool.query(`
            SELECT payload
            FROM scoring.event_history
            WHERE event_type='ResultsPublished'
            AND payload->>'version'=$1
            ORDER BY created_at DESC
            LIMIT 1
        `, [version]);
        if (!result.rowCount) {
            throw Error('Publication history not found');
        }
        const event = result.rows[0].payload;
        const c = await pool.connect();
try {
await c.query('BEGIN');
const restored = await c.query(`
            INSERT INTO scoring.publications
            (version,data,release_at,reason,published_at)
            VALUES($1,$2,$3,$4,$5)
            ON CONFLICT(version) DO NOTHING
        `, [
            version,
            JSON.stringify(event.results),
            event.releaseAt,
            event.reason,
            event.publishedAt
        ]);
        await c.query(`
            INSERT INTO scoring.result_read_model
            (version,candidate_id,data,release_at)
            SELECT p.version,r->>'id',r,p.release_at
            FROM scoring.publications p
            CROSS JOIN LATERAL jsonb_array_elements(p.data) r
            WHERE p.version=$1
            ON CONFLICT(version,candidate_id)
            DO UPDATE SET data=excluded.data,
                          release_at=excluded.release_at
        `,[version]);
        await c.query('COMMIT');
        return {
            version,
            restored: Boolean(restored.rowCount),
            candidates: event.results.length
        };
        } catch(e) {
            await c.query('ROLLBACK');
            throw e;
        } finally {
            c.release();
        }
    });
}
