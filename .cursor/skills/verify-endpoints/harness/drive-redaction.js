'use strict';

/**
 * User-facing feature: response redaction via @redacted / JSONRedactingSerializer.
 * Drives serializeResponse the way EndpointRouter.handle does after a handler returns.
 */
const fs = require('fs');
const path = require('path');

require('reflect-metadata');

const root = process.env.ENDPOINTS_VERIFY_ROOT || path.resolve(__dirname, '../../../..');
const { EndpointRouter } = require(path.join(root, 'lib/EndpointRouter'));
const { EndpointRoutes } = require(path.join(root, 'lib/EndpointRoutes'));
const { HTTPAPIGatewayProxyResult } = require(path.join(root, 'lib/HTTPAPIGatewayProxyResult'));
const { redacted } = require(path.join(root, 'lib/JSONRedactingSerializer'));
const { mockEvent, mockContext } = require('./helpers/mock-event');

const artifactsDir = process.env.ENDPOINTS_VERIFY_ARTIFACTS_DIR;
if (!artifactsDir) {
  console.error('ENDPOINTS_VERIFY_ARTIFACTS_DIR is required');
  process.exit(2);
}
fs.mkdirSync(artifactsDir, { recursive: true });

class User {
  constructor(id, name, role, secret) {
    this.id = id;
    this.name = name;
    this.role = role;
    this.secret = secret;
  }
}

// Apply redaction metadata the same way the @redacted decorator does.
redacted()(User.prototype, 'role');
redacted('admin:write', { admin: (v) => `visible:${v}` })(User.prototype, 'secret');

class RedactionDemo {
  getUser() {
    const user = new User('u1', 'Ada', 'owner', 'top-secret');
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody(user, User).setStatusCode(200));
  }
}

const proto = RedactionDemo.prototype;
const descriptor = Object.getOwnPropertyDescriptor(proto, 'getUser');
EndpointRoutes.register(proto, '/users/{user-id}', 'GET', descriptor.value, descriptor);
EndpointRoutes.init(RedactionDemo, '/v1');

const evidence = { steps: [] };

function record(step, result) {
  const body = typeof result.body === 'string' ? JSON.parse(result.body) : result.body;
  const entry = { step, statusCode: result.statusCode, body, headers: result.headers || {} };
  evidence.steps.push(entry);
  return entry;
}

async function main() {
  const context = mockContext();

  // No authorizer scopes/role → role and secret must be stripped.
  let result = await EndpointRouter.handle(
    mockEvent({
      httpMethod: 'GET',
      path: '/v1/users/u1',
      resource: '/v1/users/{user-id}',
      requestContext: { requestId: 'verify-redact-1', authorizer: null },
    }),
    context
  );
  let entry = record('redact-default', result);
  if (entry.statusCode !== 200 || entry.body.role !== undefined || entry.body.secret !== undefined || entry.body.name !== 'Ada') {
    throw new Error(`redact-default failed: ${JSON.stringify(entry)}`);
  }

  // Scope exception keeps secret, and role adjustment runs for role=admin.
  result = await EndpointRouter.handle(
    mockEvent({
      httpMethod: 'GET',
      path: '/v1/users/u1',
      resource: '/v1/users/{user-id}',
      requestContext: {
        requestId: 'verify-redact-2',
        authorizer: {
          scope: 'admin:write other',
          'https://authvia.com/role': 'admin',
        },
      },
    }),
    context
  );
  entry = record('redact-exception-and-adjust', result);
  if (entry.statusCode !== 200 || entry.body.secret !== 'visible:top-secret' || entry.body.role !== undefined) {
    throw new Error(`redact-exception-and-adjust failed: ${JSON.stringify(entry)}`);
  }

  evidence.ok = true;
  const outPath = path.join(artifactsDir, 'redaction.json');
  fs.writeFileSync(outPath, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({ ok: true, evidence: outPath, steps: evidence.steps.map((s) => s.step) }, null, 2));
}

main().catch((err) => {
  evidence.ok = false;
  evidence.error = String(err && err.stack ? err.stack : err);
  fs.writeFileSync(path.join(artifactsDir, 'redaction.json'), JSON.stringify(evidence, null, 2));
  console.error(err);
  process.exit(1);
});
