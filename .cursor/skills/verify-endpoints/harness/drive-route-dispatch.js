'use strict';

/**
 * User-facing feature: route dispatch with priority, conditions, and 501 fallback.
 *
 * Handlers are wrapped the same way @endpoint wraps them (then addHeader / catch → 501)
 * before EndpointRoutes.register + init, then driven through EndpointRouter.handle.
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

/**
 * Mirrors src/decorators/endpoint.ts: after the handler promise settles, call
 * addHeader on the response; on throw/reject return 501.
 */
function wrapLikeEndpoint(targetMethod) {
  return function () {
    const event = arguments[0];
    return targetMethod
      .apply(this, arguments)
      .then((response) => {
        response.addHeader('X-REQUEST-ID', event.requestContext.requestId);
        return response;
      })
      .catch((error) => {
        return HTTPAPIGatewayProxyResult.setBody({ message: error.message })
          .setStatusCode(501)
          .addHeader('X-REQUEST-ID', event.requestContext.requestId);
      });
  };
}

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

  /**
   * Returns undefined. Under @endpoint this throws inside .then (addHeader on
   * undefined) and becomes 501 — handle() does not try the next route.
   */
  fallthroughUndef() {
    calls.push('fallthroughUndef');
    return Promise.resolve(undefined);
  }

  afterFallthrough() {
    calls.push('afterFallthrough');
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody({ handler: 'afterFallthrough' }).setStatusCode(200));
  }
}

const proto = RouteDemo.prototype;

function registerWrapped(methodName, resourcePath, action, condition, priority) {
  const original = Object.getOwnPropertyDescriptor(proto, methodName);
  const wrapped = {
    value: wrapLikeEndpoint(original.value),
    writable: true,
    enumerable: false,
    configurable: true,
  };
  EndpointRoutes.register(proto, resourcePath, action, wrapped.value, wrapped, condition, priority);
}

registerWrapped('promote', '/users/{user-id}', 'POST', (body) => !!(body && body.action === 'promote'), 50);
registerWrapped('update', '/users/{user-id}', 'POST', undefined, 0);
registerWrapped('fallthroughUndef', '/users/{user-id}', 'PUT', undefined, 100);
registerWrapped('afterFallthrough', '/users/{user-id}', 'PUT', undefined, 10);

EndpointRoutes.init(RouteDemo, '/v1');

const context = mockContext();
const evidence = {
  steps: [],
  routes: EndpointRoutes.getRoutes().map((r) => ({
    resource: r.resource,
    action: r.action,
    priority: r.priority,
    hasCondition: !!r.condition,
  })),
};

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
  if (entry.headers['X-REQUEST-ID'] !== 'verify-promote-1') {
    throw new Error(`promote-condition missing X-REQUEST-ID: ${JSON.stringify(entry.headers)}`);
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

  // @endpoint path: undefined response → wrapper 501; lower-priority handler is NOT tried.
  calls.length = 0;
  result = await EndpointRouter.handle(
    mockEvent({
      httpMethod: 'PUT',
      path: '/v1/users/42',
      resource: '/v1/users/{user-id}',
      body: JSON.stringify({ name: 'Ada' }),
      headers: { 'Content-Type': 'application/json' },
      requestContext: { requestId: 'verify-undef-501-1', authorizer: null },
    }),
    context
  );
  entry = record('endpoint-undefined-501', result);
  if (entry.statusCode !== 501 || calls.join(',') !== 'fallthroughUndef') {
    throw new Error(`endpoint-undefined-501 failed: ${JSON.stringify({ entry, calls })}`);
  }
  if (calls.includes('afterFallthrough')) {
    throw new Error(`endpoint-undefined-501 must not invoke afterFallthrough: ${calls}`);
  }

  // Unimplemented resource/action → 501 from handle() itself.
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
