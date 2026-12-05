const login = await fetch(
  'http://application:3000/auth/login',
  {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      email: 'admin@parikshahub.com',
      password: process.env.ADMIN_PASSWORD
    })
  }
);

if (!login.ok) {
  throw new Error('Admin login failed');
}

const { token } = await login.json();

const url = process.env.LOAD_URL ||
  'http://scoring:3000/marks/student-v1';

const start = Date.now();

const results = await Promise.all(
  Array.from({ length: 100 }, async () => {
    const t = Date.now();

    const r = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    await r.text();

    return {
      ok: r.ok,
      ms: Date.now() - t
    };
  })
);

const success = results.filter(x => x.ok).length;

console.log({
  requests: 100,
  success,
  failed: 100 - success,
  elapsedMs: Date.now() - start,
  p95: results.map(x => x.ms)
    .sort((a, b) => a - b)[94]
});

if (success !== 100) {
  process.exitCode = 1;
}