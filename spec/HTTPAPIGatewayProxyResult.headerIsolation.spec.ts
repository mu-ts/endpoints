import { expect } from 'chai';
import 'mocha';
import { APIGatewayProxyEvent, APIGatewayProxyResult, Context } from 'aws-lambda';
import {
  cors,
  endpoint,
  EndpointRouter,
  endpoints,
  HTTPAction,
  HTTPAPIGatewayProxyResult,
  validate,
} from '../src/';
import { EndpointRoutes } from '../src/EndpointRoutes';
import { MockContext } from './mocks/MockContext';

/**
 * Per-response header isolation.
 *
 * These tests fail while response headers are stored on one shared map.
 * They pass once each response gets its own copy and per-request writes
 * stay off the static defaults and off objects the caller passed in.
 *
 * Decorators are applied by calling the same functions the annotations call,
 * and the descriptor object is threaded through so registration sees one
 * descriptor. cors is applied before endpoint, which is the order TypeScript
 * uses when @endpoint is written above @cors: cors runs, then the endpoint
 * wrapper adds the request id.
 */
const SESSION_HEADER = 'X-Session-Token';
const SESSION_PLACEHOLDER = 'placeholder-session';

class HeaderLeakEndpoints {
  public issue(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(
      HTTPAPIGatewayProxyResult.setStatusCode(201)
        .setBody('issued')
        .addHeader(SESSION_HEADER, SESSION_PLACEHOLDER),
    );
  }

  public current(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(
      HTTPAPIGatewayProxyResult.setStatusCode(200).setBody('current'),
    );
  }

  public fail(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.reject(new Error('session store unavailable'));
  }

  public update(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(
      HTTPAPIGatewayProxyResult.setStatusCode(200).setBody('updated'),
    );
  }

  public receipt(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(
      HTTPAPIGatewayProxyResult.setStatusCode(200)
        .setBody('receipt')
        .addHeader(SESSION_HEADER, SESSION_PLACEHOLDER),
    );
  }

  public issueViaAddHeaders(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(
      HTTPAPIGatewayProxyResult.setStatusCode(201)
        .setBody('issued')
        .addHeader('Content-Type', 'application/json')
        .addHeaders({ [SESSION_HEADER]: SESSION_PLACEHOLDER }),
    );
  }
}

function decorate(name: string, ...applies: Function[]): void {
  let descriptor: PropertyDescriptor = Object.getOwnPropertyDescriptor(HeaderLeakEndpoints.prototype, name);
  applies.forEach((apply: Function) => {
    descriptor = apply(HeaderLeakEndpoints.prototype, name, descriptor) || descriptor;
  });
  Object.defineProperty(HeaderLeakEndpoints.prototype, name, descriptor);
}

decorate('issue', endpoint(HTTPAction.POST, '/sessions'));
decorate('current', endpoint(HTTPAction.GET, '/sessions'));
decorate('fail', endpoint(HTTPAction.DELETE, '/sessions'));
decorate('update', validate({ name: { presence: true } }), endpoint(HTTPAction.PUT, '/sessions'));
decorate(
  'receipt',
  cors('https://merchant.example', [HTTPAction.GET], ['Content-Type']),
  endpoint(HTTPAction.GET, '/receipts'),
);
decorate('issueViaAddHeaders', endpoint(HTTPAction.POST, '/tokens'));
endpoints('/payments')(HeaderLeakEndpoints);

class EmptyResponseEndpoint {
  public run(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(undefined);
  }
}

const emptyDescriptor: PropertyDescriptor = Object.getOwnPropertyDescriptor(EmptyResponseEndpoint.prototype, 'run');
EndpointRoutes.register(
  EmptyResponseEndpoint.prototype,
  '/empty',
  'GET',
  EmptyResponseEndpoint.prototype.run,
  emptyDescriptor,
);
endpoints('/payments')(EmptyResponseEndpoint);

function gatewayEvent(
  resource: string,
  httpMethod: string,
  requestId: string,
  body: string | null = null,
  headers: { [name: string]: string } = {},
): APIGatewayProxyEvent {
  return {
    resource,
    path: resource,
    httpMethod,
    headers,
    multiValueHeaders: {},
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    pathParameters: null,
    stageVariables: null,
    requestContext: { requestId } as APIGatewayProxyEvent['requestContext'],
    body,
    isBase64Encoded: false,
  };
}

function invoke(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  const context: Context = new MockContext();
  return EndpointRouter.handle(event, context);
}

describe('response header isolation', () => {
  beforeEach(() => {
    HTTPAPIGatewayProxyResult.setDefaultHeaders({});
  });

  before(() => {
    EndpointRouter.setLogLevel('fatal');
    EndpointRouter.attachValidationHandler({
      validate(): string[] {
        return ['name is required'];
      },
    });
  });

  it('keeps a per-user header off the next routed response', async () => {
    const victim: APIGatewayProxyResult = await invoke(
      gatewayEvent('/payments/sessions', 'POST', 'request-victim'),
    );
    const attacker: APIGatewayProxyResult = await invoke(
      gatewayEvent('/payments/sessions', 'GET', 'request-attacker'),
    );

    expect(victim.statusCode).to.equal(201);
    expect(victim.body).to.equal('issued');
    expect(victim.headers).to.include({
      [SESSION_HEADER]: SESSION_PLACEHOLDER,
      'X-REQUEST-ID': 'request-victim',
    });

    expect(attacker.statusCode).to.equal(200);
    expect(attacker.body).to.equal('current');
    expect(attacker.headers).to.include({ 'X-REQUEST-ID': 'request-attacker' });
    expect(attacker.headers[SESSION_HEADER]).to.equal(undefined);
    expect(attacker.headers).to.not.equal(victim.headers);
    expect(victim.headers['X-REQUEST-ID']).to.equal('request-victim');
  });

  it('keeps headers written by a cors endpoint off the next routed response', async () => {
    const victim: APIGatewayProxyResult = await invoke(
      gatewayEvent('/payments/receipts', 'GET', 'request-victim'),
    );
    const attacker: APIGatewayProxyResult = await invoke(
      gatewayEvent('/payments/sessions', 'GET', 'request-attacker'),
    );

    expect(victim.statusCode).to.equal(200);
    expect(victim.body).to.equal('receipt');
    expect(victim.headers).to.include({
      [SESSION_HEADER]: SESSION_PLACEHOLDER,
      'Access-Control-Allow-Origin': 'https://merchant.example',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'GET',
      'Access-Control-Allow-Headers': 'Content-Type',
      'X-REQUEST-ID': 'request-victim',
    });
    expect(attacker.statusCode).to.equal(200);
    expect(attacker.body).to.equal('current');
    expect(attacker.headers['X-REQUEST-ID']).to.equal('request-attacker');
    expect(attacker.headers[SESSION_HEADER]).to.equal(undefined);
    expect(attacker.headers['Access-Control-Allow-Origin']).to.equal(undefined);
    expect(victim.headers['X-REQUEST-ID']).to.equal('request-victim');
  });

  it('keeps a per-user header written with addHeaders off the next routed response', async () => {
    const victim: APIGatewayProxyResult = await invoke(
      gatewayEvent('/payments/tokens', 'POST', 'request-victim'),
    );
    const attacker: APIGatewayProxyResult = await invoke(
      gatewayEvent('/payments/sessions', 'GET', 'request-attacker'),
    );

    expect(victim.statusCode).to.equal(201);
    expect(victim.headers).to.include({
      [SESSION_HEADER]: SESSION_PLACEHOLDER,
      'Content-Type': 'application/json',
      'X-REQUEST-ID': 'request-victim',
    });
    expect(attacker.headers[SESSION_HEADER]).to.equal(undefined);
    expect(attacker.headers['Content-Type']).to.equal(undefined);
    expect(attacker.headers['X-REQUEST-ID']).to.equal('request-attacker');
    expect(victim.headers['X-REQUEST-ID']).to.equal('request-victim');
  });

  it('keeps a per-user header off the empty-handler response', async () => {
    await invoke(gatewayEvent('/payments/sessions', 'POST', 'request-victim'));
    const attacker: APIGatewayProxyResult = await invoke(
      gatewayEvent('/payments/empty', 'GET', 'request-attacker'),
    );

    expect(attacker.statusCode).to.equal(501);
    expect(attacker.headers['X-REQUEST-ID']).to.equal('request-attacker');
    expect(attacker.headers[SESSION_HEADER]).to.equal(undefined);
  });

  it('keeps a per-user header off the unmatched-route response', async () => {
    await invoke(gatewayEvent('/payments/sessions', 'POST', 'request-victim'));
    const attacker: APIGatewayProxyResult = await invoke(
      gatewayEvent('/payments/does-not-exist', 'GET', 'request-attacker'),
    );

    expect(attacker.statusCode).to.equal(501);
    expect(attacker.headers['X-REQUEST-ID']).to.equal('request-attacker');
    expect(attacker.headers[SESSION_HEADER]).to.equal(undefined);
  });

  it('keeps a per-user header off the handler error response', async () => {
    await invoke(gatewayEvent('/payments/sessions', 'POST', 'request-victim'));
    const attacker: APIGatewayProxyResult = await invoke(
      gatewayEvent('/payments/sessions', 'DELETE', 'request-attacker'),
    );

    expect(attacker.statusCode).to.equal(501);
    expect(attacker.headers['X-REQUEST-ID']).to.equal('request-attacker');
    expect(attacker.headers[SESSION_HEADER]).to.equal(undefined);
  });

  it('keeps a per-user header off the validation error response', async () => {
    await invoke(gatewayEvent('/payments/sessions', 'POST', 'request-victim'));
    const attacker: APIGatewayProxyResult = await invoke(
      gatewayEvent('/payments/sessions', 'PUT', 'request-attacker', '{}', {
        'Content-Type': 'application/json',
      }),
    );

    expect(attacker.statusCode).to.equal(400);
    expect(attacker.headers).to.include({
      'X-REQUEST-ID': 'request-attacker',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
    });
    expect(attacker.headers[SESSION_HEADER]).to.equal(undefined);
  });

  it('keeps a per-user header off the request-parse failure response', async () => {
    await invoke(gatewayEvent('/payments/sessions', 'POST', 'request-victim'));
    const attacker: APIGatewayProxyResult = await invoke(
      gatewayEvent('/payments/sessions', 'POST', 'request-attacker', '{', {
        'Content-Type': 'application/json',
      }),
    );

    expect(attacker.statusCode).to.equal(500);
    expect(attacker.headers['X-REQUEST-ID']).to.equal('request-attacker');
    expect(attacker.headers[SESSION_HEADER]).to.equal(undefined);
  });

  it('applies configured default headers without keeping per-request headers', async () => {
    const defaults: { [name: string]: string } = {
      Server: 'endpoints',
      'Cache-Control': 'no-store',
    };
    EndpointRouter.setDefaultHeaders(defaults);

    const victim: APIGatewayProxyResult = await invoke(
      gatewayEvent('/payments/sessions', 'POST', 'request-victim'),
    );
    defaults['Server'] = 'mutated-after-set';
    defaults['X-Injected'] = 'should-not-appear';

    const attacker: APIGatewayProxyResult = await invoke(
      gatewayEvent('/payments/sessions', 'GET', 'request-attacker'),
    );

    expect(victim.headers).to.include({
      Server: 'endpoints',
      'Cache-Control': 'no-store',
      [SESSION_HEADER]: SESSION_PLACEHOLDER,
      'X-REQUEST-ID': 'request-victim',
    });
    expect(victim.headers['X-Injected']).to.equal(undefined);
    expect(attacker.headers).to.include({
      Server: 'endpoints',
      'Cache-Control': 'no-store',
      'X-REQUEST-ID': 'request-attacker',
    });
    expect(attacker.headers[SESSION_HEADER]).to.equal(undefined);
    expect(attacker.headers['X-Injected']).to.equal(undefined);
    expect(defaults[SESSION_HEADER]).to.equal(undefined);
    expect(defaults['X-REQUEST-ID']).to.equal(undefined);
    expect(victim.headers).to.not.equal(attacker.headers);
  });

  it('does not store the object passed to setDefaultHeaders', () => {
    const defaults: { [name: string]: string } = {
      Server: 'endpoints',
      'Cache-Control': 'no-store',
    };
    HTTPAPIGatewayProxyResult.setDefaultHeaders(defaults);

    const first: HTTPAPIGatewayProxyResult = HTTPAPIGatewayProxyResult
      .setStatusCode(200)
      .addHeader(SESSION_HEADER, SESSION_PLACEHOLDER);

    defaults['Server'] = 'mutated-after-set';
    defaults['X-Injected'] = 'should-not-appear';

    const second: HTTPAPIGatewayProxyResult = HTTPAPIGatewayProxyResult
      .setStatusCode(200)
      .addHeader('X-REQUEST-ID', 'request-next');

    expect(first.headers).to.include({
      Server: 'endpoints',
      'Cache-Control': 'no-store',
      [SESSION_HEADER]: SESSION_PLACEHOLDER,
    });
    expect(first.headers['X-REQUEST-ID']).to.equal(undefined);
    expect(first.headers['X-Injected']).to.equal(undefined);
    expect(second.headers).to.include({
      Server: 'endpoints',
      'Cache-Control': 'no-store',
      'X-REQUEST-ID': 'request-next',
    });
    expect(second.headers[SESSION_HEADER]).to.equal(undefined);
    expect(second.headers['X-Injected']).to.equal(undefined);
    expect(defaults[SESSION_HEADER]).to.equal(undefined);
    expect(first.headers).to.not.equal(second.headers);
    expect(first.headers).to.not.equal(defaults);
  });

  it('does not store the object passed to addHeaders', () => {
    const supplied: { [name: string]: string } = {
      'X-Per-User': 'placeholder-user',
    };
    const response: HTTPAPIGatewayProxyResult = HTTPAPIGatewayProxyResult
      .setStatusCode(204)
      .addHeaders(supplied);

    supplied['X-Per-User'] = 'replaced-after-call';
    supplied['X-Extra'] = 'should-not-appear';

    expect(response.headers).to.include({ 'X-Per-User': 'placeholder-user' });
    expect(response.headers['X-Extra']).to.equal(undefined);
    expect(response.headers).to.not.equal(supplied);

    const followUp: HTTPAPIGatewayProxyResult = HTTPAPIGatewayProxyResult
      .setStatusCode(204)
      .addHeader('X-REQUEST-ID', 'request-next');

    expect(followUp.headers['X-Per-User']).to.equal(undefined);
    expect(followUp.headers['X-REQUEST-ID']).to.equal('request-next');
  });

  it('does not write addHeaders values onto the shared default map', () => {
    const first: HTTPAPIGatewayProxyResult = HTTPAPIGatewayProxyResult
      .setStatusCode(200)
      .addHeader('Content-Type', 'application/json')
      .addHeaders({ [SESSION_HEADER]: SESSION_PLACEHOLDER });

    const second: HTTPAPIGatewayProxyResult = HTTPAPIGatewayProxyResult
      .setStatusCode(200)
      .addHeader('X-REQUEST-ID', 'request-next');

    expect(first.headers).to.include({
      'Content-Type': 'application/json',
      [SESSION_HEADER]: SESSION_PLACEHOLDER,
    });
    expect(first.headers['X-REQUEST-ID']).to.equal(undefined);
    expect(second.headers[SESSION_HEADER]).to.equal(undefined);
    expect(second.headers['Content-Type']).to.equal(undefined);
    expect(second.headers['X-REQUEST-ID']).to.equal('request-next');
    expect(first.headers).to.not.equal(second.headers);
  });
});
