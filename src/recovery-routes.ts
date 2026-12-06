export function registerRecoveryRoutes(
    route: any,
    queue: any
) {
    route('get', '/jobs/health', async () => {
        return await queue.getJobCounts(
            'waiting',
            'active',
            'completed',
            'failed',
            'delayed'
        );
    });
    route('get', '/jobs/dead-letter', async () => {
        const jobs = await queue.getFailed(0,99);
        return jobs.map((job: any) => ({
            id: job.id,
            name: job.name,
            attempts: job.attemptsMade,
            reason: job.failedReason,
            failedAt: job.finishedOn
        }));
    });
    route('post', '/jobs/retry', async (r: any) => {
        if (r.user?.role !== 'admin') {
            throw Error('Administrator required');
        }
        const job = await queue.getJob(r.body.id);
        if (!job) {
            throw Error('Job not found');
        }
        if (await job.getState() !== 'failed') {
            throw Error('Only failed jobs can be retried');
        }
        await job.retry();
        return {
            id: job.id,
            status: 'Queued for retry'
        };
    });
}
export function registerReadModelRoutes(
    route: any,
    q: any
) {
    route('get', '/me/fast-result/:version', async (r: any) => {
        if (r.user?.role !== 'candidate') {
            throw Error('Candidate access required');
        }
        const result = await q(`
            SELECT data,release_at
            FROM scoring.result_read_model
            WHERE version=$1
            AND candidate_id=$2
            AND release_at <= public.exam_now()
        `, [r.params.version,r.user.id]);
        if (!result.rowCount) {
            throw Error('Result not available');
        }
        return {
            ...result.rows[0].data,
            status: 'Published'
        };
    });
    route('post', '/results/rebuild-index', async (r: any) => {
        if (r.user?.role !== 'admin') {
            throw Error('Administrator required');
        }
        const result = await q(`
            INSERT INTO scoring.result_read_model
            (version,candidate_id,data,release_at)
            SELECT p.version,r->>'id',r,p.release_at
            FROM scoring.publications p
            CROSS JOIN LATERAL jsonb_array_elements(p.data) r
            WHERE p.version=$1
            ON CONFLICT(version,candidate_id)
            DO UPDATE SET
                data=excluded.data,
                release_at=excluded.release_at
        `, [r.body.version]);
        return {
            indexed: result.rowCount
        };
    });
}
