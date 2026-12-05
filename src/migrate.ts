import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL
});

const db = drizzle(pool);

try {

  console.log('Running database migrations...');

  await migrate(db, {
    migrationsFolder: './drizzle'
  });

  console.log('Database migrations completed successfully');

} catch (error) {

  console.error('Migration failed:', error);
  process.exitCode = 1;

} finally {

  await pool.end();

}