import 'mocha';
import { endpoint, HTTPAPIGatewayProxyResult } from '../src';
import { APIGatewayProxyEvent } from 'aws-lambda';
import { MockAPIGatewayEvent } from './mocks/MockAPIGatewayEvent';
import { MockContext } from './mocks/MockContext';
import { MockHTTPAPIGatewayProxyResult } from './mocks/MockHTTPAPIGatewayProxyResult';

import * as chai from 'chai';
import * as chaiAsPromised from 'chai-as-promised';
import { MockPropertyDescriptor } from './mocks/MockPropertyDescriptor';

chai.use(chaiAsPromised);
chai.should();

describe('EndpointDecorator', () => {
  it('should properly resolve with a body as defined in the mock', () => {
    class X {
      test() {}
    }
    const event: APIGatewayProxyEvent = new MockAPIGatewayEvent();
    const result: HTTPAPIGatewayProxyResult = new MockHTTPAPIGatewayProxyResult().setJSONBody({ hello: 'world' });

    const decorator: Function = endpoint('/list', 'get');
    const mockDescriptor: PropertyDescriptor = new MockPropertyDescriptor();
    const descriptor: PropertyDescriptor = decorator(X, 'test', mockDescriptor).setValue(result);

    const endpointPromise: Promise<MockHTTPAPIGatewayProxyResult> = descriptor.value(event, new MockContext(), []);

    return Promise.all([
      endpointPromise.should.eventually.have.property('body'),
      endpointPromise.should.eventually.have.property('body').that.equals('{"hello":"world"}'),
      endpointPromise.should.eventually.have.property('statusCode'),
      endpointPromise.should.eventually.have.property('statusCode').that.equals(200),
    ]);
  });

  it('should properly allow the status override on the result object to be reflected from decorator call', () => {
    const decorator = endpoint('/list', 'get');

    const event: APIGatewayProxyEvent = new MockAPIGatewayEvent();
    const result: HTTPAPIGatewayProxyResult = new MockHTTPAPIGatewayProxyResult().setJSONBody({ hello: 'world' }).setStatusCode(420);

    const descriptor: PropertyDescriptor = decorator(event, 'key', new MockPropertyDescriptor().setValue(result));

    const endpointPromise: Promise<HTTPAPIGatewayProxyResult> = descriptor.value(event, new MockContext(), []);

    return Promise.all([
      endpointPromise.should.eventually.have.property('statusCode'),
      endpointPromise.should.eventually.have.property('statusCode').that.equals(420),
    ]);
  });

  it('returns a fixed 501 body and hides exception text', () => {
    const internalDetail: string = 'db password super-secret-value';

    class X {
      test() {}
    }

    const event: APIGatewayProxyEvent = new MockAPIGatewayEvent();
    event.requestContext.requestId = 'req-501';

    const decorator: Function = endpoint('GET', '/list');
    const descriptor: PropertyDescriptor = new MockPropertyDescriptor();
    descriptor.value = () => Promise.reject(new Error(internalDetail));
    decorator(X, 'test', descriptor);

    const endpointPromise: Promise<HTTPAPIGatewayProxyResult> = descriptor.value(event, new MockContext());

    return endpointPromise.then((response: HTTPAPIGatewayProxyResult) => {
      response.should.have.property('statusCode').that.equals(501);
      response.should.have.property('body').that.deep.equals({ message: 'Unexpected failure.' });
      JSON.stringify(response.body).should.not.contain(internalDetail);
      response.should.have.property('headers').that.have.property('X-REQUEST-ID', 'req-501');
    });
  });
});
