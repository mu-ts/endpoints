import { expect } from 'chai';
import 'mocha';
import { APIGatewayProxyEvent, Context } from 'aws-lambda';
import {
  endpoint,
  endpoints,
  EndpointRouter,
  HTTPAction,
  HTTPAPIGatewayProxyResult,
} from '../src';
import { MockAPIGatewayEvent } from './mocks/MockAPIGatewayEvent';
import { MockAPIGatewayEventRequestContext } from './mocks/MockAPIGatewayEventRequestContext';
import { MockContext } from './mocks/MockContext';

/**
 * Obvious stand-ins. These are not live credentials.
 * The assertions require them to stay out of info logs while the
 * HTTP response returned to the caller still carries them.
 */
const RESPONSE_COOKIE = 'placeholder-session-cookie';
const RESPONSE_TOKEN = 'placeholder-access-token';
const RESPONSE_EMAIL = 'ada@example.com';
const PLAIN_NOTE = 'placeholder-profile-note';
const REQUEST_COOKIE = 'placeholder-request-cookie';
const REQUEST_AUTHORIZATION = 'placeholder-authorization';
const REQUEST_EMAIL = 'bea@example.com';
const QUERY_TOKEN = 'placeholder-query-token';
const AUTHORIZER_SESSION = 'placeholder-authorizer-session';

class ProfileEndpoint {
  public createSession(): Promise<HTTPAPIGatewayProxyResult> {
    const result: HTTPAPIGatewayProxyResult = HTTPAPIGatewayProxyResult.setBody({
      email: RESPONSE_EMAIL,
      token: RESPONSE_TOKEN,
    })
      .setStatusCode(200)
      .addHeader('Set-Cookie', RESPONSE_COOKIE);
    result.multiValueHeaders = { 'Set-Cookie': [RESPONSE_COOKIE] };
    return Promise.resolve(result);
  }

  public createNote(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(
      HTTPAPIGatewayProxyResult.setBody(PLAIN_NOTE)
        .setStatusCode(200)
        .addHeader('Set-Cookie', RESPONSE_COOKIE),
    );
  }
}

function registerRoute(methodName: 'createSession' | 'createNote', action: HTTPAction, path: string): void {
  const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(ProfileEndpoint.prototype, methodName);
  if (!descriptor) {
    throw new Error(`Missing ${methodName} on ProfileEndpoint`);
  }
  endpoint(action, path)(ProfileEndpoint.prototype, methodName, descriptor);
}

registerRoute('createSession', HTTPAction.POST, '/session');
registerRoute('createNote', HTTPAction.POST, '/note');
endpoints('/v3')(ProfileEndpoint);

function buildEvent(overrides: Partial<APIGatewayProxyEvent>): APIGatewayProxyEvent {
  const event: MockAPIGatewayEvent = new MockAPIGatewayEvent();
  const requestContext: MockAPIGatewayEventRequestContext = new MockAPIGatewayEventRequestContext();
  requestContext.requestId = 'request-id-1';
  requestContext.authorizer = null;
  event.httpMethod = overrides.httpMethod || 'POST';
  event.resource = overrides.resource || '';
  event.path = overrides.path || event.resource;
  event.headers = overrides.headers || {};
  event.multiValueHeaders = overrides.multiValueHeaders || {};
  event.body = overrides.body === undefined ? null : overrides.body;
  event.queryStringParameters = overrides.queryStringParameters || null;
  event.multiValueQueryStringParameters = overrides.multiValueQueryStringParameters || null;
  event.pathParameters = overrides.pathParameters || null;
  event.stageVariables = overrides.stageVariables || null;
  event.isBase64Encoded = false;
  event.requestContext = requestContext;
  return event;
}

async function infoTextDuring(action: () => Promise<unknown>): Promise<string> {
  const lines: string[] = [];
  const write = (...args: unknown[]) => {
    lines.push(args.map((arg: unknown) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
  };
  const originalLog: typeof console.log = console.log;
  const originalWarn: typeof console.warn = console.warn;
  const originalError: typeof console.error = console.error;
  console.log = write;
  console.warn = write;
  console.error = write;
  try {
    await action();
  } finally {
    console.log = originalLog;
    console.warn = originalWarn;
    console.error = originalError;
  }
  return lines.join('\n');
}

describe('EndpointRouter info logs', () => {
  const context: Context = new MockContext();

  before(() => {
    EndpointRouter.setLogLevel('info');
  });

  it('keeps session cookies, tokens, and profile fields out of the info log when a route returns JSON', async () => {
    const event: APIGatewayProxyEvent = buildEvent({
      httpMethod: 'POST',
      resource: '/v3/session',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });

    let result: HTTPAPIGatewayProxyResult | undefined;
    const logged: string = await infoTextDuring(async () => {
      result = await EndpointRouter.handle(event, context);
    });

    expect(result).to.not.equal(undefined);
    expect(result!.statusCode).to.equal(200);
    expect(result!.headers!['Set-Cookie']).to.equal(RESPONSE_COOKIE);
    expect(result!.body).to.contain(RESPONSE_EMAIL);
    expect(result!.body).to.contain(RESPONSE_TOKEN);

    expect(logged).to.not.contain(RESPONSE_COOKIE);
    expect(logged).to.not.contain(RESPONSE_TOKEN);
    expect(logged).to.not.contain(RESPONSE_EMAIL);
  });

  it('keeps a non-JSON response body and its session cookie out of the info log', async () => {
    const event: APIGatewayProxyEvent = buildEvent({
      httpMethod: 'POST',
      resource: '/v3/note',
      headers: { 'Content-Type': 'text/plain' },
    });

    let result: HTTPAPIGatewayProxyResult | undefined;
    const logged: string = await infoTextDuring(async () => {
      result = await EndpointRouter.handle(event, context);
    });

    expect(result).to.not.equal(undefined);
    expect(result!.statusCode).to.equal(200);
    expect(result!.body).to.equal(PLAIN_NOTE);
    expect(result!.headers!['Set-Cookie']).to.equal(RESPONSE_COOKIE);

    expect(logged).to.not.contain(PLAIN_NOTE);
    expect(logged).to.not.contain(RESPONSE_COOKIE);
  });

  it('keeps request cookies, authorization, query tokens, and profile fields out of the info log', async () => {
    const event: APIGatewayProxyEvent = buildEvent({
      httpMethod: 'POST',
      resource: '/v3/not-a-route',
      headers: {
        'Content-Type': 'application/json',
        Cookie: REQUEST_COOKIE,
        Authorization: REQUEST_AUTHORIZATION,
      },
      queryStringParameters: { access: QUERY_TOKEN },
      body: JSON.stringify({ email: REQUEST_EMAIL }),
    });
    event.requestContext.authorizer = { session: AUTHORIZER_SESSION };

    let result: HTTPAPIGatewayProxyResult | undefined;
    const logged: string = await infoTextDuring(async () => {
      result = await EndpointRouter.handle(event, context);
    });

    expect(result).to.not.equal(undefined);
    expect(result!.statusCode).to.equal(501);
    expect(logged).to.not.contain(REQUEST_COOKIE);
    expect(logged).to.not.contain(REQUEST_AUTHORIZATION);
    expect(logged).to.not.contain(QUERY_TOKEN);
    expect(logged).to.not.contain(REQUEST_EMAIL);
    expect(logged).to.not.contain(AUTHORIZER_SESSION);
  });
});
