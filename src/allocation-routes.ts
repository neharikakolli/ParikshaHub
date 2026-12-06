import {traceId} from './trace-context.js';
import { allocateShifts, reallocateCancelled } from './shift-allocation.js';
export function registerAllocationRoutes(route: any, pool: any) {
    async function transaction(fn: any) {
        const c = await pool.connect();
        try {
            await c.query('BEGIN');
            await c.query(
                'SELECT pg_advisory_xact_lock(20261205)'
            );
            const result = await fn(c);
            await c.query('COMMIT');
            return result;
        } catch (error) {
            await c.query('ROLLBACK');
            throw error;
        } finally {
            c.release();
        }
    }
    async function saveSeat(c: any, seat: any) {
        const result = await c.query(`
            INSERT INTO allocation.seats
            (id, centre, shift, revision)
            VALUES (
                $1, $2, $3,
                nextval('allocation.card_revision')
            )
            ON CONFLICT(id) DO UPDATE SET
                centre=excluded.centre,
                shift=excluded.shift,
                revision=excluded.revision
            RETURNING *
        `, [seat.id, seat.centre, seat.shift]);
        const saved = result.rows[0];
        await c.query(`
            INSERT INTO allocation.outbox(id, payload)
            VALUES($1, $2)
            ON CONFLICT DO NOTHING
        `, [
            `card-${saved.revision}`,
            JSON.stringify({...saved,correlationId:traceId()})
        ]);
        return saved;
    }
    route('post', '/allocate/shifts', async (r: any) => {
        return transaction(async (c: any) => {
            const { candidates, centres } = r.body;
            if (!Array.isArray(candidates) ||
                !Array.isArray(centres)) {
                throw Error('Invalid allocation data');
            }
            if (new Set(centres.map(x => x.id)).size !== centres.length ||
                centres.some(x => !Number.isInteger(x.capacity) || x.capacity < 0)) {
                throw Error('Invalid centre capacity or duplicate centre');
            }
            const result = allocateShifts(candidates, centres);
            if (result.some(x => !x.centre)) {
                throw Error('Insufficient eligible seats');
            }
            await c.query('DELETE FROM allocation.seats');
            await c.query('DELETE FROM allocation.candidates');
            await c.query('DELETE FROM allocation.centres');
            for (const candidate of candidates) {
                await c.query(`
                    INSERT INTO allocation.candidates(id,data)
                    VALUES($1,$2)
                `, [candidate.id, JSON.stringify(candidate)]);
            }
            for (const centre of centres) {
                await c.query(`
                    INSERT INTO allocation.centres(id,data)
                    VALUES($1,$2)
                `, [centre.id, JSON.stringify(centre)]);
            }
            for (const seat of result) {
                await saveSeat(c, seat);
            }
            return result;
        });
    });
    route('post', '/allocate/cancel', async (r: any) => {
        return transaction(async (c: any) => {
            const cancelledCentre = r.body.cancelledCentre;
            const candidates = (
                await c.query('SELECT data FROM allocation.candidates')
            ).rows.map((x: any) => x.data);
            const centres = (
                await c.query(`
                    SELECT data FROM allocation.centres
                    WHERE NOT cancelled
                `)
            ).rows.map((x: any) => x.data);
            const assignments = (
                await c.query(`
                    SELECT s.*, COALESCE(
                        (a.data->>'scribe')::boolean, false
                    ) AS scribe
                    FROM allocation.seats s
                    LEFT JOIN allocation.candidates a
                    ON a.id=s.id
                `)
            ).rows;
            const result = reallocateCancelled(
                candidates,
                centres,
                assignments,
                cancelledCentre
            );
            if (result.unassigned.length) {
                throw Error('Insufficient replacement seats');
            }
            await c.query(`
                UPDATE allocation.centres
                SET cancelled=true WHERE id=$1
            `, [cancelledCentre]);
            for (const seat of result.replacements) {
                const saved = await saveSeat(c, seat);
                const version = `centre-change-${saved.revision}`;
                await c.query(`
                    INSERT INTO scoring.notifications
                    (id,candidate_id,version,channel)
                    VALUES($1,$2,$3,'sms')
                    ON CONFLICT DO NOTHING
                `, [
                    `${version}-${seat.id}-sms`,
                    seat.id,
                    version
                ]);
            }
            return result;
        });
    });
}
