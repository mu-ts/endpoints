import { APIGatewayProxyEvent, APIGatewayProxyResult, Context } from 'aws-lambda';
import { expect } from 'chai';
import 'mocha';
import 'reflect-metadata';

import {
  endpoint,
  EndpointRouter,
  endpoints,
  HTTPAPIGatewayProxyResult,
  redacted,
} from '../src';
import { MockContext } from './mocks/MockContext';

/**
 * Scope and role exceptions, and role adjustments, are stored by property name.
 * A caller whose token matches an exception registered on one model must not
 * receive that property from another model that redacts the same name.
 *
 * These tests fail while that global map is in place. They pass once each
 * entry is stored and read by model name plus property name.
 */

const CUSTOMER_EMAIL: string = 'customer@example.com';
const PAYMENT_EMAIL: string = 'payer@example.com';
const SECOND_PAYMENT_EMAIL: string = 'second-payer@example.com';
const CUSTOMER_PHONE: string = '555-0100';
const SHIPMENT_PHONE: string = '555-0199';
const CUSTOMER_ACCOUNT: string = 'customer-account';
const PAYMENT_ACCOUNT: string = 'payment-account';
const PROFILE_REFERENCE: string = 'profile-reference';
const LEGACY_REFERENCE: string = 'legacy-reference';
const DIRECTORY_TOKEN: string = 'directory-token';
const INVOICE_TOKEN: string = 'invoice-token';

class CustomerRecord {
  public id: string;
  public email: string;
  public phone: string;
  public account: string;
}

class PaymentRecord {
  public id: string;
  public email: string;
  public phone: string;
  public account: string;
}

class ProfileRecord {
  public id: string;
  public reference: string;
}

class LegacyRecord {
  public id: string;
  public reference: string;
}

class DirectoryRecord {
  public id: string;
  public token: string;
}

class InvoiceRecord {
  public id: string;
  public token: string;
}

// Customer email is readable with customers:read. Payment redacts email with no exception.
redacted('customers:read')(CustomerRecord.prototype, 'email');
redacted()(PaymentRecord.prototype, 'email');

// Customer phone is readable by the customer role. Shipment data reuses PaymentRecord.phone with no exception.
redacted('customer')(CustomerRecord.prototype, 'phone');
redacted()(PaymentRecord.prototype, 'phone');

// Different exceptions for the same name. Registration order must not matter.
redacted('payments:admin')(PaymentRecord.prototype, 'account');
redacted('customers:read')(CustomerRecord.prototype, 'account');

// Legacy registers a role adjustment. Profile registers a different exception and no adjustment.
redacted('legacy:read', {
  agent: (value: string) => `rewritten:${value}`,
})(LegacyRecord.prototype, 'reference');
redacted('profiles:read')(ProfileRecord.prototype, 'reference');

// Directory unlocks token for agents and rewrites it. Invoice redacts token with no exception and no adjustment.
redacted('agents:read', {
  agent: (value: string) => `rewritten:${value}`,
})(DirectoryRecord.prototype, 'token');
redacted()(InvoiceRecord.prototype, 'token');

class RedactionProbeEndpoints {
  public getCustomer(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody({
      id: 'customer-1',
      email: CUSTOMER_EMAIL,
      phone: CUSTOMER_PHONE,
      account: CUSTOMER_ACCOUNT,
    }, CustomerRecord));
  }

  public getPayment(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody({
      id: 'payment-1',
      email: PAYMENT_EMAIL,
      phone: SHIPMENT_PHONE,
      account: PAYMENT_ACCOUNT,
    }, PaymentRecord));
  }

  public listPayments(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody([
      { id: 'payment-1', email: PAYMENT_EMAIL, phone: SHIPMENT_PHONE, account: PAYMENT_ACCOUNT },
      { id: 'payment-2', email: SECOND_PAYMENT_EMAIL, phone: SHIPMENT_PHONE, account: PAYMENT_ACCOUNT },
    ], PaymentRecord));
  }

  public getPaymentByTypeName(): Promise<HTTPAPIGatewayProxyResult> {
    const response: HTTPAPIGatewayProxyResult = HTTPAPIGatewayProxyResult.setBody({
      id: 'payment-1',
      email: PAYMENT_EMAIL,
      phone: SHIPMENT_PHONE,
      account: PAYMENT_ACCOUNT,
    });
    response.type = 'PaymentRecord';
    return Promise.resolve(response);
  }

  public getProfile(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody({
      id: 'profile-1',
      reference: PROFILE_REFERENCE,
    }, ProfileRecord));
  }

  public getLegacy(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody({
      id: 'legacy-1',
      reference: LEGACY_REFERENCE,
    }, LegacyRecord));
  }

  public getInvoice(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody({
      id: 'invoice-1',
      token: INVOICE_TOKEN,
    }, InvoiceRecord));
  }

  public getDirectory(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody({
      id: 'directory-1',
      token: DIRECTORY_TOKEN,
    }, DirectoryRecord));
  }
}

function registerRoute(methodName: string, path: string): void {
  const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(RedactionProbeEndpoints.prototype, methodName);
  if (!descriptor) throw new Error(`Missing ${methodName}`);
  const wrapped: PropertyDescriptor = endpoint('GET', path)(RedactionProbeEndpoints.prototype, methodName, descriptor);
  Object.defineProperty(RedactionProbeEndpoints.prototype, methodName, wrapped);
}

registerRoute('getCustomer', '/customers/{customer-id}');
registerRoute('getPayment', '/payments/{payment-id}');
registerRoute('listPayments', '/payments');
registerRoute('getPaymentByTypeName', '/payments/{payment-id}/by-name');
registerRoute('getProfile', '/profiles/{profile-id}');
registerRoute('getLegacy', '/legacy/{legacy-id}');
registerRoute('getInvoice', '/invoices/{invoice-id}');
registerRoute('getDirectory', '/directories/{directory-id}');
endpoints('/v3')(RedactionProbeEndpoints);

function eventFor(resource: string, scope: string | undefined, role: string | undefined): APIGatewayProxyEvent {
  const authorizer: { [name: string]: string } = {};
  if (scope !== undefined) authorizer.scope = scope;
  if (role !== undefined) authorizer['https://authvia.com/role'] = role;

  return {
    body: null,
    headers: {},
    multiValueHeaders: {},
    httpMethod: 'GET',
    isBase64Encoded: false,
    path: resource,
    pathParameters: null,
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    stageVariables: null,
    requestContext: {
      accountId: '000000000000',
      apiId: 'api',
      authorizer,
      protocol: 'HTTP/1.1',
      httpMethod: 'GET',
      identity: {
        accessKey: null,
        accountId: null,
        apiKey: null,
        apiKeyId: null,
        caller: null,
        clientCert: null,
        cognitoAuthenticationProvider: null,
        cognitoAuthenticationType: null,
        cognitoIdentityId: null,
        cognitoIdentityPoolId: null,
        principalOrgId: null,
        sourceIp: '127.0.0.1',
        user: null,
        userAgent: null,
        userArn: null,
      },
      path: resource,
      stage: 'test',
      requestId: 'request-1',
      requestTimeEpoch: 0,
      resourceId: 'resource',
      resourcePath: resource,
    },
    resource,
  };
}

async function responseBody(resource: string, scope?: string, role?: string): Promise<any> {
  const context: Context = new MockContext();
  const result: APIGatewayProxyResult = await EndpointRouter.handle(eventFor(resource, scope, role), context);
  expect(result.statusCode).to.equal(200);
  return JSON.parse(result.body);
}

describe('redaction exceptions stay on the model that declared them', () => {
  before(() => {
    EndpointRouter.setLogLevel('fatal');
  });

  const customerResource: string = '/v3/customers/{customer-id}';
  const paymentResource: string = '/v3/payments/{payment-id}';
  const paymentListResource: string = '/v3/payments';
  const paymentByNameResource: string = '/v3/payments/{payment-id}/by-name';
  const profileResource: string = '/v3/profiles/{profile-id}';
  const legacyResource: string = '/v3/legacy/{legacy-id}';
  const invoiceResource: string = '/v3/invoices/{invoice-id}';
  const directoryResource: string = '/v3/directories/{directory-id}';

  it('still redacts a field when the caller has no matching scope or role', async () => {
    const customer = await responseBody(customerResource, 'messages:send', 'merchant');
    const payment = await responseBody(paymentResource, 'messages:send', 'merchant');

    expect(customer).to.not.have.property('email');
    expect(customer).to.not.have.property('phone');
    expect(customer).to.not.have.property('account');
    expect(payment).to.not.have.property('email');
    expect(payment).to.not.have.property('phone');
    expect(payment).to.not.have.property('account');
    expect(customer.id).to.equal('customer-1');
    expect(payment.id).to.equal('payment-1');
  });

  it('returns a customer email to a caller whose scope is the customer exception', async () => {
    const customer = await responseBody(customerResource, 'messages:send customers:read', 'merchant');

    expect(customer.email).to.equal(CUSTOMER_EMAIL);
    expect(customer).to.not.have.property('phone');
  });

  it('hides a payment email from a caller whose scope only unlocks the customer email', async () => {
    const payment = await responseBody(paymentResource, 'messages:send customers:read', 'merchant');

    expect(payment).to.not.have.property('email');
    expect(payment.id).to.equal('payment-1');
    expect(JSON.stringify(payment)).to.not.include(PAYMENT_EMAIL);
  });

  it('hides every payment email in a list from a caller whose scope only unlocks the customer email', async () => {
    const payments = await responseBody(paymentListResource, 'messages:send customers:read', 'merchant');

    expect(payments).to.have.length(2);
    payments.forEach((payment: { id: string; email?: string }) => {
      expect(payment).to.not.have.property('email');
    });
    expect(JSON.stringify(payments)).to.not.include(PAYMENT_EMAIL);
    expect(JSON.stringify(payments)).to.not.include(SECOND_PAYMENT_EMAIL);
  });

  it('hides a payment email when the response type is the model name and the caller scope unlocks a different model', async () => {
    const payment = await responseBody(paymentByNameResource, 'messages:send customers:read', 'merchant');

    expect(payment).to.not.have.property('email');
    expect(JSON.stringify(payment)).to.not.include(PAYMENT_EMAIL);
  });

  it('returns a customer phone to a caller with the customer role', async () => {
    const customer = await responseBody(customerResource, 'messages:send', 'customer');

    expect(customer.phone).to.equal(CUSTOMER_PHONE);
    expect(customer).to.not.have.property('email');
  });

  it('hides a payment phone from a caller whose role only unlocks the customer phone', async () => {
    const payment = await responseBody(paymentResource, 'messages:send', 'customer');

    expect(payment).to.not.have.property('phone');
    expect(JSON.stringify(payment)).to.not.include(SHIPMENT_PHONE);
  });

  it('hides a payment account from a caller whose scope only unlocks the customer account', async () => {
    const payment = await responseBody(paymentResource, 'customers:read', 'merchant');

    expect(payment).to.not.have.property('account');
    expect(JSON.stringify(payment)).to.not.include(PAYMENT_ACCOUNT);
  });

  it('still returns each account to the scope that model declared after both models redact account', async () => {
    const paymentForAdmin = await responseBody(paymentResource, 'payments:admin', 'merchant');
    const customerForReader = await responseBody(customerResource, 'customers:read', 'merchant');
    const customerForAdmin = await responseBody(customerResource, 'payments:admin', 'merchant');

    expect(paymentForAdmin.account).to.equal(PAYMENT_ACCOUNT);
    expect(customerForReader.account).to.equal(CUSTOMER_ACCOUNT);
    expect(customerForAdmin).to.not.have.property('account');
    expect(JSON.stringify(customerForAdmin)).to.not.include(CUSTOMER_ACCOUNT);
  });

  it('returns a profile reference unchanged for its own scope when another model registered a role adjustment', async () => {
    const profile = await responseBody(profileResource, 'profiles:read', 'agent');
    const legacy = await responseBody(legacyResource, 'legacy:read', 'agent');

    expect(profile.reference).to.equal(PROFILE_REFERENCE);
    expect(legacy.reference).to.equal(`rewritten:${LEGACY_REFERENCE}`);
  });

  it('hides an invoice token from a caller whose scope and role only unlock the directory token', async () => {
    const invoice = await responseBody(invoiceResource, 'agents:read', 'agent');
    const directory = await responseBody(directoryResource, 'agents:read', 'agent');

    expect(directory.token).to.equal(`rewritten:${DIRECTORY_TOKEN}`);
    expect(invoice).to.not.have.property('token');
    expect(JSON.stringify(invoice)).to.not.include(INVOICE_TOKEN);
    expect(JSON.stringify(invoice)).to.not.include('rewritten:');
  });
});
