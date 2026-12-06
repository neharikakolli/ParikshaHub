import { withTrace, traceId, traceLog } from './trace-context.js';
import {registerClockRoutes} from './system-clock.js';
import {registerCardRebuild} from './card-rebuild.js';
import { registerPublicationConsumer } from './publication-consumer.js';
import { registerQueuedWorker } from './queued-workers.js';
import { registerSelectionRoutes } from './selection-routes.js';
import { registerImageProvenance } from './image-provenance.js';
import { registerNormalizationCorrection } from './normalization-correction.js';
import { registerRecoveryRoutes, registerReadModelRoutes } from './recovery-routes.js';
import { decodeScoreEvent, registerEventRoutes } from './event-routes.js';
import { registerAttendanceRoutes } from './attendance-routes.js';
import { registerNotificationRoutes } from './notification-routes.js';
import { rankResults } from './merit.js';
import { selectShiftKey, registerRevisionRoutes } from './revision-routes.js';
import { registerObjectionRoutes } from './objection-routes.js';
import { registerReviewRoutes } from './review-routes.js';
import { registerScanningHub } from './scanning-hub.js';
import { registerPhotoRoutes } from './photo-routes.js';
import { registerAllocationRoutes } from './allocation-routes.js';
import { cardToken, registerCardVerification } from './card-verification.js';
import { allocateShifts, reallocateCancelled } from './shift-allocation.js';
import { registerGatewayRoutes } from './gateway.js';
import { registerPaymentRoutes } from './payment-routes.js';

import express from 'express';
import pg from 'pg';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import {
  S3Client,
  CreateBucketCommand,
  PutObjectCommand,
  GetObjectCommand
} from '@aws-sdk/client-s3';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { allocate, score, normalize } from './core.js';
import { createHash, randomUUID } from 'node:crypto';
import {
  hashPassword,
  verifyPassword,
  generateToken,
  authenticate
} from './auth.js';

const role = process.env.ROLE || 'application';

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL
});

const q = (s: string, p: any[] = []) =>
  pool.query(s, p);

const redis = new Redis(
  process.env.REDIS_URL || 'redis://localhost:6379',
  { maxRetriesPerRequest: null }
);

const cards = new Queue('cards', {
  connection: redis
});

const scores = new Queue('scores', {
  connection: redis
});

const s3 = new S3Client({
  region: 'us-east-1',
  endpoint: process.env.S3_ENDPOINT,
  forcePathStyle: true,
  credentials: {
    accessKeyId: 'demoaccess',
    secretAccessKey: 'demopassword'
  }
});

const bucket = 'exam';

const hash = (s: string) =>
  createHash('sha256').update(s).digest('hex');

// OBJECT STORAGE

async function put(key: string, body: any) {
  try {
    await s3.send(
      new CreateBucketCommand({
        Bucket: bucket
      })
    );
  } catch {}

  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body
    })
  );
}

// EXPRESS APPLICATION

const app = express();
app.disable('x-powered-by');app.use((req,res,next)=>{
    if(
        req.path.startsWith('/me/') ||
        req.path.startsWith('/selection/') ||
        req.path.startsWith('/verify/') ||
        req.path.startsWith('/trace/')
    ){
        res.setHeader('Cache-Control','no-store');
    }
    next();
});
app.use((req, res, next) => {
    const supplied = req.get('X-Correlation-ID');
    const correlationId =
        supplied && /^[a-zA-Z0-9_-]{1,100}$/.test(supplied)
        ? supplied
        : globalThis.crypto.randomUUID();
    res.setHeader('X-Correlation-ID', correlationId);
    (req as any).correlationId = correlationId;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    const started = Date.now();
    res.on('finish', () => {
        console.log(JSON.stringify({
            event: 'HttpRequestCompleted',
            correlationId,
            method: req.method,
            status: res.statusCode,
            durationMs: Date.now() - started
        }));
    });
    withTrace(correlationId, () => next());
});

app.use(express.json({
  limit: '20mb'
}));

// AUTHENTICATION AND AUTHORIZATION

app.use((req, res, next) => {
if (
    role === 'simulator' &&
    process.env.DEMO_TOKEN &&
    req.headers.authorization === `Bearer ${process.env.DEMO_TOKEN}` &&
    req.method === 'POST' &&
    ['/notify/send','/notify/status','/notify/department'].includes(req.path)
) return next();
if (
    req.headers.authorization === `Bearer ${process.env.DEMO_TOKEN}` &&
    process.env.DEMO_TOKEN &&
    req.method === 'POST' &&
    (
        (role === 'application' && req.path === '/payment/fee') ||
        (role === 'simulator' && req.path === '/payment/status')
    )
) return next();
  if (role === 'allocation' && req.method === 'GET' && req.path.startsWith('/verify/')) return next();

  res.setHeader(
    'Access-Control-Allow-Origin',
    '*'
  );

  res.setHeader(
    'Access-Control-Allow-Headers',
    'content-type,authorization,x-correlation-id'
  );

  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }

  if (req.path === '/health') {
    return next();
  }

  if (
    role === 'application' &&
    req.method === 'POST' &&
    ['/auth/login', '/auth/register'].includes(req.path)
  ) {
    return next();
  }

  const internalToken = process.env.DEMO_TOKEN;

  const validInternalToken =
    internalToken &&
    req.headers.authorization ===
      `Bearer ${internalToken}`;

  if (
    validInternalToken &&
    role === 'application' &&
    req.path === '/payment/callback' &&
    req.method === 'POST'
  ) {
    return next();
  }

  if (
    validInternalToken &&
    process.env.ALLOW_DEMO_TOKEN === 'true'
  ) {
    return next();
  }

  if (req.path === '/payment/callback') {
    return res.sendStatus(403);
  }

  return authenticate(req, res, () => {

    const user = (req as any).user;
    const path = req.path;

    if (user.role === 'admin') {
      return next();
    }

    if (user.role === 'evaluator') {
      if (
        role === 'scoring' &&
        (
          (path.startsWith('/upload/') || path.startsWith('/review/')) ||
          path === '/keys' ||
          path.startsWith('/marks/')
        )
      ) {
        return next();
      }
    }

    if (user.role === 'candidate') {
if (role === 'scoring' && req.method === 'GET' && req.path.startsWith('/me/fast-result/')) return next();
if (role === 'scoring' && req.method === 'GET' && req.path.startsWith('/me/changes/')) return next();
if (
    role === 'scoring' &&
    (
        (req.path === '/objections' && req.method === 'POST') ||
        (req.path === '/me/objections' && req.method === 'GET')
    )
) return next();
if (role === 'allocation' && req.path === '/me/card-status' && req.method === 'GET') return next();if (
    role === 'scoring' &&
    req.method === 'GET' &&
    req.path.startsWith('/selection/verify/')
) return next();
if (role === 'allocation' && req.path === '/me/photo' && req.method === 'POST') return next();

      if (
        role === 'scoring' &&
        path.startsWith('/me/results/') &&
        req.method === 'GET'
      ) {
        return next();
      }

      if (
        role === 'allocation' &&
        path === '/me/admit-card' &&
        req.method === 'GET'
      ) {
        return next();
      }

      if (
        role === 'application' &&
        path === '/candidates' &&
        req.method === 'POST'
      ) {
        req.body.id = user.id;
        return next();
      }

      if (
        role === 'simulator' &&
        path === '/payment' &&
        req.method === 'POST'
      ) {
        req.body.id = user.id;
        req.body.gateway = user.id;
        return next();
      }
    }

    return res.status(403).json({
      error: 'Access denied'
    });
  });
});

// HEALTH CHECK

app.get('/health', (_, res) => {
  res.json({ role });
});

// COMMON ROUTE HANDLER

const route = (
  method: 'get' | 'post',
  path: string,
  fn: any
) => {
  app[method](path, async (req, res) => {
    try {
      res.json(await fn(req));
    } catch (e: any) {
      res.status(400).json({
        error: e.message
      });
    }
  });
};

// APPLICATION SERVICE

if (role === 'application') {
registerPaymentRoutes(route, q);
registerClockRoutes(route,pool);

  app.post('/auth/register', async (req, res) => {
    try {

      const { email, password } = req.body;

      if (
        typeof email !== 'string' ||
        !email.includes('@') ||
        typeof password !== 'string' ||
        password.length < 8 ||
        Buffer.byteLength(password, 'utf8') > 72
      ) {
        return res.status(400).json({
          error: 'Enter a valid email and password'
        });
      }

      const id = randomUUID();

      const passwordHash =
        await hashPassword(password);

      const result = await q(`
        INSERT INTO application.users
        (id, email, password_hash, role)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (email) DO NOTHING
      `, [
        id,
        email.trim().toLowerCase(),
        passwordHash,
        'candidate'
      ]);

      if (!result.rowCount) {
        return res.status(409).json({
          error: 'Email already registered'
        });
      }

      res.status(201).json({
        message: 'Registration successful'
      });

    } catch {
      res.status(500).json({
        error: 'Registration failed'
      });
    }
  });

  // LOGIN

  app.post('/auth/login', async (req, res) => {
    try {

      const { email, password } = req.body;

      if (
        typeof email !== 'string' ||
        typeof password !== 'string'
      ) {
        return res.status(400).json({
          error: 'Email and password are required'
        });
      }

      const result = await q(
        'SELECT * FROM application.users WHERE email=$1',
        [email.trim().toLowerCase()]
      );

      const user = result.rows[0];

      if (
        !user ||
        !(await verifyPassword(
          password,
          user.password_hash
        ))
      ) {
        return res.status(401).json({
          error: 'Invalid email or password'
        });
      }

      const profile = {
        id: user.id,
        email: user.email,
        role: user.role
      };

      const token = generateToken(profile);

      res.json({
        token,
        user: profile
      });

    } catch {
      res.status(500).json({
        error: 'Login failed'
      });
    }
  });

  // APPLICATION SUBMISSION

  route('post', '/candidates', async (r: any) => {

    await q(`
      INSERT INTO application.candidates
      VALUES ($1, $2)
      ON CONFLICT DO NOTHING
    `, [r.body.id, r.body]);

    return { ok: true };
  });

  // PAYMENT CALLBACK

  route('post', '/payment/callback', async (r: any) => {

    if (r.body.status !== 'success') {
      return { pending: true };
    }

    await q(`
      INSERT INTO application.payments
      VALUES ($1, $2)
      ON CONFLICT DO NOTHING
    `, [
      r.body.id,
      r.body.gateway
    ]);

    const result = await q(
      'SELECT id FROM application.payments WHERE id=$1',
      [r.body.id]
    );

    return {
      paid: !!result.rowCount
    };
  });

  route('get', '/payments', async () => {
    return (
      await q('SELECT * FROM application.payments')
    ).rows;
  });
}

// ALLOCATION SERVICE

if (role === 'allocation') {
registerRecoveryRoutes(route, cards);
registerCardRebuild(route,pool);
  registerCardVerification(app, q);
  registerQueuedWorker(route, (r:any)=>registerAllocationRoutes(r,pool), 'allocation-jobs', false);
registerPhotoRoutes(route, pool);

  route('get', '/me/card-status', async (r:any) => {
    const result = await q(`SELECT s.revision, c.object_key FROM allocation.seats s LEFT JOIN allocation.cards c ON c.id=s.id AND c.revision=s.revision WHERE s.id=$1`, [r.user.id]);
    return {status: !result.rowCount ? 'unallocated' : result.rows[0].object_key ? 'ready' : 'pending'};
  });
  // DOWNLOAD ADMIT CARD

  app.get('/me/admit-card', async (req, res) => {

    try {

      const user = (req as any).user;

      if (!user || user.role !== 'candidate') {
        return res.status(403).json({
          error: 'Access denied'
        });
      }

      const result = await q(
        'SELECT c.object_key FROM allocation.cards c JOIN allocation.seats s ON s.id=c.id WHERE c.id=$1 AND c.revision=s.revision',
        [user.id]
      );

      if (!result.rowCount) {
        return res.status(404).json({
          error: 'Admit card is not available yet'
        });
      }

      const object = await s3.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: result.rows[0].object_key
        })
      );

      if (!object.Body) {
        return res.status(404).json({
          error: 'Admit card file not found'
        });
      }

      const bytes =
        await object.Body.transformToByteArray();

      res.setHeader(
        'Content-Type',
        'application/pdf'
      );

      res.setHeader(
        'Content-Disposition',
        'attachment; filename="ParikshaHub-AdmitCard.pdf"'
      );

      res.send(Buffer.from(bytes));

    } catch (error) {

      console.error(error);

      res.status(500).json({
        error: 'Unable to download admit card'
      });
    }
  });

  // EXAM CENTRE ALLOCATION

  route('post', '/allocate', async (r: any) => {

    const result = allocate(
      r.body.candidates,
      r.body.centres
    );

    const c = await pool.connect();

    try {

      await c.query('BEGIN');

      await c.query(
        'LOCK TABLE allocation.seats IN EXCLUSIVE MODE'
      );

      await c.query(
        'DELETE FROM allocation.seats'
      );

      for (const x of result) {

        if (!x.centre) continue;

        await c.query(`
          INSERT INTO allocation.seats(id,centre,revision) VALUES ($1,$2,nextval('allocation.card_revision'))
        `, [x.id, x.centre]);
        const revision = Number(
          (await c.query(
            'SELECT revision FROM allocation.seats WHERE id=$1',
            [x.id]
          )).rows[0].revision
        );

        await c.query(`
          INSERT INTO allocation.outbox(id, payload)
          VALUES ($1, $2)
          ON CONFLICT DO NOTHING
        `, [
          hash(JSON.stringify([x.id,revision])), {...x,revision}
        ]);
      }

      await c.query('COMMIT');

    } catch (e) {

      await c.query('ROLLBACK');
      throw e;

    } finally {

      c.release();
    }

    return result;
  });

  // VIEW ADMIT CARD STATUS

  route('get', '/cards', async () => {
    return (
      await q(
        'SELECT c.* FROM allocation.cards c JOIN allocation.seats s ON c.id=s.id AND c.revision=s.revision ORDER BY c.id'
      )
    ).rows;
  });
}

// SCORING SERVICE

if (role === 'scoring') {
registerRecoveryRoutes(route, scores);
registerReadModelRoutes(route, q);
registerEventRoutes(route, pool);
registerAttendanceRoutes(route, pool);
registerNotificationRoutes(route, q, role);
registerRevisionRoutes(route, q);
registerObjectionRoutes(route, pool);
registerReviewRoutes(route, pool, put, hash);
registerImageProvenance(route,pool,put);
registerSelectionRoutes(route,pool);

  // UPLOAD ANSWER SHEET PART

  route('post', '/upload/part', async (r: any) => {

    const { id, part, data } = r.body;

    if (
      !id ||
      !Number.isInteger(part) ||
      part < 0 ||
      !Array.isArray(data)
    ) {
      throw Error('Invalid upload part');
    }

    await q(`
      INSERT INTO scoring.uploads
      VALUES ($1, $2, $3)
      ON CONFLICT DO NOTHING
    `, [
      id,
      part,
      JSON.stringify(data)
    ]);

    const existing = await q(`
      SELECT id FROM scoring.uploads
      WHERE id=$1 AND part=$2 AND data=$3::jsonb
    `, [
      id,
      part,
      JSON.stringify(data)
    ]);

    if (!existing.rowCount) {
      throw Error('Conflicting duplicate part');
    }

    return { ok: true };
  });

  // COMPLETE ANSWER SHEET UPLOAD

  route('post', '/upload/finish', async (r: any) => {

    const { id, parts, shift } = r.body;

    const rows = (
      await q(`
        SELECT * FROM scoring.uploads
        WHERE id=$1 ORDER BY part
      `, [id])
    ).rows;

    if (
      rows.length !== parts ||
      rows.some((x, i) => x.part !== i)
    ) {
      throw Error('missing parts');
    }

    const answers = rows.flatMap(x => x.data);
    if (
      answers.length === 0 ||
      answers.length > 150 ||
      answers.some(a => !['A','B','C','D',null].includes(a))
    ) {
      await q(`
        INSERT INTO scoring.manual_review
        (id,shift,reason)
        VALUES($1,$2,$3)
        ON CONFLICT(id) DO NOTHING
      `,[id,shift,'Corrupt answer sheet']);
      console.warn(JSON.stringify({event:'ManualReviewRequired',sheetId:id,shift})); return {ok:false,status:'manual_review'};
    }

    const key = `sheets/${hash(JSON.stringify([id,shift,answers]))}.json`;

    await put(
      key,
      JSON.stringify(answers)
    );

    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('LOCK TABLE scoring.keys IN SHARE MODE');
      await c.query(`INSERT INTO scoring.sheets VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[id,shift,key,JSON.stringify(answers)]);
      const keys = await c.query('SELECT version FROM scoring.keys');
      for (const k of keys.rows) {
        await c.query(`INSERT INTO scoring.outbox(id,payload) VALUES($1,$2) ON CONFLICT DO NOTHING`,[hash(k.version+id),{schemaVersion:2,payload:{candidateId:id,keyVersion:k.version}}]);
      }
      await c.query('COMMIT');
    } catch(e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }

    return { ok: true };
  });

  // CREATE ANSWER KEY AND QUEUE SCORING

  route('post', '/keys', async (r: any) => {

    const { version, key } = r.body;

    const c = await pool.connect();

    try {

      await c.query('BEGIN');

      await c.query(`
        INSERT INTO scoring.keys VALUES($1,$2)
      `, [
        version,
        JSON.stringify(key)
      ]);

      const sheets = (
        await c.query(
          'SELECT id FROM scoring.sheets'
        )
      ).rows;

      for (const s of sheets) {

        await c.query(`
          INSERT INTO scoring.outbox(id, payload)
          VALUES ($1, $2)
          ON CONFLICT DO NOTHING
        `, [
          hash(version + s.id),
          {
            version,
            id: s.id
          }
        ]);
      }

      await c.query('COMMIT');

      return {
        queued: sheets.length
      };

    } catch (e) {

      await c.query('ROLLBACK');
      throw e;

    } finally {

      c.release();
    }
  });

  // VIEW DRAFT MARKS

  route('get', '/marks/:version', async (r: any) => {

    const rows = (
      await q(
        'SELECT * FROM scoring.marks WHERE version=$1',
        [r.params.version]
      )
    ).rows.map(x => ({
      ...x,
      raw: Number(x.raw)
    }));

    return normalize(rows);
  });

  // PUBLISH RESULTS - ADMIN ONLY

  registerNormalizationCorrection(route,pool);
route('post', '/publish', async (req: any) => {
const pendingReviews = await q(
    "SELECT COUNT(*) AS count FROM scoring.manual_review WHERE status='pending'"
);
if (Number(pendingReviews.rows[0].count) > 0) {
    throw Error('Manual reviews must finish before publication');
}

    const { version } = req.body;

    if (req.user?.role !== 'admin') {
      throw Error(
        'Only administrators can publish results'
      );
    }

    if (
      typeof version !== 'string' ||
      !version.trim()
    ) {
      throw Error('Answer key version is required');
    }

    const client = await pool.connect();

    try {

      await client.query(
        'BEGIN ISOLATION LEVEL REPEATABLE READ'
      );

      const rows = (
        await client.query(`
          SELECT * FROM scoring.marks
          WHERE version=$1
        `, [version])
      ).rows.map(x => ({
        ...x,
        raw: Number(x.raw)
      }));

      const missing = await client.query(`
        SELECT s.id
        FROM scoring.sheets s
        LEFT JOIN scoring.marks m
        ON s.id = m.id AND m.version = $1
        WHERE m.id IS NULL
      `, [version]);

      if (!rows.length || missing.rowCount) {
        throw Error('Scoring is not complete');
      }

      const conflicts = await client.query(`
        SELECT s.id
        FROM scoring.sheets s
        JOIN scoring.attendance a
        ON a.candidate_id=s.id
        WHERE a.status='absent'
        LIMIT 1
      `);
      if (conflicts.rowCount) {
        throw Error('Resolve attendance conflicts before publication');
      }
      const results = rankResults(normalize(rows));
const releaseAt = new Date(
    req.body.releaseAt ?? (await client.query('SELECT public.exam_now() AS now')).rows[0].now
);
if (!Number.isFinite(releaseAt.getTime())) {
    throw Error('Invalid publication date');
}

      const saved = await client.query(`
        INSERT INTO scoring.publications(version,data,release_at,reason) VALUES($1,$2,$3,$4)
        ON CONFLICT DO NOTHING
      `, [version, JSON.stringify(results), releaseAt.toISOString(), req.body.reason || "Initial publication"]);

      await client.query(
          'LOCK TABLE scoring.publication_audit IN EXCLUSIVE MODE'
      );
      const previousAudit = await client.query(`
          SELECT version,revision
          FROM scoring.publication_audit
          ORDER BY revision DESC LIMIT 1
      `);
      const previousVersion =
          previousAudit.rows[0]?.version ?? null;
      const revision =
          Number(previousAudit.rows[0]?.revision ?? 0) + 1;
      const calculateStats = (values: number[]) => {
          const mean =
              values.reduce((a,b) => a+b,0) / values.length;
          const sd = Math.sqrt(
              values.reduce(
                  (a,b) => a+(b-mean)**2,0
              ) / values.length
          );
          return { count: values.length, mean, sd };
      };
      const grouped = new Map<string,number[]>();
      for (const row of rows) {
          const shift = String(row.shift);
          if (!grouped.has(shift)) {
              grouped.set(shift,[]);
          }
          grouped.get(shift)!.push(Number(row.raw));
      }
      const normalization = {
          formulaVersion: 1,
          zeroVariancePolicy: 'overall-mean',
          overall: calculateStats(
              rows.map(r => Number(r.raw))
          ),
          shifts: Object.fromEntries(
              [...grouped.entries()].map(
                  ([shift,values]) =>
                      [shift,calculateStats(values)]
              )
          )
      };
      await client.query(`
          INSERT INTO scoring.publication_audit
          (version,revision,previous_version,reason,normalization)
          VALUES($1,$2,$3,$4,$5)
          ON CONFLICT(version) DO NOTHING
      `, [
          version,
          revision,
          previousVersion,
          req.body.reason || 'Initial publication',
          JSON.stringify(normalization)
      ]);
      await client.query(`
          INSERT INTO scoring.mark_trace
          (
              version,candidate_id,sheet_object_key,
              key_version,shift,raw,wrong,normalized,
              merit_rank,previous_rank
          )
          SELECT
              $1,
              r->>'id',
              s.object_key,
              $1,
              r->>'shift',
              (r->>'raw')::numeric,
              (r->>'wrong')::integer,
              (r->>'normalized')::numeric,
              (r->>'rank')::integer,
              old.merit_rank
          FROM jsonb_array_elements($2::jsonb) r
          LEFT JOIN scoring.sheets s ON s.id=r->>'id'
          LEFT JOIN scoring.mark_trace old
              ON old.version=$3
              AND old.candidate_id=r->>'id'
          ON CONFLICT DO NOTHING
      `, [
          version,
          JSON.stringify(results),
          previousVersion
      ]);
      if (!saved.rowCount) {
        throw Error('Results already published');
      }
await client.query(`
    INSERT INTO scoring.result_read_model
    (version,candidate_id,data,release_at)
    SELECT p.version,r->>'id',r,p.release_at
    FROM scoring.publications p
    CROSS JOIN LATERAL jsonb_array_elements(p.data) r
    WHERE p.version=$1
    ON CONFLICT DO NOTHING
`, [version]);
await client.query(`
    INSERT INTO scoring.event_history
    (event_id,event_type,schema_version,payload)
    SELECT $1,'ResultsPublished',1,
        jsonb_build_object(
            'version',version,
            'results',data,
            'releaseAt',release_at,
            'reason',reason,
            'publishedAt',published_at
        )
    FROM scoring.publications
    WHERE version=$2
    ON CONFLICT DO NOTHING
`, [
    hash('ResultsPublished:' + version),
    version
]);

      await client.query('COMMIT');

      return {
        message: 'Results published successfully',
        version,
        candidates: results.length
      };

    } catch (error) {

      await client.query('ROLLBACK');
      throw error;

    } finally {

      client.release();
    }
  });

  // VIEW PUBLISHED RESULT - CANDIDATE ONLY

  route(
    'get',
    '/me/results/:version',
    async (req: any) => {

      if (req.user?.role !== 'candidate') {
        throw Error('Candidate access required');
      }

      const result = await q(`
        SELECT * FROM scoring.publications
        WHERE version=$1 AND release_at <= public.exam_now()
      `, [req.params.version]);

      if (!result.rowCount) {
        throw Error(
          'Results have not been published yet'
        );
      }

      const publication = result.rows[0];

      const marks = publication.data.find(
        (x: any) => x.id === req.user.id
      );

      if (!marks) {
        throw Error('Your result is not available');
      }

      return {
        status: 'Published',
        ...marks,
        publishedAt: publication.published_at
      };
    }
  );
}

// OUTBOX EVENT PROCESSOR

if (
  role === 'allocation' ||
  role === 'scoring'
) {

  const queue =
    role === 'allocation' ? cards : scores;

  setInterval(async () => {

    try {

      const OUTBOX_MAX_PENDING=Number(
    process.env.OUTBOX_MAX_PENDING || 10000
);
const backlog=await queue.getJobCounts(
    'waiting','active','delayed','prioritized'
);
const pending=Object.values(backlog)
    .reduce((sum,n)=>sum+Number(n),0);
if(pending>=OUTBOX_MAX_PENDING){
    console.warn(JSON.stringify({
        event:'BackpressureActivated',
        role,pending
    }));
    return;
}const rows = (
        await q(`
          SELECT * FROM ${role}.outbox
          WHERE NOT sent ORDER BY COALESCE((payload->>'priority')::int,10) LIMIT 100
        `)
      ).rows;

      for (const row of rows) {

        await queue.add(
          role,
          { ...row.payload, correlationId: row.payload.correlationId || row.id },
          {
            jobId: row.id,
priority: row.payload.priority ?? 10,
            attempts: 8,
            backoff: {
              type: 'exponential',
              delay: 1000
            }
          }
        );

        await q(`
          UPDATE ${role}.outbox
          SET sent=true WHERE id=$1
        `, [row.id]);
      }

    } catch (e) {

      console.error(e);
    }

  }, 1000);
}

// ADMIT CARD BACKGROUND WORKER

if (role === 'cards') {

  new Worker(
    'cards',
    async job => {
      const correlationId = job.data.correlationId || String(job.id);
      console.log(JSON.stringify({
          event: 'WorkerJobStarted',
          queue: job.queueName,
          jobId: job.id,
          correlationId,
          attempt: job.attemptsMade + 1
      }));

const { id, centre } = job.data;
const revision = job.data.revision ?? 1;
const shift = job.data.shift ?? '1';
const current = await q(
    'SELECT id, photo FROM allocation.seats WHERE id=$1 AND centre=$2 AND revision=$3 AND shift=$4',
    [id, centre, revision, shift]
);
if (!current.rowCount) return;

console.log(`Processing admit card: ${id}`);


      const key =
        `cards/${hash(JSON.stringify([id, centre, shift, revision]))}.pdf`;

      const qr = await QRCode.toDataURL(`${process.env.PUBLIC_URL || "http://localhost:5173"}/api/3002/verify/${cardToken(key)}`);

      const doc = new PDFDocument();

      const chunks: Buffer[] = [];

      doc.on('data', x => chunks.push(x));

      const done = new Promise<Buffer>(
        (resolve, reject) => {
          doc.on('end', () =>
            resolve(Buffer.concat(chunks))
          );
          doc.on('error', reject);
        }
      );

      doc.fontSize(24).text(
        'ParikshaHub Admit Card'
      );

      doc.fontSize(14).text(
        `Candidate: ${id}\nCentre: ${centre}\nShift: ${shift}\nRevision: ${revision}`
      );

      doc.image(
        Buffer.from(
          qr.split(',')[1],
          'base64'
        ),
        { width: 100 }
      );

      if (current.rows[0].photo) {
    const photo = current.rows[0].photo;
    doc.image(
        Buffer.from(photo.split(',')[1], 'base64'),
        { fit: [100, 120] }
    );
}
doc.end();

      await put(key, await done);

      await q(`
        INSERT INTO allocation.cards
(id, object_key, revision, token)
SELECT $1, $2, $3, $4
FROM allocation.seats
WHERE id=$1 AND centre=$5
AND revision=$3 AND shift=$6
ON CONFLICT(id) DO UPDATE SET
object_key=excluded.object_key,
revision=excluded.revision,
token=excluded.token
WHERE allocation.cards.revision <= excluded.revision
`, [id, key, revision, cardToken(key), centre, shift]);

    },
    {
      connection: redis
    }
  );
}

// SCORING BACKGROUND WORKER

if (role === 'scores') {

  new Worker(
    'scores',
    async job => {
      const correlationId = job.data.correlationId || String(job.id);
      console.log(JSON.stringify({
          event: 'WorkerJobStarted',
          queue: job.queueName,
          jobId: job.id,
          correlationId,
          attempt: job.attemptsMade + 1
      }));

      const { id, version } = decodeScoreEvent(job.data);

      const sheet = (
        await q(
          'SELECT * FROM scoring.sheets WHERE id=$1',
          [id]
        )
      ).rows[0];

      const key = (
        await q(
          'SELECT * FROM scoring.keys WHERE version=$1',
          [version]
        )
      ).rows[0];

      if (!sheet || !key) throw Error('Missing sheet or key');
      const client = await pool.connect();
      try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id]);
      const attendance = await client.query('SELECT status FROM scoring.attendance WHERE candidate_id=$1', [id]);
      if (attendance.rows[0]?.status === 'absent') {
        await client.query('COMMIT');
        return;
      }
      const result = score(sheet.answers, selectShiftKey(key.data, sheet.shift));

      await client.query(`
        INSERT INTO scoring.marks
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT DO NOTHING
      `, [
        version,
        id,
        sheet.shift,
        result.raw,
        result.wrong
      ]);
      await client.query('COMMIT');
      } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }

    },
    {
      connection: redis
    }
  );
}

// EXTERNAL SERVICES SIMULATOR

if (role === 'simulator') {
registerNotificationRoutes(route, q, role);

  registerGatewayRoutes(route, q);
registerQueuedWorker(route, registerScanningHub, 'scanning-jobs', false);

route('post', '/sms', async () => ({
    accepted: true
  }));

  route('post', '/whatsapp', async () => ({
    accepted: true
  }));

  route('post', '/department', async () => ({
    accepted: true
  }));
}

// START SERVER

app.listen(3000, () => {
  console.log(`${role} ready`);
});

if (role === 'allocation-worker') {
    registerQueuedWorker(
        route,
        (r:any)=>registerAllocationRoutes(r,pool),
        'allocation-jobs',
        true
    );
}
if (role === 'scanning-worker') {
    registerQueuedWorker(
        route,
        registerScanningHub,
        'scanning-jobs',
        true
    );
}
if (role === 'notifications') {
    registerPublicationConsumer(pool);
    registerNotificationRoutes(route,q,role);
}