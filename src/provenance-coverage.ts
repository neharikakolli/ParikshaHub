import pg from 'pg';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
try {
    const result=await pool.query(`
        SELECT
            COUNT(*)::int AS total_traces,
            COUNT(i.sha256)::int AS image_linked,
            COUNT(*) FILTER(
                WHERE i.sha256 IS NULL
            )::int AS legacy_without_image,
            COUNT(*) FILTER(
                WHERE k.version IS NULL
            )::int AS missing_key,
            COUNT(*) FILTER(
                WHERE a.version IS NULL
            )::int AS missing_normalization
        FROM scoring.mark_trace t
        LEFT JOIN scoring.sheet_images i
            ON i.candidate_id=t.candidate_id
        LEFT JOIN scoring.keys k
            ON k.version=t.key_version
        LEFT JOIN scoring.publication_audit a
            ON a.version=t.version
    `);
    console.table(result.rows);
    const row=result.rows[0];
    if(row.missing_key || row.missing_normalization){
        process.exitCode=1;
    }
    console.log('PROVENANCE COVERAGE MEASURED');
} finally {
    await pool.end();
}