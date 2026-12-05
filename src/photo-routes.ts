export function registerPhotoRoutes(route: any, pool: any) {
    route('post', '/me/photo', async (r: any) => {
        if (r.user?.role !== 'candidate') {
            throw Error('Candidate access required');
        }
        const id = r.user.id;
        const photo = r.body.photo;
        if (
            typeof photo !== 'string' ||
            photo.length > 2000000 ||
            !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(photo)
        ) {
            throw Error('Valid PNG or JPEG photo required');
        }
        const c = await pool.connect();
        try {
            await c.query('BEGIN');
            await c.query(
                'SELECT pg_advisory_xact_lock(20261205)'
            );
            const result = await c.query(`
                UPDATE allocation.seats
                SET photo=$2,
                    revision=nextval('allocation.card_revision')
                WHERE id=$1
                RETURNING *
            `, [id, photo]);
            if (!result.rowCount) {
                throw Error('Seat not allocated');
            }
            const seat = result.rows[0];
            await c.query(`
                INSERT INTO allocation.outbox(id,payload)
                VALUES($1,$2)
                ON CONFLICT DO NOTHING
            `, [
                'card-' + seat.revision,
                JSON.stringify({
                    id: seat.id,
                    centre: seat.centre,
                    shift: seat.shift,
                    revision: seat.revision,
                    priority: 1
                })
            ]);
            await c.query('COMMIT');
            return {
                status: 'Regeneration queued',
                revision: seat.revision
            };
        } catch (error) {
            await c.query('ROLLBACK');
            throw error;
        } finally {
            c.release();
        }
    });
}
