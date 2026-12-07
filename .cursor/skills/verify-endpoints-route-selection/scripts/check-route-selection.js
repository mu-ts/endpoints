#!/usr/bin/env node
'use strict';

/**
 * Conformance: real Router.handle lookup vs exact-then-ANY property.
 */
const fs = require('fs');
const path = require('path');

const skillDir = path.resolve(__dirname, '..');
const root = process.env.ENDPOINTS_VERIFY_ROOT || path.resolve(skillDir, '../../..');
const proofDir = process.env.ROUTE_SELECTION_PROOF_DIR || path.join(skillDir, 'proof');
fs.mkdirSync(proofDir, { recursive: true });

const { HttpHandler, Router, Headers, post, any, get } = require(path.join(root, 'lib'));

function mockEvent(overrides) {
  const base = {
    resource: '/items',
    path: '/items',
    httpMethod: 'GET',
    headers: { 'content-type': 'application/json' },
    body: null,
    isBase64Encoded: false,
    requestContext: { accountId: '1', apiId: 'a', authorizer: null, requestId: 'route-selection' },
  };
  return Object.assign(base, overrides, {
    requestContext: Object.assign({}, base.requestContext, (overrides && overrides.requestContext) || {}),
  });
}

function mockContext() {
  return {
    awsRequestId: 'aws-1',
    functionName: 'check',
    functionVersion: '1',
    invokedFunctionArn: 'arn',
    memoryLimitInMB: '128',
    logGroupName: 'g',
    logStreamName: 's',
  };
}

function parseBody(body) {
  return typeof body === 'string' ? JSON.parse(body) : body;
}

/** Oracle: exact path:action, else path:ANY, else null. */
function oracle(routes, resource, action) {
  const exact = routes[`${resource}:${action}`];
  if (exact) return exact;
  const anyRoute = routes[`${resource}:ANY`];
  if (anyRoute) return anyRoute;
  return null;
}

async function main() {
  Router.resetForTests();
  HttpHandler.resetForTests();
  Headers.resetForTests();

  class Suite {
    create() {
      return Promise.resolve({ statusCode: 201, body: { handler: 'create' } });
    }
    catchAll() {
      return Promise.resolve({ statusCode: 200, body: { handler: 'catchAll' } });
    }
    onlyGet() {
      return Promise.resolve({ statusCode: 200, body: { handler: 'onlyGet' } });
    }
  }
  const proto = Suite.prototype;
  for (const [name, dec] of [
    ['create', post('/items')],
    ['catchAll', any('/items')],
    ['onlyGet', get('/readonly')],
  ]) {
    const d = Object.getOwnPropertyDescriptor(proto, name);
    Object.defineProperty(proto, name, dec(proto, name, d));
  }

  const router = HttpHandler.instance().router();
  const registry = Router.routes();
  const cases = [];

  async function run(httpMethod, resource, expectedHandler) {
    const expected = oracle(registry, resource, httpMethod);
    const expectedId = expected ? expected.functionName : null;
    const result = await router.handle(
      mockEvent({
        httpMethod,
        resource,
        path: resource,
        body: httpMethod === 'GET' || httpMethod === 'DELETE' ? null : JSON.stringify({}),
        headers: { 'content-type': 'application/json' },
      }),
      mockContext()
    );
    const body = parseBody(result.body);
    const actualId = result.statusCode === 501 ? null : body && body.handler ? body.handler : `status-${result.statusCode}`;
    const ok =
      actualId === expectedId &&
      actualId === expectedHandler &&
      ((expectedHandler === null && result.statusCode === 501) || (expectedHandler !== null && result.statusCode < 500));
    cases.push({ httpMethod, resource, expectedId, actualId, statusCode: result.statusCode, ok });
  }

  await run('POST', '/items', 'create');
  await run('PUT', '/items', 'catchAll');
  await run('GET', '/readonly', 'onlyGet');
  await run('DELETE', '/missing', null);

  const report = {
    property: 'Lookup uses path:action exact match, else path:ANY, else 501.',
    coveredFiles: ['src/endpoints/services/Router.ts', 'src/HttpHandler.ts', 'src/endpoints/decorators/post.ts', 'src/endpoints/decorators/any.ts'],
    coveredFunctions: ['Router.handle', 'Router.register', 'Router.routes'],
    cases,
    ok: cases.every((c) => c.ok),
  };

  const out = path.join(proofDir, 'conformance-report.json');
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ok: report.ok, report: out, cases }, null, 2));
  if (!report.ok) process.exit(1);

  // Child: if ANY were preferred, POST would hit catchAll — prove product prefers create.
  const { spawnSync } = require('child_process');
  const child = `
    const path = require('path');
    const root = ${JSON.stringify(root)};
    const { HttpHandler, Router, Headers, post, any } = require(path.join(root, 'lib'));
    Router.resetForTests(); HttpHandler.resetForTests(); Headers.resetForTests();
    class S {
      create(){ return Promise.resolve({ statusCode: 201, body: { handler: 'create' } }); }
      catchAll(){ return Promise.resolve({ statusCode: 200, body: { handler: 'catchAll' } }); }
    }
    const p = S.prototype;
    for (const [n,d] of [['create', post('/items')], ['catchAll', any('/items')]]) {
      const desc = Object.getOwnPropertyDescriptor(p, n);
      Object.defineProperty(p, n, d(p, n, desc));
    }
    HttpHandler.instance().router().handle({
      resource:'/items', path:'/items', httpMethod:'POST',
      headers:{'content-type':'application/json'}, body:'{}',
      requestContext:{ accountId:'1', apiId:'a', authorizer:null, requestId:'x' }
    }, { awsRequestId:'1', functionName:'t', functionVersion:'1', invokedFunctionArn:'a', memoryLimitInMB:'128', logGroupName:'g', logStreamName:'s' })
    .then((res) => {
      const body = JSON.parse(res.body);
      if (res.statusCode !== 201 || body.handler !== 'create') { console.error('ALT_FAIL', res); process.exit(1); }
      console.log('ALT_OK exact beats ANY');
    }).catch((e) => { console.error(e); process.exit(1); });
  `;
  const alt = spawnSync(process.execPath, ['-e', child], { encoding: 'utf8' });
  fs.writeFileSync(path.join(proofDir, 'alt-exact-over-any.log'), alt.stdout + alt.stderr);
  if (alt.status !== 0) {
    console.error(alt.stdout, alt.stderr);
    process.exit(alt.status || 1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
