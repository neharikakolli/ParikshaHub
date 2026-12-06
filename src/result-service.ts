import express from 'express';
import pg from 'pg';
import { authenticate } from './auth.js';
const app = express();
const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 20
});
async function resultQuery(
    sql:string,
    params:any[]=[]
){
    const client=await pool.connect();
    try{
        await client.query('BEGIN');
        await client.query('SET LOCAL ROLE ph_results');
        const result=await client.query(sql,params);
        await client.query('COMMIT');
        return result;
    }catch(error){
        await client.query('ROLLBACK');
        throw error;
    }finally{
        client.release();
    }
}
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
            const result = await resultQuery(`
                SELECT data,release_at
                FROM scoring.result_read_model
                WHERE version=$1
                AND candidate_id=$2
                AND release_at <= public.exam_now()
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
