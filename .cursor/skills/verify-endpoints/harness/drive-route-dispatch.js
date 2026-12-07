'use strict';

/**
 * User-facing feature: route dispatch with priority, conditions, and 501 fallback.
 * Registers handlers the same way @endpoint/@endpoints do (EndpointRoutes.register + init),
 * then drives EndpointRouter.handle with API Gateway-shaped events.
 */
const fs = require('fs');
const path = require('path');

require('reflect-metadata');

const root = process.env.ENDPOINTS_VERIFY_ROOT || path.resolve(__dirname, '../../../..');
const { EndpointRouter } = require(path.join(root, 'lib/EndpointRouter'));
const { EndpointRoutes } = require(path.join(root, 'lib/EndpointRoutes'));
const { HTTPAPIGatewayProxyResult } = require(path.join(root, 'lib/HTTPAPIGatewayProxyResult'));
const { mockEvent, mockContext } = require('./helpers/mock-event');

const artifactsDir = process.env.ENDPOINTS_VERIFY_ARTIFACTS_DIR;
if (!artifactsDir) {
  console.error('ENDPOINTS_VERIFY_ARTIFACTS_DIR is required');
  process.exit(2);
}
fs.mkdirSync(artifactsDir, { recursive: true });

const calls = [];

class RouteDemo {
  promote(event) {
    calls.push('promote');
    return Promise.resolve(
      HTTPAPIGatewayProxyResult.setBody({ handler: 'promote', action: event.body && event.body.action }).setStatusCode(200)
    );
  }

  update(event) {
    calls.push('update');
    return Promise.resolve(
      HTTPAPIGatewayProxyResult.setBody({ handler: 'update', action: event.body && event.body.action }).setStatusCode(200)
    );
  }

  /** Higher priority but returns undefined so the next eligible handler must run. */
  fallthrough() {
    calls.push('fallthrough');
    return Promise.resolve(undefined);
  }

  afterFallthrough() {
    calls.push('afterFallthrough');
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody({ handler: 'afterFallthrough' }).setStatusCode(200));
  }
}

const proto = RouteDemo.prototype;

function register(methodName, resourcePath, action, condition, priority) {
  const descriptor = Object.getOwnPropertyDescriptor(proto, methodName);
  EndpointRoutes.register(proto, resourcePath, action, descriptor.value, descriptor, condition, priority);
}

register('promote', '/users/{user-id}', 'POST', (body) => !!(body && body.action === 'promote'), 50);
register('update', '/users/{user-id}', 'POST', undefined, 0);
register('fallthrough', '/users/{user-id}', 'PUT', undefined, 100);
register('afterFallthrough', '/users/{user-id}', 'PUT', undefined, 10);

EndpointRoutes.init(RouteDemo, '/v1');

const context = mockContext();
const evidence = { steps: [], routes: EndpointRoutes.getRoutes().map((r) => ({ resource: r.resource, action: r.action, priority: r.priority, hasCondition: !!r.condition })) };

function record(step, result) {
  const entry = {
    step,
    statusCode: result.statusCode,
    body: typeof result.body === 'string' ? JSON.parse(result.body) : result.body,
    headers: result.headers || {},
  };
  evidence.steps.push(entry);
  return entry;
}

async function main() {
  // Promote condition wins over default POST at higher priority.
  calls.length = 0;
  let result = await EndpointRouter.handle(
    mockEvent({
      httpMethod: 'POST',
      path: '/v1/users/42',
      resource: '/v1/users/{user-id}',
      body: JSON.stringify({ action: 'promote', name: 'Ada' }),
      headers: { 'Content-Type': 'application/json' },
      requestContext: { requestId: 'verify-promote-1', authorizer: null },
    }),
    context
  );
  let entry = record('promote-condition', result);
  if (entry.statusCode !== 200 || entry.body.handler !== 'promote' || calls[0] !== 'promote') {
    throw new Error(`promote-condition failed: ${JSON.stringify({ entry, calls })}`);
  }

  // Without promote action, default POST handler runs.
  calls.length = 0;
  result = await EndpointRouter.handle(
    mockEvent({
      httpMethod: 'POST',
      path: '/v1/users/42',
      resource: '/v1/users/{user-id}',
      body: JSON.stringify({ action: 'rename', name: 'Ada' }),
      headers: { 'Content-Type': 'application/json' },
      requestContext: { requestId: 'verify-update-1', authorizer: null },
    }),
    context
  );
  entry = record('default-post', result);
  if (entry.statusCode !== 200 || entry.body.handler !== 'update' || calls[0] !== 'update') {
    throw new Error(`default-post failed: ${JSON.stringify({ entry, calls })}`);
  }

  // Higher-priority handler returns undefined; next priority must supply the response.
  calls.length = 0;
  result = await EndpointRouter.handle(
    mockEvent({
      httpMethod: 'PUT',
      path: '/v1/users/42',
      resource: '/v1/users/{user-id}',
      body: JSON.stringify({ name: 'Ada' }),
      headers: { 'Content-Type': 'application/json' },
      requestContext: { requestId: 'verify-fallthrough-1', authorizer: null },
    }),
    context
  );
  entry = record('priority-fallthrough', result);
  if (
    entry.statusCode !== 200 ||
    entry.body.handler !== 'afterFallthrough' ||
    calls.join(',') !== 'fallthrough,afterFallthrough'
  ) {
    throw new Error(`priority-fallthrough failed: ${JSON.stringify({ entry, calls })}`);
  }

  // Unimplemented resource/action → 501.
  result = await EndpointRouter.handle(
    mockEvent({
      httpMethod: 'DELETE',
      path: '/v1/users/42',
      resource: '/v1/users/{user-id}',
      body: null,
      requestContext: { requestId: 'verify-501-1', authorizer: null },
    }),
    context
  );
  entry = record('unimplemented-501', result);
  if (entry.statusCode !== 501 || !String(entry.body.message || '').includes('not implemented')) {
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
