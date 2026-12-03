const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { once } = require("node:events");
const path = require("node:path");
const { test } = require("node:test");

delete process.env.MONGO_URI;
process.env.NODE_ENV = "test";

const { startServer } = require("../server");

async function withServer(run) {
  const server = startServer(0);
  await once(server, "listening");
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  }
}

test("serves the landing page without database configuration", async () => {
  await withServer(async baseUrl => {
    const response = await fetch(baseUrl);
    const html = await response.text();

    assert.equal(response.status, 200);
    assert.match(html, /a clearer process/);
    assert.match(html, /css\/landing\.css/);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("x-frame-options"), "SAMEORIGIN");
    assert.match(response.headers.get("content-security-policy"), /object-src 'none'/);
    assert.match(response.headers.get("content-security-policy"), /script-src-attr 'unsafe-inline'/);
  });
});

test("reports preview mode and explains unavailable API workflows", async () => {
  await withServer(async baseUrl => {
    const healthResponse = await fetch(`${baseUrl}/api/health`);
    const health = await healthResponse.json();
    assert.equal(healthResponse.status, 200);
    assert.equal(health.data.status, "preview");
    assert.equal(health.data.database, "not_configured");

    const apiResponse = await fetch(`${baseUrl}/api/conferences`);
    const result = await apiResponse.json();
    assert.equal(apiResponse.status, 503);
    assert.match(result.message, /MONGO_URI/);
  });
});

test("rejects cross-origin API writes", async () => {
  await withServer(async baseUrl => {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://untrusted.example"
      },
      body: JSON.stringify({ email: "someone@example.test", password: "wrong-password", roleGroup: "user" })
    });

    assert.equal(response.status, 403);
  });
});

test("rate limits repeated sign-in requests", async () => {
  await withServer(async baseUrl => {
    let response;
    for (let attempt = 0; attempt < 11; attempt += 1) {
      response = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "someone@example.test",
          password: "wrong-password",
          roleGroup: "user"
        })
      });
    }

    assert.equal(response.status, 429);
  });
});

test("requires a TLS-enabled MongoDB connection in production", () => {
  const projectPath = path.resolve(__dirname, "..");
  const env = {
    ...process.env,
    NODE_ENV: "production",
    JWT_SECRET: "production-test-secret-that-is-long-enough",
    TRUST_PROXY_HOPS: "1"
  };
  const runServerImport = mongoUri => spawnSync(
    process.execPath,
    ["-e", "require('./server')"],
    {
      cwd: projectPath,
      env: { ...env, MONGO_URI: mongoUri },
      encoding: "utf8"
    }
  );
  const insecure = runServerImport("mongodb://localhost/conference");
  assert.notEqual(insecure.status, 0);
  assert.match(insecure.stderr, /MONGO_URI must enable TLS/);

  const secure = runServerImport("mongodb://localhost/conference?tls=true");
  assert.equal(secure.status, 0, secure.stderr);
});
