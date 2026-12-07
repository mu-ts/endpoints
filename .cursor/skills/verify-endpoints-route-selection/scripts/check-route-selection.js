#!/usr/bin/env node
'use strict';

/**
 * Conformance check: real EndpointRouter.handle vs the route-selection property.
 *
 * Property: among routes matching resource + method whose condition passes,
 * try highest priority first; first truthy response wins; else 501.
 *
 * Sync commit / coverage: see ../SKILL.md
 */
const fs = require('fs');
const path = require('path');

require('reflect-metadata');

const skillDir = path.resolve(__dirname, '..');
const root = process.env.ENDPOINTS_VERIFY_ROOT || path.resolve(skillDir, '../../..');
const proofDir = process.env.ROUTE_SELECTION_PROOF_DIR || path.join(skillDir, 'proof');

const { EndpointRouter } = require(path.join(root, 'lib/EndpointRouter'));
const { EndpointRoutes } = require(path.join(root, 'lib/EndpointRoutes'));
const { HTTPAPIGatewayProxyResult } = require(path.join(root, 'lib/HTTPAPIGatewayProxyResult'));

fs.mkdirSync(proofDir, { recursive: true });

function mockEvent(overrides) {
  const base = {
    body: null,
    headers: { 'Content-Type': 'application/json' },
    multiValueHeaders: {},
    httpMethod: 'GET',
    isBase64Encoded: false,
    multiValueQueryStringParameters: null,
    path: '/v1/users/1',
    pathParameters: null,
    queryStringParameters: null,
    requestContext: {
      accountId: '1',
      apiId: 'api',
      authorizer: null,
      identity: { sourceIp: '127.0.0.1', userAgent: 'route-selection-check' },
      path: '/v1/users/1',
      protocol: 'HTTP/1.1',
      requestId: 'route-selection-check',
      requestTimeEpoch: Date.now(),
      resourceId: 'r',
      resourcePath: '/v1/users/{user-id}',
      stage: 'test',
    },
    resource: '/v1/users/{user-id}',
    stageVariables: null,
  };
  return Object.assign(base, overrides, {
    requestContext: Object.assign({}, base.requestContext, (overrides && overrides.requestContext) || {}),
  });
}

function mockContext() {
  return {
    awsRequestId: '1',
    callbackWaitsForEmptyEventLoop: false,
    functionName: 'check',
    functionVersion: '1',
    invokedFunctionArn: 'arn:local',
    memoryLimitInMB: '128',
    logGroupName: 'g',
    logStreamName: 's',
    getRemainingTimeInMillis: () => 1000,
    done() {},
    fail() {},
    succeed() {},
  };
}

/** Oracle matching EndpointRouter try-order (priority desc, first truthy). */
function oracleChoose(routes, resource, action, body) {
  const eligible = routes
    .filter((r) => r.resource === resource && r.action === action)
    .filter((r) => (r.condition ? !!r.condition(body) : true))
    .slice()
    .sort((a, b) => b.priority - a.priority);
  for (const r of eligible) {
    if (r.returns) return r.id;
  }
  return null;
}

function registerSuite(routes) {
  // Clear by requiring a fresh process — this script is one-shot.
  class Suite {}
  for (const r of routes) {
    const methodName = r.id;
    Suite.prototype[methodName] = function () {
      if (!r.returns) return Promise.resolve(undefined);
      return Promise.resolve(HTTPAPIGatewayProxyResult.setBody({ handler: r.id }).setStatusCode(200));
    };
    const descriptor = Object.getOwnPropertyDescriptor(Suite.prototype, methodName);
    EndpointRoutes.register(Suite.prototype, r.path, r.action, descriptor.value, descriptor, r.condition, r.priority);
  }
  EndpointRoutes.init(Suite, '/v1');
}

async function runCase(routes, httpMethod, bodyObj) {
  const body = bodyObj == null ? null : JSON.stringify(bodyObj);
  const parsed = bodyObj;
  const expectedId = oracleChoose(
    routes.map((r) => ({
      id: r.id,
      resource: `/v1${r.path}`,
      action: r.action,
      priority: r.priority,
      condition: r.condition,
      returns: r.returns,
    })),
    '/v1/users/{user-id}',
    httpMethod,
    parsed
  );

  // Re-register in a subprocess? Same process: routes accumulate.
  // This script registers once then runs all cases against that fixed table
  // with varying bodies/methods — returns flags are fixed per route id.
  const result = await EndpointRouter.handle(
    mockEvent({
      httpMethod,
      resource: '/v1/users/{user-id}',
      path: '/v1/users/1',
      body,
      headers: { 'Content-Type': 'application/json' },
      requestContext: { requestId: `case-${httpMethod}-${expectedId || 'none'}`, authorizer: null },
    }),
    mockContext()
  );

  const parsedBody = typeof result.body === 'string' ? JSON.parse(result.body) : result.body;
  const actualId =
    result.statusCode === 501 ? null : parsedBody && parsedBody.handler ? parsedBody.handler : `status-${result.statusCode}`;

  return {
    httpMethod,
    body: bodyObj,
    expectedId,
    actualId,
    statusCode: result.statusCode,
    ok: actualId === expectedId || (expectedId === null && result.statusCode === 501),
  };
}

async function main() {
  const routes = [
    {
      id: 'promote',
      path: '/users/{user-id}',
      action: 'POST',
      priority: 50,
      condition: (body) => !!(body && body.action === 'promote'),
      returns: true,
    },
    { id: 'update', path: '/users/{user-id}', action: 'POST', priority: 0, condition: undefined, returns: true },
    { id: 'fallthrough', path: '/users/{user-id}', action: 'PUT', priority: 100, condition: undefined, returns: false },
    { id: 'after', path: '/users/{user-id}', action: 'PUT', priority: 10, condition: undefined, returns: true },
  ];

  registerSuite(routes);

  const cases = [];
  cases.push(await runCase(routes, 'POST', { action: 'promote' }));
  cases.push(await runCase(routes, 'POST', { action: 'rename' }));
  cases.push(await runCase(routes, 'PUT', { name: 'x' }));
  cases.push(await runCase(routes, 'DELETE', null));

  // Extra: when fallthrough returns, it must win over after (priority).
  // Re-exec in child for alternate returns matrix.
  const report = {
    property:
      'Among resource+method matches with passing conditions, highest priority runs first; first truthy response wins; else 501.',
    coveredFiles: ['src/EndpointRouter.ts', 'src/EndpointRoutes.ts'],
    coveredFunctions: ['EndpointRouter.handle', 'EndpointRoutes.register', 'EndpointRoutes.init'],
    cases,
    ok: cases.every((c) => c.ok),
  };

  const out = path.join(proofDir, 'conformance-report.json');
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ok: report.ok, report: out, cases: cases.map((c) => ({ method: c.httpMethod, expectedId: c.expectedId, actualId: c.actualId, ok: c.ok })) }, null, 2));

  if (!report.ok) {
    process.exit(1);
  }

  // Alternate matrix in a child process: fallthrough returns true → must select fallthrough.
  const childScript = `
    require('reflect-metadata');
    const path = require('path');
    const root = ${JSON.stringify(root)};
    const { EndpointRouter } = require(path.join(root, 'lib/EndpointRouter'));
    const { EndpointRoutes } = require(path.join(root, 'lib/EndpointRoutes'));
    const { HTTPAPIGatewayProxyResult } = require(path.join(root, 'lib/HTTPAPIGatewayProxyResult'));
    class Suite {}
    Suite.prototype.fallthrough = () => Promise.resolve(HTTPAPIGatewayProxyResult.setBody({ handler: 'fallthrough' }).setStatusCode(200));
    Suite.prototype.after = () => Promise.resolve(HTTPAPIGatewayProxyResult.setBody({ handler: 'after' }).setStatusCode(200));
    for (const [name, action, pri] of [['fallthrough','PUT',100],['after','PUT',10]]) {
      const d = Object.getOwnPropertyDescriptor(Suite.prototype, name);
      EndpointRoutes.register(Suite.prototype, '/users/{user-id}', action, d.value, d, undefined, pri);
    }
    EndpointRoutes.init(Suite, '/v1');
    const event = {
      body: '{}', headers: { 'Content-Type': 'application/json' }, multiValueHeaders: {},
      httpMethod: 'PUT', isBase64Encoded: false, multiValueQueryStringParameters: null,
      path: '/v1/users/1', pathParameters: null, queryStringParameters: null,
      requestContext: { requestId: 'alt', authorizer: null, identity: { sourceIp: '127.0.0.1' }, protocol: 'HTTP/1.1', accountId: '1', apiId: 'a', path: '/v1/users/1', requestTimeEpoch: 1, resourceId: 'r', resourcePath: '/v1/users/{user-id}', stage: 't' },
      resource: '/v1/users/{user-id}', stageVariables: null
    };
    EndpointRouter.handle(event, { getRemainingTimeInMillis: () => 1, done(){}, fail(){}, succeed(){} }).then((res) => {
      const body = JSON.parse(res.body);
      if (res.statusCode !== 200 || body.handler !== 'fallthrough') {
        console.error('ALT_FAIL', res.statusCode, body);
        process.exit(1);
      }
      console.log('ALT_OK fallthrough wins when it returns');
    }).catch((e) => { console.error(e); process.exit(1); });
  `;

  const { spawnSync } = require('child_process');
  const alt = spawnSync(process.execPath, ['-e', childScript], { encoding: 'utf8' });
  fs.writeFileSync(path.join(proofDir, 'alt-fallthrough-returns.log'), alt.stdout + alt.stderr);
  if (alt.status !== 0) {
    console.error('alternate matrix failed', alt.stdout, alt.stderr);
    process.exit(alt.status || 1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
