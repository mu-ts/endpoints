'use strict';

const fs = require('fs');
const path = require('path');

const root = process.env.ENDPOINTS_VERIFY_ROOT || path.resolve(__dirname, '../../../..');
const { HttpHandler, Router, Headers, get, post, any } = require(path.join(root, 'lib'));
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

class RouteDemo {
  create(request) {
    return Promise.resolve({ statusCode: 201, body: { handler: 'create', got: request.body } });
  }

  catchAll(request) {
    return Promise.resolve({ statusCode: 200, body: { handler: 'catchAll', action: request.action } });
  }

  onlyGet() {
    return Promise.resolve({ statusCode: 200, body: { handler: 'onlyGet' } });
  }
}

const proto = RouteDemo.prototype;
function decorate(methodName, decoratorFn) {
  const descriptor = Object.getOwnPropertyDescriptor(proto, methodName);
  const wrapped = decoratorFn(proto, methodName, descriptor);
  Object.defineProperty(proto, methodName, wrapped);
}

decorate('create', post('/items'));
decorate('catchAll', any('/items'));
decorate('onlyGet', get('/readonly'));

const router = HttpHandler.instance().router();
const context = mockContext();
const evidence = { steps: [], routes: Object.keys(Router.routes()).sort() };

function record(step, result) {
  const entry = {
    step,
    statusCode: result.statusCode,
    body: parseBody(result.body),
    headers: result.headers || {},
  };
  evidence.steps.push(entry);
  return entry;
}

async function main() {
  let result = await router.handle(
    mockEvent({
      httpMethod: 'POST',
      resource: '/items',
      path: '/items',
      body: JSON.stringify({ n: 1 }),
      headers: { 'content-type': 'application/json' },
    }),
    context
  );
  let entry = record('exact-post', result);
  if (entry.statusCode !== 201 || entry.body.handler !== 'create') {
    throw new Error(`exact-post failed: ${JSON.stringify(entry)}`);
  }

  result = await router.handle(
    mockEvent({
      httpMethod: 'PUT',
      resource: '/items',
      path: '/items',
      body: JSON.stringify({ n: 2 }),
      headers: { 'content-type': 'application/json' },
    }),
    context
  );
  entry = record('any-fallback', result);
  if (entry.statusCode !== 200 || entry.body.handler !== 'catchAll' || entry.body.action !== 'PUT') {
    throw new Error(`any-fallback failed: ${JSON.stringify(entry)}`);
  }

  result = await router.handle(
    mockEvent({
      httpMethod: 'POST',
      resource: '/items',
      path: '/items',
      body: JSON.stringify({ n: 3 }),
      headers: { 'content-type': 'application/json' },
    }),
    context
  );
  entry = record('exact-over-any', result);
  if (entry.statusCode !== 201 || entry.body.handler !== 'create') {
    throw new Error(`exact-over-any failed: ${JSON.stringify(entry)}`);
  }

  result = await router.handle(
    mockEvent({ httpMethod: 'GET', resource: '/missing', path: '/missing', body: null }),
    context
  );
  entry = record('unimplemented-501', result);
  if (entry.statusCode !== 501) {
    throw new Error(`unimplemented-501 failed: ${JSON.stringify(entry)}`);
  }

  evidence.ok = true;
  const outPath = path.join(artifactsDir, 'route-dispatch.json');
  fs.writeFileSync(outPath, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({ ok: true, evidence: outPath, steps: evidence.steps.map((s) => s.step) }, null, 2));
}

main().catch((err) => {
  evidence.ok = false;
  evidence.error = String(err && err.stack ? err.stack : err);
  fs.writeFileSync(path.join(artifactsDir, 'route-dispatch.json'), JSON.stringify(evidence, null, 2));
  console.error(err);
  process.exit(1);
});
