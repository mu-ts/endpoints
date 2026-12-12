import 'reflect-metadata';
import { APIGatewayProxyEvent, Context } from 'aws-lambda';
import { expect } from 'chai';
import 'mocha';
import { EndpointRouter, endpoint, endpoints, HTTPAPIGatewayProxyResult, validate } from '../src';
import type { EventCondition } from '../src/interfaces/EventCondition';
import { MockContext } from './mocks/MockContext';

/**
 * Client-facing text for unexpected failures from the router catch and the
 * endpoint wrapper catch. Exception text must not be copied into the response.
 */
const FIXED_CLIENT_MESSAGE = 'Unexpected failure.';

const ASYNC_HANDLER_DETAIL = 'connect ECONNREFUSED payments-db.internal:5432 table payments_prod query select secret_column from payments_prod';
const OTHER_ASYNC_HANDLER_DETAIL = 'getaddrinfo ENOTFOUND replica.payments.internal table payment_events';
const SYNC_HANDLER_DETAIL = 'sync failure on table sync_ledger host sync-db.internal';
const CONDITION_DETAIL = 'condition lookup failed for host config-db.internal table route_rules';
const VALIDATION_DETAIL = 'validator queried schema_store.internal table validation_rules';

class DisclosureAsyncEndpoint {
  public async record(): Promise<HTTPAPIGatewayProxyResult> {
    throw new Error(ASYNC_HANDLER_DETAIL);
  }
}

class DisclosureAsyncOtherEndpoint {
  public async record(): Promise<HTTPAPIGatewayProxyResult> {
    throw new Error(OTHER_ASYNC_HANDLER_DETAIL);
  }
}

class DisclosureSyncEndpoint {
  public record(): HTTPAPIGatewayProxyResult {
    throw new Error(SYNC_HANDLER_DETAIL);
  }
}

class DisclosureConditionEndpoint {
  public record(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody({ ok: true }));
  }
}

class DisclosureCircularEndpoint {
  public record(): Promise<HTTPAPIGatewayProxyResult> {
    const payload: { owner: string; self?: unknown } = { owner: 'customer-ledger' };
    payload.self = payload;
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody(payload));
  }
}

class DisclosureRedactEndpoint {
  public record(): Promise<HTTPAPIGatewayProxyResult> {
    const response: HTTPAPIGatewayProxyResult = HTTPAPIGatewayProxyResult.setBody({ account: 'hidden-ledger' });
    response.type = 'UnregisteredLedgerType';
    return Promise.resolve(response);
  }
}

class DisclosureValidateEndpoint {
  public record(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody({ ok: true }));
  }
}

function wire(ctor: new () => unknown, action: string, path: string, prefix: string, condition?: EventCondition): void {
  const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(ctor.prototype, 'record');
  if (!descriptor) {
    throw new Error(`missing record on ${ctor.name}`);
  }
  endpoint(action, path, condition)(ctor.prototype, 'record', descriptor);
  endpoints(prefix)(ctor);
}

wire(DisclosureAsyncEndpoint, 'POST', '/records', '/disclosure-async');
wire(DisclosureAsyncOtherEndpoint, 'POST', '/records', '/disclosure-async-other');
wire(DisclosureSyncEndpoint, 'POST', '/records', '/disclosure-sync');
wire(DisclosureConditionEndpoint, 'GET', '/records', '/disclosure-condition', () => {
  throw new Error(CONDITION_DETAIL);
});
wire(DisclosureCircularEndpoint, 'POST', '/records', '/disclosure-circular');
wire(DisclosureRedactEndpoint, 'POST', '/records', '/disclosure-redact');

const validateDescriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(DisclosureValidateEndpoint.prototype, 'record');
if (!validateDescriptor) {
  throw new Error('missing record on DisclosureValidateEndpoint');
}
endpoint('POST', '/records')(DisclosureValidateEndpoint.prototype, 'record', validateDescriptor);
validate({ amount: { presence: true } })(DisclosureValidateEndpoint.prototype, 'record', validateDescriptor);
endpoints('/disclosure-validate')(DisclosureValidateEndpoint);

function gatewayEvent(partial: Partial<APIGatewayProxyEvent>): APIGatewayProxyEvent {
  return {
    body: null,
    headers: {},
    multiValueHeaders: {},
    httpMethod: 'POST',
    isBase64Encoded: false,
    path: '/unused',
    pathParameters: null,
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    stageVariables: null,
    requestContext: { requestId: 'req-disclosure-test' } as APIGatewayProxyEvent['requestContext'],
    resource: '/unused',
    ...partial,
  };
}

function clientMessage(result: HTTPAPIGatewayProxyResult): string {
  const body: unknown = result.body;
  if (typeof body === 'string') {
    try {
      const parsed: unknown = JSON.parse(body);
      if (parsed && typeof parsed === 'object' && 'message' in parsed) {
        return String((parsed as { message: unknown }).message);
      }
    } catch {
      return body;
    }
    return body;
  }
  if (body && typeof body === 'object' && 'message' in body) {
    return String((body as { message: unknown }).message);
  }
  return JSON.stringify(body);
}

function assertFixedFailure(result: HTTPAPIGatewayProxyResult, statusCode: number, leakedText: string): void {
  expect(result.statusCode).to.equal(statusCode);
  expect(clientMessage(result)).to.equal(FIXED_CLIENT_MESSAGE);
  expect(JSON.stringify(result)).to.not.include(leakedText);
}

describe('unexpected failure responses', () => {
  const context: Context = new MockContext() as Context;

  it('returns a fixed message when a form value is a single percent sign', async () => {
    const result: HTTPAPIGatewayProxyResult = await EndpointRouter.handle(gatewayEvent({
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'name=%',
    }), context);

    assertFixedFailure(result, 500, 'URI malformed');
  });

  it('returns a fixed message when the form content type includes a charset', async () => {
    const result: HTTPAPIGatewayProxyResult = await EndpointRouter.handle(gatewayEvent({
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: 'name=%',
    }), context);

    assertFixedFailure(result, 500, 'URI malformed');
  });

  it('returns a fixed message when the JSON body cannot be parsed', async () => {
    const result: HTTPAPIGatewayProxyResult = await EndpointRouter.handle(gatewayEvent({
      headers: { 'Content-Type': 'application/json' },
      body: '{',
    }), context);

    assertFixedFailure(result, 500, 'JSON at position');
  });

  it('returns a fixed message when the handler rejects', async () => {
    const result: HTTPAPIGatewayProxyResult = await EndpointRouter.handle(gatewayEvent({
      httpMethod: 'POST',
      resource: '/disclosure-async/records',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }), context);

    assertFixedFailure(result, 501, 'payments-db.internal');
    expect(JSON.stringify(result)).to.not.include('payments_prod');
    expect(JSON.stringify(result)).to.not.include('secret_column');
  });

  it('uses the same fixed message for a different handler rejection', async () => {
    const result: HTTPAPIGatewayProxyResult = await EndpointRouter.handle(gatewayEvent({
      httpMethod: 'POST',
      resource: '/disclosure-async-other/records',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }), context);

    assertFixedFailure(result, 501, 'replica.payments.internal');
    expect(JSON.stringify(result)).to.not.include('payment_events');
  });

  it('returns a fixed message when the handler throws before returning a promise', async () => {
    const result: HTTPAPIGatewayProxyResult = await EndpointRouter.handle(gatewayEvent({
      httpMethod: 'POST',
      resource: '/disclosure-sync/records',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }), context);

    assertFixedFailure(result, 500, 'sync-db.internal');
    expect(JSON.stringify(result)).to.not.include('sync_ledger');
  });

  it('returns a fixed message when a route condition throws', async () => {
    const result: HTTPAPIGatewayProxyResult = await EndpointRouter.handle(gatewayEvent({
      httpMethod: 'GET',
      resource: '/disclosure-condition/records',
      headers: {},
    }), context);

    assertFixedFailure(result, 500, 'config-db.internal');
    expect(JSON.stringify(result)).to.not.include('route_rules');
  });

  it('returns a fixed message when response serialization throws', async () => {
    const result: HTTPAPIGatewayProxyResult = await EndpointRouter.handle(gatewayEvent({
      httpMethod: 'POST',
      resource: '/disclosure-circular/records',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }), context);

    assertFixedFailure(result, 500, 'circular structure');
  });

  it('returns a fixed message when redaction throws during serialization', async () => {
    const result: HTTPAPIGatewayProxyResult = await EndpointRouter.handle(gatewayEvent({
      httpMethod: 'POST',
      resource: '/disclosure-redact/records',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }), context);

    assertFixedFailure(result, 500, "reading 'flat'");
    expect(JSON.stringify(result)).to.not.include('hidden-ledger');
  });

  it('returns a fixed message when the validation handler throws', async () => {
    const previous: typeof EndpointRouter.validationHandler = EndpointRouter.validationHandler;
    EndpointRouter.attachValidationHandler({
      validate(): string[] {
        throw new Error(VALIDATION_DETAIL);
      },
    });

    try {
      const result: HTTPAPIGatewayProxyResult = await EndpointRouter.handle(gatewayEvent({
        httpMethod: 'POST',
        resource: '/disclosure-validate/records',
        headers: { 'Content-Type': 'application/json' },
        body: '{"amount":1}',
      }), context);

      assertFixedFailure(result, 500, 'schema_store.internal');
      expect(JSON.stringify(result)).to.not.include('validation_rules');
    } finally {
      EndpointRouter.validationHandler = previous;
    }
  });
});
