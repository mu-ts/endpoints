import { expect } from 'chai';
import 'mocha';
import { HTTPAPIGatewayProxyResult } from '../src';

describe('HTTPAPIGatewayProxyResult', () => {
  afterEach(() => {
    HTTPAPIGatewayProxyResult.setDefaultHeaders({});
  });

  it('copies default headers so a later change to the input map does not leak', () => {
    const defaults: { [name: string]: string } = { Server: 'authvia' };
    HTTPAPIGatewayProxyResult.setDefaultHeaders(defaults);
    defaults['X-Token'] = 'caller-secret';

    const response: HTTPAPIGatewayProxyResult = HTTPAPIGatewayProxyResult.setStatusCode(204).addHeader('X-Request-Id', 'a');

    expect(response.headers).to.deep.equal({
      Server: 'authvia',
      'X-Request-Id': 'a',
    });
  });

  it('keeps headers added on one response off the next response', () => {
    HTTPAPIGatewayProxyResult.setDefaultHeaders({ Server: 'authvia' });

    const first: HTTPAPIGatewayProxyResult = HTTPAPIGatewayProxyResult.setStatusCode(200).addHeader('Authorization', 'Bearer secret');
    const second: HTTPAPIGatewayProxyResult = HTTPAPIGatewayProxyResult.setStatusCode(200).addHeader('X-Request-Id', 'b');

    expect(first.headers).to.deep.equal({
      Server: 'authvia',
      Authorization: 'Bearer secret',
    });
    expect(second.headers).to.deep.equal({
      Server: 'authvia',
      'X-Request-Id': 'b',
    });
  });

  it('copies headers passed to addHeaders so responses do not share the caller map', () => {
    const supplied: { [name: string]: string } = { 'Content-Type': 'application/json' };
    const first: HTTPAPIGatewayProxyResult = HTTPAPIGatewayProxyResult.setStatusCode(200).addHeaders(supplied);
    first.addHeader('Set-Cookie', 'sid=one');
    supplied['X-Token'] = 'caller-secret';

    const second: HTTPAPIGatewayProxyResult = HTTPAPIGatewayProxyResult.setStatusCode(200).addHeaders(supplied);

    expect(first.headers).to.deep.equal({
      'Content-Type': 'application/json',
      'Set-Cookie': 'sid=one',
    });
    expect(second.headers).to.deep.equal({
      'Content-Type': 'application/json',
      'X-Token': 'caller-secret',
    });
    expect(supplied).to.not.have.property('Set-Cookie');
  });
});
