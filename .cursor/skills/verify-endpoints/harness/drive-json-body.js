'use strict';

const fs = require('fs');
const path = require('path');

const root = process.env.ENDPOINTS_VERIFY_ROOT || path.resolve(__dirname, '../../../..');
const { HttpHandler, Router, Headers, post } = require(path.join(root, 'lib'));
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

class BodyDemo {
  echo(request) {
    return Promise.resolve({ statusCode: 200, body: { seen: request.body } });
  }
}

const descriptor = Object.getOwnPropertyDescriptor(BodyDemo.prototype, 'echo');
Object.defineProperty(BodyDemo.prototype, 'echo', post('/echo')(BodyDemo.prototype, 'echo', descriptor));

const evidence = { steps: [] };

async function main() {
  const result = await HttpHandler.instance().router().handle(
    mockEvent({
      httpMethod: 'POST',
      resource: '/echo',
      path: '/echo',
      body: JSON.stringify({ hello: 'world', n: 3 }),
      headers: { 'content-type': 'application/json' },
    }),
    mockContext()
  );
  const entry = { step: 'json-deserialize', statusCode: result.statusCode, body: parseBody(result.body), headers: result.headers || {} };
  evidence.steps.push(entry);
  if (entry.statusCode !== 200 || !entry.body.seen || entry.body.seen.hello !== 'world' || entry.body.seen.n !== 3) {
    throw new Error(`json-deserialize failed: ${JSON.stringify(entry)}`);
  }
  evidence.ok = true;
  const outPath = path.join(artifactsDir, 'json-body.json');
  fs.writeFileSync(outPath, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({ ok: true, evidence: outPath }, null, 2));
}

main().catch((err) => {
  evidence.ok = false;
  evidence.error = String(err && err.stack ? err.stack : err);
  fs.writeFileSync(path.join(artifactsDir, 'json-body.json'), JSON.stringify(evidence, null, 2));
  console.error(err);
  process.exit(1);
});
