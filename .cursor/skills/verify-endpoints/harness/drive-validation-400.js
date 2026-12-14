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

const schema = {
  type: 'object',
  required: ['name'],
  properties: {
    name: { type: 'string' },
    card: {
      type: 'object',
      properties: {
        billing: {
          type: 'object',
          properties: { zip: { type: 'string', pattern: '^[0-9]{5}$' } },
        },
      },
    },
  },
};

class Validated {
  create(request) {
    return Promise.resolve({ statusCode: 201, body: { received: request.body } });
  }
}

const descriptor = Object.getOwnPropertyDescriptor(Validated.prototype, 'create');
Object.defineProperty(Validated.prototype, 'create', post('/things', schema)(Validated.prototype, 'create', descriptor));

const evidence = { steps: [] };

async function main() {
  const result = await HttpHandler.instance().router().handle(
    mockEvent({
      httpMethod: 'POST',
      resource: '/things',
      path: '/things',
      body: JSON.stringify({ card: { billing: { zip: 'SECRET-ZIP' } } }),
      headers: { 'content-type': 'application/json' },
    }),
    mockContext()
  );

  const raw = typeof result.body === 'string' ? result.body : JSON.stringify(result.body);
  const body = parseBody(result.body);
  const entry = { step: 'validation-400', statusCode: result.statusCode, body, headers: result.headers || {} };
  evidence.steps.push(entry);

  if (entry.statusCode !== 400) throw new Error(`expected 400: ${JSON.stringify(entry)}`);
  if (raw.includes('SECRET-ZIP')) throw new Error(`secret echoed: ${raw}`);
  const errors = body.errors || [];
  const hasRequired = errors.some((e) => e.attribute === 'name' && e.keyword === 'required');
  if (!hasRequired) throw new Error(`missing required error: ${JSON.stringify(errors)}`);

  evidence.ok = true;
  const outPath = path.join(artifactsDir, 'validation-400.json');
  fs.writeFileSync(outPath, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({ ok: true, evidence: outPath }, null, 2));
}

main().catch((err) => {
  evidence.ok = false;
  evidence.error = String(err && err.stack ? err.stack : err);
  fs.writeFileSync(path.join(artifactsDir, 'validation-400.json'), JSON.stringify(evidence, null, 2));
  console.error(err);
  process.exit(1);
});
