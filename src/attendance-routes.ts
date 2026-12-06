export function registerAttendanceRoutes(
    route: any,
    pool: any
) {
    route('post', '/attendance/sync', async (r: any) => {
        const { events } = r.body;
        if (!Array.isArray(events) || events.length > 1000) {
            throw Error('Valid attendance batch required');
        }
        const c = await pool.connect();
        let accepted = 0;
        let duplicates = 0;
        let outdated = 0;
        try {
            await c.query('BEGIN');
            for (const event of events) {
                if (
                    !event.eventId ||
                    !event.candidateId ||
                    !event.centre ||
                    !event.shift ||
                    !['present','absent'].includes(event.status) ||
                    !Number.isSafeInteger(event.sequence) ||
                    event.sequence < 0 ||
                    !Number.isFinite(Date.parse(event.recordedAt))
                ) {
                    throw Error('Invalid attendance event');
                }
                const inserted = await c.query(`
                    INSERT INTO scoring.attendance_events
                    (event_id,payload)
                    VALUES($1,$2)
                    ON CONFLICT DO NOTHING
                `, [
                    event.eventId,
                    JSON.stringify(event)
                ]);
                if (!inserted.rowCount) {
                    duplicates++;
                    continue;
                }
                await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [event.candidateId]);
                const updated = await c.query(`
                    INSERT INTO scoring.attendance
                    (candidate_id,centre,shift,status,sequence,recorded_at)
                    VALUES($1,$2,$3,$4,$5,$6)
                    ON CONFLICT(candidate_id)
                    DO UPDATE SET
                        centre=excluded.centre,
                        shift=excluded.shift,
                        status=excluded.status,
                        sequence=excluded.sequence,
                        recorded_at=excluded.recorded_at,
                        synced_at=NOW()
                    WHERE scoring.attendance.sequence
                          < excluded.sequence
                `, [
                    event.candidateId,
                    event.centre,
                    event.shift,
                    event.status,
                    event.sequence,
                    event.recordedAt
                ]);
                if (updated.rowCount) {
                    accepted++;
                    if (event.status === 'absent') {
                        await c.query('DELETE FROM scoring.marks WHERE id=$1', [event.candidateId]);
                    } else {
                        await c.query(`INSERT INTO scoring.outbox(id,payload) SELECT md5(k.version || ':' || s.id || ':' || $2::text), jsonb_build_object('id',s.id,'version',k.version) FROM scoring.keys k CROSS JOIN scoring.sheets s WHERE s.id=$1 ON CONFLICT DO NOTHING`, [event.candidateId,event.sequence]);
                    }
                } else {
                    outdated++;
                }
            }
            await c.query('COMMIT');
            return {
                accepted,
                duplicates,
                outdated
            };
        } catch (error) {
            await c.query('ROLLBACK');
            throw error;
        } finally {
            c.release();
        }
    });
    route('get', '/attendance/conflicts', async () => {
        const result = await pool.query(`
            SELECT
                s.id,
                s.shift,
                a.status,
                'Absent candidate has answer sheet' AS reason
            FROM scoring.sheets s
            JOIN scoring.attendance a
                ON a.candidate_id=s.id
            WHERE a.status='absent'
        `);
        return result.rows;
    });
    route('get', '/attendance/status', async () => {
        return (await pool.query(`
            SELECT status,COUNT(*) AS count
            FROM scoring.attendance
            GROUP BY status
        `)).rows;
    });
}
