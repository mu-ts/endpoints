import { expect } from 'chai';
import 'mocha';
import { APIGatewayProxyEvent } from 'aws-lambda';

import { endpoint, endpoints, EndpointRouter, HTTPAPIGatewayProxyResult, JSONRedactingSerializer, redacted } from '../src';
import { MockAPIGatewayEvent } from './mocks/MockAPIGatewayEvent';
import { MockContext } from './mocks/MockContext';

/**
 * Placeholder values only. These stand in for fields a model marks @redacted
 * (payment or credential data on a base class). They are not real secrets.
 */
const INHERITED_FIELD = 'inherited-field-placeholder';
const MID_LEVEL_FIELD = 'mid-level-field-placeholder';
const OWN_REDACTED_FIELD = 'own-redacted-field-placeholder';
const SCOPED_FIELD = 'scoped-field-placeholder';
const PUBLIC_ACCOUNT_ID = 'acct-1';
const PUBLIC_LABEL = 'Ada';
const EXCEPTION_SCOPE = 'account:internal';

class AccountRecord {
  @redacted()
  public inheritedSecret!: string;

  public accountId!: string;
}

class CustomerAccount extends AccountRecord {
  public displayName!: string;
}

class CustomerAccountWithOwn extends AccountRecord {
  @redacted()
  public ownSecret!: string;

  public displayName!: string;
}

class RegionalAccount extends AccountRecord {
  @redacted()
  public midSecret!: string;
}

class OutletAccount extends RegionalAccount {
  public outletName!: string;
}

class ScopedAccount {
  @redacted(EXCEPTION_SCOPE)
  public scopedSecret!: string;

  public accountId!: string;
}

class ScopedCustomer extends ScopedAccount {
  public displayName!: string;
}

function customerAccount(): CustomerAccount {
  const account: CustomerAccount = new CustomerAccount();
  account.accountId = PUBLIC_ACCOUNT_ID;
  account.inheritedSecret = INHERITED_FIELD;
  account.displayName = PUBLIC_LABEL;
  return account;
}

function customerAccountWithOwn(): CustomerAccountWithOwn {
  const account: CustomerAccountWithOwn = new CustomerAccountWithOwn();
  account.accountId = PUBLIC_ACCOUNT_ID;
  account.inheritedSecret = INHERITED_FIELD;
  account.ownSecret = OWN_REDACTED_FIELD;
  account.displayName = PUBLIC_LABEL;
  return account;
}

function outletAccount(): OutletAccount {
  const account: OutletAccount = new OutletAccount();
  account.accountId = PUBLIC_ACCOUNT_ID;
  account.inheritedSecret = INHERITED_FIELD;
  account.midSecret = MID_LEVEL_FIELD;
  account.outletName = 'Harbor';
  return account;
}

function scopedCustomer(): ScopedCustomer {
  const account: ScopedCustomer = new ScopedCustomer();
  account.accountId = PUBLIC_ACCOUNT_ID;
  account.scopedSecret = SCOPED_FIELD;
  account.displayName = PUBLIC_LABEL;
  return account;
}

function accountRecord(): AccountRecord {
  const account: AccountRecord = new AccountRecord();
  account.accountId = PUBLIC_ACCOUNT_ID;
  account.inheritedSecret = INHERITED_FIELD;
  return account;
}

@endpoints('/redaction-probe')
class RedactionProbeEndpoints {
  @endpoint('GET', '/subclass')
  public subclass(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody(customerAccount(), CustomerAccount));
  }

  @endpoint('GET', '/subclass-list')
  public subclassList(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody([customerAccount(), customerAccount()], CustomerAccount));
  }

  @endpoint('GET', '/grandchild')
  public grandchild(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody(outletAccount(), OutletAccount));
  }

  @endpoint('GET', '/scoped')
  public scoped(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody(scopedCustomer(), ScopedCustomer));
  }

  @endpoint('GET', '/declaring-class')
  public declaringClass(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(HTTPAPIGatewayProxyResult.setBody(accountRecord(), AccountRecord));
  }
}

function gatewayEvent(resource: string, authorizer?: { [name: string]: string }): APIGatewayProxyEvent {
  const event: MockAPIGatewayEvent = new MockAPIGatewayEvent();
  event.httpMethod = 'GET';
  event.resource = resource;
  event.path = resource;
  event.headers = {};
  event.isBase64Encoded = false;
  event.body = null;
  event.requestContext.requestId = 'request-1';
  if (authorizer) {
    event.requestContext.authorizer = authorizer;
  }
  return event as unknown as APIGatewayProxyEvent;
}

async function responseBody(resource: string, authorizer?: { [name: string]: string }): Promise<Record<string, unknown>> {
  const result: HTTPAPIGatewayProxyResult = await EndpointRouter.handle(gatewayEvent(resource, authorizer), new MockContext());
  expect(result.statusCode).to.equal(200);
  return JSON.parse(result.body) as Record<string, unknown>;
}

describe('inherited @redacted fields', () => {
  const serializer: JSONRedactingSerializer = new JSONRedactingSerializer();

  before(() => {
    expect(RedactionProbeEndpoints).to.be.a('function');
  });

  it('strips a field redacted on the class passed as the response type', async () => {
    const direct: Record<string, unknown> = JSON.parse(serializer.serializeResponse(accountRecord(), AccountRecord)) as Record<string, unknown>;
    expect(direct).to.not.have.property('inheritedSecret');
    expect(direct.accountId).to.equal(PUBLIC_ACCOUNT_ID);

    const throughRouter: Record<string, unknown> = await responseBody('/redaction-probe/declaring-class');
    expect(throughRouter).to.not.have.property('inheritedSecret');
    expect(throughRouter.accountId).to.equal(PUBLIC_ACCOUNT_ID);
  });

  it('strips base-class redacted fields when the router serializes a subclass response', async () => {
    const account: CustomerAccount = customerAccount();
    expect(Object.prototype.hasOwnProperty.call(account, 'inheritedSecret')).to.equal(true);

    const body: Record<string, unknown> = await responseBody('/redaction-probe/subclass');
    expect(body).to.not.have.property('inheritedSecret');
    expect(body.accountId).to.equal(PUBLIC_ACCOUNT_ID);
    expect(body.displayName).to.equal(PUBLIC_LABEL);
  });

  it('strips base-class redacted fields from every element of a subclass array response', async () => {
    const body: unknown = await responseBody('/redaction-probe/subclass-list');
    expect(body).to.be.an('array').with.lengthOf(2);
    (body as Array<Record<string, unknown>>).forEach((account: Record<string, unknown>) => {
      expect(account).to.not.have.property('inheritedSecret');
      expect(account.accountId).to.equal(PUBLIC_ACCOUNT_ID);
      expect(account.displayName).to.equal(PUBLIC_LABEL);
    });
  });

  it('strips redacted fields declared on every ancestor when the response type is a grandchild', async () => {
    const body: Record<string, unknown> = await responseBody('/redaction-probe/grandchild');
    expect(body).to.not.have.property('inheritedSecret');
    expect(body).to.not.have.property('midSecret');
    expect(body.accountId).to.equal(PUBLIC_ACCOUNT_ID);
    expect(body.outletName).to.equal('Harbor');
  });

  it('strips inherited redacted fields when serializeResponse is given the subclass constructor', () => {
    const body: Record<string, unknown> = JSON.parse(
      serializer.serializeResponse(customerAccountWithOwn(), CustomerAccountWithOwn),
    ) as Record<string, unknown>;
    expect(body).to.not.have.property('inheritedSecret');
    expect(body).to.not.have.property('ownSecret');
    expect(body.accountId).to.equal(PUBLIC_ACCOUNT_ID);
    expect(body.displayName).to.equal(PUBLIC_LABEL);
  });

  it('strips inherited redacted fields when serializeResponse is given the subclass name', () => {
    const body: Record<string, unknown> = JSON.parse(
      serializer.serializeResponse(customerAccountWithOwn(), CustomerAccountWithOwn.name),
    ) as Record<string, unknown>;
    expect(body).to.not.have.property('inheritedSecret');
    expect(body).to.not.have.property('ownSecret');
    expect(body.accountId).to.equal(PUBLIC_ACCOUNT_ID);
  });

  it('strips inherited redacted fields when the response type is an array of the subclass constructor', () => {
    const body: Record<string, unknown> = JSON.parse(
      serializer.serializeResponse(customerAccount(), [CustomerAccount]),
    ) as Record<string, unknown>;
    expect(body).to.not.have.property('inheritedSecret');
    expect(body.accountId).to.equal(PUBLIC_ACCOUNT_ID);
    expect(body.displayName).to.equal(PUBLIC_LABEL);
  });

  it('strips inherited redacted fields when serializeResponse is given the subclass instance as the type', () => {
    const account: CustomerAccountWithOwn = customerAccountWithOwn();
    const body: Record<string, unknown> = JSON.parse(serializer.serializeResponse(account, account)) as Record<string, unknown>;
    expect(body).to.not.have.property('inheritedSecret');
    expect(body).to.not.have.property('ownSecret');
    expect(body.accountId).to.equal(PUBLIC_ACCOUNT_ID);
  });

  it('strips inherited redacted fields on each element when the body is an array and the type is the subclass constructor', () => {
    const body: Array<Record<string, unknown>> = JSON.parse(
      serializer.serializeResponse([customerAccountWithOwn(), customerAccountWithOwn()], CustomerAccountWithOwn),
    ) as Array<Record<string, unknown>>;
    expect(body).to.have.lengthOf(2);
    body.forEach((account: Record<string, unknown>) => {
      expect(account).to.not.have.property('inheritedSecret');
      expect(account).to.not.have.property('ownSecret');
      expect(account.displayName).to.equal(PUBLIC_LABEL);
    });
  });

  it('omits an inherited redacted field when the caller scope is not an exception', async () => {
    const body: Record<string, unknown> = await responseBody('/redaction-probe/scoped', { scope: 'account:read' });
    expect(body).to.not.have.property('scopedSecret');
    expect(body.accountId).to.equal(PUBLIC_ACCOUNT_ID);
    expect(body.displayName).to.equal(PUBLIC_LABEL);
  });

  it('includes an inherited redacted field when the caller scope is the declared exception', async () => {
    const body: Record<string, unknown> = await responseBody('/redaction-probe/scoped', { scope: EXCEPTION_SCOPE });
    expect(body.scopedSecret).to.equal(SCOPED_FIELD);
    expect(body.accountId).to.equal(PUBLIC_ACCOUNT_ID);
  });

  it('includes an inherited redacted field when the caller role is the declared exception', async () => {
    const body: Record<string, unknown> = await responseBody('/redaction-probe/scoped', {
      'https://authvia.com/role': EXCEPTION_SCOPE,
    });
    expect(body.scopedSecret).to.equal(SCOPED_FIELD);
    expect(body.displayName).to.equal(PUBLIC_LABEL);
  });
});
