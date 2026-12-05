import pg from 'pg';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL
});

const rotate = process.argv.includes('--rotate');

const users = [
  {
    email: 'admin@parikshahub.com',
    password: process.env.ADMIN_PASSWORD,
    role: 'admin'
  },
  {
    email: 'evaluator@parikshahub.com',
    password: process.env.EVALUATOR_PASSWORD,
    role: 'evaluator'
  }
];

try {

  for (const user of users) {
    if (!user.password || user.password.length < 12) {
      throw new Error(
        'Set a password of at least 12 characters'
      );
    }
  }

  for (const user of users) {

    const passwordHash = await bcrypt.hash(
      user.password!,
      12
    );

    const conflict = rotate
      ? `ON CONFLICT (email) DO UPDATE
         SET password_hash = EXCLUDED.password_hash
         WHERE application.users.role = EXCLUDED.role`
      : `ON CONFLICT (email) DO NOTHING`;

    const result = await pool.query(
      `INSERT INTO application.users
       (id, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       ${conflict}`,
      [
        randomUUID(),
        user.email,
        passwordHash,
        user.role
      ]
    );

    console.log(
      result.rowCount
        ? 'Account configured:'
        : 'Account unchanged:',
      user.email
    );
  }

} finally {
  await pool.end();
}