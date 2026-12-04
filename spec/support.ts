import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CORS } from '../src/cors/service/CORS';
import { Headers } from '../src/endpoints/services/Headers';
import { Router } from '../src/endpoints/services/Router';
import { HttpHandler } from '../src/HttpHandler';

export type Fixture = Record<string, unknown> & {
  headers?: Record<string, string>;
  body?: string | null;
  isBase64Encoded?: boolean;
};

export function fixture(name: 'v1.post' | 'v2.post'): Fixture {
  return JSON.parse(readFileSync(join(__dirname, 'events', `${name}.json`), 'utf-8')) as Fixture;
}

/**
 * The v1 fixture is a GET whose plain-text body would fail JSON deserialization.
 */
export function v1Get(): Fixture {
  return { ...fixture('v1.post'), body: null };
}

export const context = {
  functionName: 'endpoints-spec',
  functionVersion: '$LATEST',
  invokedFunctionArn: 'arn:aws:lambda:us-east-1:123456789012:function:endpoints-spec',
  memoryLimitInMB: '128',
  awsRequestId: 'request-1',
  logGroupName: '/aws/lambda/endpoints-spec',
  logStreamName: 'stream',
};

export function resetAll(): void {
  Router.resetForTests();
  HttpHandler.resetForTests();
  Headers.resetForTests();
  CORS.resetForTests();
}

export function parseBody(body: unknown): Record<string, unknown> {
  return JSON.parse(body as string) as Record<string, unknown>;
}
