import express from 'express';
import pg from 'pg';
import { authenticate } from './auth.js';
const app = express();
const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 20
});
app.use(express.json());
app.get('/health', (_, res) => {
    res.json({ role: 'results' });
});
app.get('/me/results/:version', authenticate,
    async (req: any, res: any) => {
        try {
            if (req.user?.role !== 'candidate') {
                return res.status(403).json({
                    error: 'Candidate access required'
                });
            }
            const result = await pool.query(`
                SELECT data,release_at
                FROM scoring.result_read_model
                WHERE version=$1
                AND candidate_id=$2
                AND release_at <= NOW()
            `, [
                req.params.version,
                req.user.id
            ]);
            if (!result.rowCount) {
                return res.status(404).json({
                    error: 'Result not available yet'
                });
            }
            res.setHeader(
                'Cache-Control',
                'private, no-store'
            );
            return res.json({
                ...result.rows[0].data,
                status: 'Published',
                publishedAt: result.rows[0].release_at
            });
        } catch (error) {
            console.error(error);
            return res.status(503).json({
                error: 'Result service temporarily unavailable'
            });
        }
    }
);
app.listen(3000, () => {
    console.log('Independent result service ready');
});
