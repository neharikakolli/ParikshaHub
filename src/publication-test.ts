import pg from 'pg';
import assert from 'node:assert/strict';
const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL
});
async function main() {
    const login = await fetch(
        'http://application:3000/auth/login',
        {
            method: 'POST',
            headers: {'Content-Type':'application/json'},
            body: JSON.stringify({
                email: 'admin@parikshahub.com',
                password: process.env.ADMIN_PASSWORD
            })
        }
    );
    const auth = await login.json();
    if (!login.ok || !auth.token) {
        throw Error('Admin login failed');
    }
    const headers = {
        'Content-Type':'application/json',
        Authorization: 'Bearer ' + auth.token
    };
    const base = 'demo-b8d172e2-5c63-4bc9-a451-765a395d1169';
    const versions = [
        base + '-original',
        base + '-revised'
    ];
    for (const [i, version] of versions.entries()) {
        const response = await fetch(
            'http://scoring:3000/publish',
            {
                method:'POST',
                headers,
                body: JSON.stringify({
                    version,
                    reason: i === 0
                        ? 'Initial publication'
                        : 'Revised answer key correction'
                })
            }
        );
        const body = await response.json();
        console.log('Publication:', version, body);
        assert(response.ok, JSON.stringify(body));
        const audit = await pool.query(
            'SELECT * FROM scoring.publication_audit WHERE version=$1',
            [version]
        );
        assert.equal(audit.rowCount,1);
        const trace = await pool.query(
            `SELECT COUNT(*)::int AS total,
                    COUNT(sheet_object_key)::int AS linked
             FROM scoring.mark_trace WHERE version=$1`,
            [version]
        );
        assert(trace.rows[0].total > 0);
        assert.equal(
            trace.rows[0].total,
            trace.rows[0].linked
        );
        console.log('PASS: Publication audit', audit.rows[0]);
        console.log('PASS: Marks traceability', trace.rows[0]);
    }
    const revisions = await pool.query(
        `SELECT version,revision,previous_version
         FROM scoring.publication_audit
         WHERE version=ANY($1::text[])
         ORDER BY revision`,
        [versions]
    );
    assert.equal(revisions.rowCount,2);
    assert.equal(
        revisions.rows[1].previous_version,
        versions[0]
    );
    console.table(revisions.rows);
    console.log('PASS: Numbered revision chain');
}
main().catch(error => {
    console.error(error);
    process.exitCode = 1;
}).finally(() => pool.end());
