import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { allocate } from './core.js';

const hosts = process.env.HOSTS?.split(',') || [
  'http://application:3000',
  'http://allocation:3000',
  'http://scoring:3000',
  'http://simulator:3000'
];

const password = process.env.ADMIN_PASSWORD;

if (!password) {
  throw Error('ADMIN_PASSWORD is missing');
}

// ADMIN AUTHENTICATION

const login = await fetch(hosts[0] + '/auth/login', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({
    email: 'admin@parikshahub.com',
    password
  })
});

if (!login.ok) {
  throw Error('Admin authentication failed');
}

const session = await login.json();

const headers = {
  'Content-Type': 'application/json',
  Authorization: `Bearer ${session.token}`
};

// COMMON API FUNCTION

async function call(
  i: number,
  path: string,
  body?: any
) {
  const response = await fetch(hosts[i] + path, {
    headers,
    ...(body === undefined
      ? {}
      : {
          method: 'POST',
          body: JSON.stringify(body)
        })
  });

  if (!response.ok) {
    throw Error(await response.text());
  }

  return response.json();
}

const id = 'demo-' + randomUUID();
const n = Number(process.argv[2] || 1);

// WAIT FOR BACKGROUND WORKERS

async function wait(fn: () => Promise<boolean>) {
  for (let i = 0; i < 180; i++) {
    if (await fn()) return;

    await new Promise(resolve =>
      setTimeout(resolve, 1000)
    );
  }

  throw Error('Worker processing timeout');
}

// SCENARIO 1: DUPLICATE PAYMENT CALLBACKS

if (n === 1) {
  console.log('Scenario 1: Duplicate payment callbacks');

  await call(3, '/payment', {
    id,
    gateway: id
  });

  await call(3, '/payment', {
    id,
    gateway: id
  });

  const payments = await call(0, '/payments');

  assert.equal(
    payments.filter((x: any) => x.id === id).length,
    1
  );

  console.log('PASS: Duplicate payment prevented');
}

// SCENARIO 2: LARGE-SCALE ALLOCATION

else if (n === 2) {
  console.log('Scenario 2: Allocating 900,000 candidates');

  const candidates = Array.from(
    { length: 900000 },
    (_, i) => ({
      id: `candidate-${i}`,
      time: i,
      prefs: ['A'],
      accessible: i % 2 === 0
    })
  );

  const centres = [
    {
      id: 'A1',
      district: 'A',
      capacity: 450000,
      accessible: true
    },
    {
      id: 'A2',
      district: 'A',
      capacity: 450000,
      accessible: false
    }
  ];

  const start = Date.now();

  const first = allocate(candidates, centres);
  const second = allocate(candidates, centres);

  assert.equal(first.length, 900000);

  assert.deepEqual(first, second);

  const counts = new Map<string, number>();

  for (const row of first) {
    assert.ok(row.centre);

    counts.set(
      row.centre!,
      (counts.get(row.centre!) || 0) + 1
    );
  }

  assert.ok((counts.get('A1') || 0) <= 450000);
  assert.ok((counts.get('A2') || 0) <= 450000);

  const accessibleIds = new Set(
    candidates
      .filter(x => x.accessible)
      .map(x => x.id)
  );

  for (const row of first) {
    if (accessibleIds.has(row.id)) {
      assert.equal(row.centre, 'A1');
    }
  }

  console.log('PASS: Capacity limits respected');
  console.log('PASS: Deterministic allocation');
  console.log('PASS: Accessibility requirements respected');
  console.log('Elapsed milliseconds:', Date.now() - start);
}

// SCENARIO 4: ADMIT CARD WORKER RECOVERY

else if (n === 4) {
  console.log('Scenario 4: Admit card worker recovery');

  const input = {
    candidates: Array.from(
      { length: 20 },
      (_, i) => ({
        id: id + '-' + i,
        time: i,
        prefs: ['A'],
        accessible: i % 2 === 0
      })
    ),

    centres: [
      {
        id: 'A1',
        district: 'A',
        capacity: 20,
        accessible: true
      }
    ]
  };

  const allocated = await call(
    1,
    '/allocate',
    input
  );

  assert.equal(
    allocated.filter((x: any) => x.centre).length,
    20
  );

  console.log('20 candidates allocated');
  console.log('Waiting for admit cards...');
  console.log('Restart the cards worker from another terminal.');

  await wait(async () => {
    const rows = await call(1, '/cards');

    return rows.filter(
      (x: any) => x.id.startsWith(id)
    ).length === 20;
  });

  console.log('PASS: All 20 admit cards generated');
}

// SCENARIO 7: RESUMABLE UPLOAD

else if (n === 7) {
  console.log('Scenario 7: Resumable answer sheet upload');

  await call(2, '/upload/part', {
    id,
    part: 0,
    data: ['A']
  });

  // Duplicate upload

  await call(2, '/upload/part', {
    id,
    part: 0,
    data: ['A']
  });

  // Reject incomplete upload

  await assert.rejects(
    () => call(2, '/upload/finish', {
      id,
      parts: 2,
      shift: '1'
    }),
    /missing parts/
  );

  // Reject conflicting duplicate

  await assert.rejects(
    () => call(2, '/upload/part', {
      id,
      part: 0,
      data: ['C']
    }),
    /Conflicting duplicate part/
  );

  // Resume upload

  await call(2, '/upload/part', {
    id,
    part: 1,
    data: ['B']
  });

  await call(2, '/upload/finish', {
    id,
    parts: 2,
    shift: '1'
  });

  // Repeat completion

  await call(2, '/upload/finish', {
    id,
    parts: 2,
    shift: '1'
  });

  console.log('PASS: Duplicate upload handled');
  console.log('PASS: Missing parts detected');
  console.log('PASS: Conflicting duplicate rejected');
  console.log('PASS: Upload resumed successfully');
}

// SCENARIO 10: REVISED ANSWER KEY

else if (n === 10) {
  console.log('Scenario 10: Revised answer key');

  await call(2, '/upload/part', {
    id,
    part: 0,
    data: ['A', 'B']
  });

  await call(2, '/upload/finish', {
    id,
    parts: 1,
    shift: '1'
  });

  const versions = [
    {
      version: id + '-original',
      key: [['A'], ['C']],
      expected: 0.75
    },
    {
      version: id + '-revised',
      key: [['A'], null],
      expected: 2
    }
  ];

  for (const item of versions) {
    await call(2, '/keys', {
      version: item.version,
      key: item.key
    });

    await wait(async () => {
      const rows = await call(
        2,
        '/marks/' + item.version
      );

      return rows.some(
        (x: any) =>
          x.id === id &&
          x.raw === item.expected &&
          Number.isFinite(x.normalized)
      );
    });

    console.log(
      'PASS:',
      item.version,
      'Raw marks:',
      item.expected
    );
  }

  const original = await call(
    2,
    '/marks/' + versions[0].version
  );

  assert.equal(
    original.find((x: any) => x.id === id).raw,
    0.75
  );

  console.log('PASS: Original marks preserved');
  console.log('PASS: Revised marks calculated');
}

else {
  throw Error('Scenario not implemented');
}

console.log('--------------------------------');
console.log('Scenario checks passed:', n);
console.log('--------------------------------');