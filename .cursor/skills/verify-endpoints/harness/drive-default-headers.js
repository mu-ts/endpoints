'use strict';

const fs = require('fs');
const path = require('path');

const root = process.env.ENDPOINTS_VERIFY_ROOT || path.resolve(__dirname, '../../../..');
const { HttpHandler, Router, Headers, get } = require(path.join(root, 'lib'));
const { mockEvent, mockContext, parseBody } = require('./helpers/mock-event');

const artifactsDir = process.env.ENDPOINTS_VERIFY_ARTIFACTS_DIR;
if (!artifactsDir) {
  console.error('ENDPOINTS_VERIFY_ARTIFACTS_DIR is required');
  process.exit(2);
}
fs.mkdirSync(artifactsDir, { recursive: true });

Router.resetForTests();
HttpHandler.resetForTests();
Headers.resetForTests();

class HeaderDemo {
  ping() {
    return Promise.resolve({ statusCode: 200, body: { pong: true } });
  }
}

const descriptor = Object.getOwnPropertyDescriptor(HeaderDemo.prototype, 'ping');
Object.defineProperty(HeaderDemo.prototype, 'ping', get('/ping')(HeaderDemo.prototype, 'ping', descriptor));

const router = HttpHandler.instance().headers({ 'X-Verify': 'endpoints' }).router();
const evidence = { steps: [] };

async function main() {
  let result = await router.handle(
    mockEvent({ httpMethod: 'GET', resource: '/ping', path: '/ping', body: null }),
    mockContext()
  );
  let entry = {
    step: 'default-headers',
    statusCode: result.statusCode,
    body: parseBody(result.body),
    headers: result.headers || {},
  };
  evidence.steps.push(entry);
  if (entry.statusCode !== 200 || entry.body.pong !== true || entry.headers['X-Verify'] !== 'endpoints') {
    throw new Error(`default-headers failed: ${JSON.stringify(entry)}`);
  }

  result = await router.handle(
    mockEvent({ httpMethod: 'GET', resource: '/nope', path: '/nope', body: null }),
    mockContext()
  );
  entry = {
    step: 'default-headers-501',
    statusCode: result.statusCode,
    body: parseBody(result.body),
    headers: result.headers || {},
  };
  evidence.steps.push(entry);
  if (entry.statusCode !== 501 || entry.headers['X-Verify'] !== 'endpoints') {
    throw new Error(`default-headers-501 failed: ${JSON.stringify(entry)}`);
  }

  evidence.ok = true;
  const outPath = path.join(artifactsDir, 'default-headers.json');
  fs.writeFileSync(outPath, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({ ok: true, evidence: outPath }, null, 2));
}

main().catch((err) => {
  evidence.ok = false;
  evidence.error = String(err && err.stack ? err.stack : err);
  fs.writeFileSync(path.join(artifactsDir, 'default-headers.json'), JSON.stringify(evidence, null, 2));
  console.error(err);
  process.exit(1);
});
