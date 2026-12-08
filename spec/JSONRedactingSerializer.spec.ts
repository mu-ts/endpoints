import { expect } from 'chai';
import 'mocha';
import { APIGatewayProxyEvent } from 'aws-lambda';
import {
  endpoint,
  EndpointRouter,
  endpoints,
  HTTPAPIGatewayProxyResult,
  JSONRedactingSerializer,
  redacted,
} from '../src';
import { MockAPIGatewayEvent } from './mocks/MockAPIGatewayEvent';
import { MockContext } from './mocks/MockContext';

/**
 * Nested @redacted names must be removed from every object and array value
 * that response serialization includes. Key selection at each value is the
 * redacted names of that value's constructor plus the redacted names of every
 * type passed to the serializer. Scope and role exceptions still apply at
 * each level. Role adjustments run before that nested redaction, and the
 * value written to the response is the adjusted value with its redacted
 * names removed.
 *
 * These tests fail while nested models are copied through unchanged.
 */

const PAN_PLACEHOLDER: string = 'PAN_PLACEHOLDER';
const TOKEN_PLACEHOLDER: string = 'TOKEN_PLACEHOLDER';
const ROLE_GATED_PLACEHOLDER: string = 'ROLE_GATED_PLACEHOLDER';
const PARENT_SECRET_PLACEHOLDER: string = 'PARENT_SECRET_PLACEHOLDER';
const PREFIX: string = '/redaction-spec';

class CardSecret {
  public panPlaceholder: string;

  public tokenPlaceholder: string;

  public roleGatedPlaceholder: string;

  public brand: string;

  constructor(brand: string) {
    this.panPlaceholder = PAN_PLACEHOLDER;
    this.tokenPlaceholder = TOKEN_PLACEHOLDER;
    this.roleGatedPlaceholder = ROLE_GATED_PLACEHOLDER;
    this.brand = brand;
  }
}

class OrderRecord {
  public id: string;

  public parentSecret: string;

  public card: CardSecret;

  public backup: CardSecret;

  public count: number;

  public active: boolean;

  public tags: string[];

  public note: string;

  constructor(id: string, card: CardSecret, backup: CardSecret) {
    this.id = id;
    this.parentSecret = PARENT_SECRET_PLACEHOLDER;
    this.card = card;
    this.backup = backup;
    this.count = 0;
    this.active = false;
    this.tags = ['alpha', 'beta'];
    this.note = 'visible-note';
  }
}

class PurseRecord {
  public card: CardSecret;

  constructor(card: CardSecret) {
    this.card = card;
  }
}

class GrandOrder {
  public id: string;

  public parentSecret: string;

  public purse: PurseRecord;

  constructor(id: string, purse: PurseRecord) {
    this.id = id;
    this.parentSecret = PARENT_SECRET_PLACEHOLDER;
    this.purse = purse;
  }
}

class PagesRecord {
  public id: string;

  public pages: CardSecret[][];

  constructor(id: string, pages: CardSecret[][]) {
    this.id = id;
    this.pages = pages;
  }
}

class BundleRecord {
  public id: string;

  public cards: CardSecret[];

  constructor(id: string, cards: CardSecret[]) {
    this.id = id;
    this.cards = cards;
  }
}

class KeptInstrumentPolicy {
  public keptInstrument: CardSecret;
}

class KeptInstrumentOrder {
  public id: string;

  public keptInstrument: CardSecret;

  constructor(id: string, keptInstrument: CardSecret) {
    this.id = id;
    this.keptInstrument = keptInstrument;
  }
}

class PlainInstrumentPolicy {
  public plainInstrument: CardSecret;
}

class PlainInstrumentOrder {
  public id: string;

  public plainInstrument: CardSecret;

  constructor(id: string, plainInstrument: CardSecret) {
    this.id = id;
    this.plainInstrument = plainInstrument;
  }
}

interface ParsedCard {
  panPlaceholder?: string;
  tokenPlaceholder?: string;
  roleGatedPlaceholder?: string;
  brand?: string;
}

function respond(body: any, ...types: any[]): HTTPAPIGatewayProxyResult {
  return HTTPAPIGatewayProxyResult.setBody(body, ...types);
}

function buildEvent(resource: string, scope: string, role: string): APIGatewayProxyEvent {
  const event: MockAPIGatewayEvent = new MockAPIGatewayEvent();
  event.httpMethod = 'GET';
  event.resource = resource;
  event.path = resource;
  event.headers = {};
  event.isBase64Encoded = false;
  event.body = undefined;
  event.requestContext.requestId = 'req-nested-redaction';
  event.requestContext.authorizer = {
    scope,
    'https://authvia.com/role': role,
  };
  return event;
}

async function readBody(resource: string, scope: string, role: string): Promise<any> {
  const result: HTTPAPIGatewayProxyResult = await EndpointRouter.handle(buildEvent(resource, scope, role), new MockContext());
  expect(result.statusCode, JSON.stringify(result.body)).to.equal(200);
  return JSON.parse(result.body);
}

function expectSecretsAbsent(body: unknown, secrets: string[]): void {
  const serialized: string = JSON.stringify(body);
  secrets.forEach((secret: string) => {
    expect(serialized).to.not.include(secret);
  });
}

function expectCardHidden(card: ParsedCard, brand: string): void {
  expect(card.brand).to.equal(brand);
  expect(card).to.not.have.property('panPlaceholder');
  expect(card).to.not.have.property('tokenPlaceholder');
  expect(card).to.not.have.property('roleGatedPlaceholder');
}

class NestedRedactionRoutes {
  public classInstance(): Promise<HTTPAPIGatewayProxyResult> {
    const order: OrderRecord = new OrderRecord('ord_class', new CardSecret('visa'), new CardSecret('mastercard'));
    return Promise.resolve(respond(order, OrderRecord));
  }

  public plainTypes(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(respond({
      id: 'ord_plain',
      parentSecret: PARENT_SECRET_PLACEHOLDER,
      instrument: {
        panPlaceholder: PAN_PLACEHOLDER,
        tokenPlaceholder: TOKEN_PLACEHOLDER,
        roleGatedPlaceholder: ROLE_GATED_PLACEHOLDER,
        brand: 'visa',
      },
    }, OrderRecord, CardSecret));
  }

  public plainStringTypes(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(respond({
      id: 'ord_strings',
      parentSecret: PARENT_SECRET_PLACEHOLDER,
      instrument: {
        panPlaceholder: PAN_PLACEHOLDER,
        tokenPlaceholder: TOKEN_PLACEHOLDER,
        roleGatedPlaceholder: ROLE_GATED_PLACEHOLDER,
        brand: 'visa',
      },
    }, 'OrderRecord', 'CardSecret'));
  }

  public plainScope(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(respond({
      id: 'ord_plain_scope',
      primary: {
        panPlaceholder: PAN_PLACEHOLDER,
        tokenPlaceholder: TOKEN_PLACEHOLDER,
        roleGatedPlaceholder: ROLE_GATED_PLACEHOLDER,
        brand: 'visa',
      },
      backup: {
        panPlaceholder: PAN_PLACEHOLDER,
        tokenPlaceholder: TOKEN_PLACEHOLDER,
        roleGatedPlaceholder: ROLE_GATED_PLACEHOLDER,
        brand: 'mastercard',
      },
    }, CardSecret));
  }

  public nestedArray(): Promise<HTTPAPIGatewayProxyResult> {
    const bundle: BundleRecord = new BundleRecord('bnd_1', [new CardSecret('visa'), new CardSecret('mastercard')]);
    return Promise.resolve(respond(bundle, BundleRecord));
  }

  public plainArray(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(respond({
      id: 'bnd_plain',
      instruments: [
        {
          panPlaceholder: PAN_PLACEHOLDER,
          tokenPlaceholder: TOKEN_PLACEHOLDER,
          roleGatedPlaceholder: ROLE_GATED_PLACEHOLDER,
          brand: 'visa',
        },
        {
          panPlaceholder: PAN_PLACEHOLDER,
          tokenPlaceholder: TOKEN_PLACEHOLDER,
          roleGatedPlaceholder: ROLE_GATED_PLACEHOLDER,
          brand: 'mastercard',
        },
      ],
    }, CardSecret));
  }

  public pages(): Promise<HTTPAPIGatewayProxyResult> {
    const record: PagesRecord = new PagesRecord('pages_1', [[new CardSecret('visa')], [new CardSecret('mastercard')]]);
    return Promise.resolve(respond(record, PagesRecord));
  }

  public grandchild(): Promise<HTTPAPIGatewayProxyResult> {
    const order: GrandOrder = new GrandOrder('ord_grand', new PurseRecord(new CardSecret('visa')));
    return Promise.resolve(respond(order, GrandOrder));
  }

  public topLevelArray(): Promise<HTTPAPIGatewayProxyResult> {
    const orders: OrderRecord[] = [
      new OrderRecord('ord_a', new CardSecret('visa'), new CardSecret('mastercard')),
      new OrderRecord('ord_b', new CardSecret('amex'), new CardSecret('discover')),
    ];
    return Promise.resolve(respond(orders, OrderRecord));
  }

  public scope(): Promise<HTTPAPIGatewayProxyResult> {
    const order: OrderRecord = new OrderRecord('ord_scope', new CardSecret('visa'), new CardSecret('mastercard'));
    return Promise.resolve(respond(order, OrderRecord));
  }

  public keptInstrument(): Promise<HTTPAPIGatewayProxyResult> {
    const order: KeptInstrumentOrder = new KeptInstrumentOrder('ord_kept', new CardSecret('visa'));
    return Promise.resolve(respond(order, KeptInstrumentOrder));
  }

  public plainInstrument(): Promise<HTTPAPIGatewayProxyResult> {
    const order: PlainInstrumentOrder = new PlainInstrumentOrder('ord_adjusted', new CardSecret('visa'));
    return Promise.resolve(respond(order, PlainInstrumentOrder, CardSecret));
  }

  public nullSibling(): Promise<HTTPAPIGatewayProxyResult> {
    return Promise.resolve(respond({
      id: 'ord_null',
      emptyCard: null,
      card: new CardSecret('visa'),
    }, CardSecret));
  }
}

function markRedacted(type: Function, property: string, exceptions?: string, adjustments?: { [role: string]: (target: any) => any }): void {
  redacted(exceptions, adjustments)(type.prototype, property);
}

function route(type: Function, name: string, action: string, path: string): void {
  const descriptor: PropertyDescriptor = Object.getOwnPropertyDescriptor(type.prototype, name) as PropertyDescriptor;
  const wrapped: PropertyDescriptor = endpoint(action, path)(type.prototype, name, descriptor);
  Object.defineProperty(type.prototype, name, wrapped);
}

markRedacted(CardSecret, 'panPlaceholder');
markRedacted(CardSecret, 'tokenPlaceholder', 'payments:reveal');
markRedacted(CardSecret, 'roleGatedPlaceholder', 'merchant-role');
markRedacted(OrderRecord, 'parentSecret');
markRedacted(GrandOrder, 'parentSecret');
markRedacted(KeptInstrumentPolicy, 'keptInstrument', undefined, {
  clerk: (value: CardSecret) => value,
});
markRedacted(PlainInstrumentPolicy, 'plainInstrument', undefined, {
  clerk: (value: CardSecret) => ({
    panPlaceholder: value.panPlaceholder,
    brand: value.brand,
  }),
});

route(NestedRedactionRoutes, 'classInstance', 'GET', '/class-instance');
route(NestedRedactionRoutes, 'plainTypes', 'GET', '/plain-types');
route(NestedRedactionRoutes, 'plainStringTypes', 'GET', '/plain-string-types');
route(NestedRedactionRoutes, 'plainScope', 'GET', '/plain-scope');
route(NestedRedactionRoutes, 'nestedArray', 'GET', '/nested-array');
route(NestedRedactionRoutes, 'plainArray', 'GET', '/plain-array');
route(NestedRedactionRoutes, 'pages', 'GET', '/pages');
route(NestedRedactionRoutes, 'grandchild', 'GET', '/grandchild');
route(NestedRedactionRoutes, 'topLevelArray', 'GET', '/top-level-array');
route(NestedRedactionRoutes, 'scope', 'GET', '/scope');
route(NestedRedactionRoutes, 'keptInstrument', 'GET', '/kept-instrument');
route(NestedRedactionRoutes, 'plainInstrument', 'GET', '/plain-instrument');
route(NestedRedactionRoutes, 'nullSibling', 'GET', '/null-sibling');
endpoints(PREFIX)(NestedRedactionRoutes);

const registeredRoutes: Function[] = [NestedRedactionRoutes, KeptInstrumentPolicy, PlainInstrumentPolicy];

describe('nested redaction in API responses', () => {
  before(() => {
    EndpointRouter.setLogLevel('fatal');
    expect(registeredRoutes.length).to.equal(3);
  });

  it('omits constructor-redacted fields inside nested class instances when only the parent type is passed', async () => {
    const body: any = await readBody(`${PREFIX}/class-instance`, 'payments:read', 'customer');

    expect(body.id).to.equal('ord_class');
    expect(body.count).to.equal(0);
    expect(body.active).to.equal(false);
    expect(body.tags).to.deep.equal(['alpha', 'beta']);
    expect(body.note).to.equal('visible-note');
    expect(body).to.not.have.property('parentSecret');
    expectCardHidden(body.card, 'visa');
    expectCardHidden(body.backup, 'mastercard');
    expectSecretsAbsent(body, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER, PARENT_SECRET_PLACEHOLDER]);
  });

  it('applies passed class types inside plain nested objects', async () => {
    const body: any = await readBody(`${PREFIX}/plain-types`, 'payments:read', 'customer');

    expect(body.id).to.equal('ord_plain');
    expect(body).to.not.have.property('parentSecret');
    expectCardHidden(body.instrument, 'visa');
    expectSecretsAbsent(body, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER, PARENT_SECRET_PLACEHOLDER]);
  });

  it('applies passed type names inside plain nested objects', async () => {
    const body: any = await readBody(`${PREFIX}/plain-string-types`, 'payments:read', 'customer');

    expect(body.id).to.equal('ord_strings');
    expect(body).to.not.have.property('parentSecret');
    expectCardHidden(body.instrument, 'visa');
    expectSecretsAbsent(body, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER, PARENT_SECRET_PLACEHOLDER]);
  });

  it('uses a scope exception only for that nested property on every plain object', async () => {
    const hidden: any = await readBody(`${PREFIX}/plain-scope`, 'payments:read', 'customer');
    expectCardHidden(hidden.primary, 'visa');
    expectCardHidden(hidden.backup, 'mastercard');
    expectSecretsAbsent(hidden, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER]);

    const revealed: any = await readBody(`${PREFIX}/plain-scope`, 'payments:reveal', 'customer');
    expect(revealed.primary.tokenPlaceholder).to.equal(TOKEN_PLACEHOLDER);
    expect(revealed.backup.tokenPlaceholder).to.equal(TOKEN_PLACEHOLDER);
    expect(revealed.primary).to.not.have.property('panPlaceholder');
    expect(revealed.backup).to.not.have.property('panPlaceholder');
    expect(revealed.primary).to.not.have.property('roleGatedPlaceholder');
    expect(revealed.backup).to.not.have.property('roleGatedPlaceholder');
    expect(revealed.primary.brand).to.equal('visa');
    expect(revealed.backup.brand).to.equal('mastercard');
    expectSecretsAbsent(revealed, [PAN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER]);
  });

  it('omits redacted fields on each class instance in a nested array', async () => {
    const body: any = await readBody(`${PREFIX}/nested-array`, 'payments:read', 'customer');

    expect(body.id).to.equal('bnd_1');
    expect(body.cards).to.have.length(2);
    expectCardHidden(body.cards[0], 'visa');
    expectCardHidden(body.cards[1], 'mastercard');
    expectSecretsAbsent(body, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER]);
  });

  it('applies passed types to each plain object in a nested array', async () => {
    const body: any = await readBody(`${PREFIX}/plain-array`, 'payments:read', 'customer');

    expect(body.instruments).to.have.length(2);
    expectCardHidden(body.instruments[0], 'visa');
    expectCardHidden(body.instruments[1], 'mastercard');
    expectSecretsAbsent(body, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER]);
  });

  it('omits redacted fields inside arrays of arrays', async () => {
    const body: any = await readBody(`${PREFIX}/pages`, 'payments:read', 'customer');

    expectCardHidden(body.pages[0][0], 'visa');
    expectCardHidden(body.pages[1][0], 'mastercard');
    expectSecretsAbsent(body, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER]);
  });

  it('omits redacted fields on grandchildren when only the root type is passed', async () => {
    const body: any = await readBody(`${PREFIX}/grandchild`, 'payments:read', 'customer');

    expect(body.id).to.equal('ord_grand');
    expect(body).to.not.have.property('parentSecret');
    expectCardHidden(body.purse.card, 'visa');
    expectSecretsAbsent(body, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER, PARENT_SECRET_PLACEHOLDER]);
  });

  it('omits nested redacted fields on every element of a top-level array body', async () => {
    const body: any[] = await readBody(`${PREFIX}/top-level-array`, 'payments:read', 'customer');

    expect(body).to.have.length(2);
    expect(body[0].id).to.equal('ord_a');
    expect(body[1].id).to.equal('ord_b');
    expect(body[0]).to.not.have.property('parentSecret');
    expect(body[1]).to.not.have.property('parentSecret');
    expectCardHidden(body[0].card, 'visa');
    expectCardHidden(body[0].backup, 'mastercard');
    expectCardHidden(body[1].card, 'amex');
    expectCardHidden(body[1].backup, 'discover');
    expectSecretsAbsent(body, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER, PARENT_SECRET_PLACEHOLDER]);
  });

  it('keeps a scope exception on the nested object that was requested and still removes the other secrets', async () => {
    const hidden: any = await readBody(`${PREFIX}/scope`, 'payments:read', 'customer');
    expect(hidden).to.not.have.property('parentSecret');
    expectCardHidden(hidden.card, 'visa');
    expectCardHidden(hidden.backup, 'mastercard');
    expectSecretsAbsent(hidden, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER, PARENT_SECRET_PLACEHOLDER]);

    const revealed: any = await readBody(`${PREFIX}/scope`, 'payments:reveal', 'customer');
    expect(revealed).to.not.have.property('parentSecret');
    expect(revealed.card.tokenPlaceholder).to.equal(TOKEN_PLACEHOLDER);
    expect(revealed.backup.tokenPlaceholder).to.equal(TOKEN_PLACEHOLDER);
    expect(revealed.card).to.not.have.property('panPlaceholder');
    expect(revealed.backup).to.not.have.property('panPlaceholder');
    expect(revealed.card).to.not.have.property('roleGatedPlaceholder');
    expect(revealed.backup).to.not.have.property('roleGatedPlaceholder');
    expect(revealed.card.brand).to.equal('visa');
    expect(revealed.backup.brand).to.equal('mastercard');
    expectSecretsAbsent(revealed, [PAN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER, PARENT_SECRET_PLACEHOLDER]);
  });

  it('keeps a role exception on the nested object that was requested and still removes the other secrets', async () => {
    const revealed: any = await readBody(`${PREFIX}/scope`, 'payments:read', 'merchant-role');

    expect(revealed).to.not.have.property('parentSecret');
    expect(revealed.card.roleGatedPlaceholder).to.equal(ROLE_GATED_PLACEHOLDER);
    expect(revealed.backup.roleGatedPlaceholder).to.equal(ROLE_GATED_PLACEHOLDER);
    expect(revealed.card).to.not.have.property('panPlaceholder');
    expect(revealed.backup).to.not.have.property('panPlaceholder');
    expect(revealed.card).to.not.have.property('tokenPlaceholder');
    expect(revealed.backup).to.not.have.property('tokenPlaceholder');
    expect(revealed.card.brand).to.equal('visa');
    expect(revealed.backup.brand).to.equal('mastercard');
    expectSecretsAbsent(revealed, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, PARENT_SECRET_PLACEHOLDER]);
  });

  it('redacts a class instance returned by a matching role adjustment', async () => {
    const adjusted: any = await readBody(`${PREFIX}/kept-instrument`, 'payments:read', 'clerk');
    expect(adjusted.id).to.equal('ord_kept');
    expectCardHidden(adjusted.keptInstrument, 'visa');
    expectSecretsAbsent(adjusted, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER]);

    const copied: any = await readBody(`${PREFIX}/kept-instrument`, 'payments:read', 'customer');
    expectCardHidden(copied.keptInstrument, 'visa');
    expectSecretsAbsent(copied, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER]);
  });

  it('redacts a plain object returned by a matching role adjustment when the nested type was passed', async () => {
    const adjusted: any = await readBody(`${PREFIX}/plain-instrument`, 'payments:read', 'clerk');
    expect(adjusted.id).to.equal('ord_adjusted');
    expect(adjusted.plainInstrument.brand).to.equal('visa');
    expect(adjusted.plainInstrument).to.not.have.property('panPlaceholder');
    expectSecretsAbsent(adjusted, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER]);

    const copied: any = await readBody(`${PREFIX}/plain-instrument`, 'payments:read', 'customer');
    expectCardHidden(copied.plainInstrument, 'visa');
    expectSecretsAbsent(copied, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER]);
  });

  it('preserves a null nested value and still redacts a sibling model', async () => {
    const body: any = await readBody(`${PREFIX}/null-sibling`, 'payments:read', 'customer');

    expect(body.id).to.equal('ord_null');
    expect(body.emptyCard).to.equal(null);
    expectCardHidden(body.card, 'visa');
    expectSecretsAbsent(body, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER]);
  });
});

describe('JSONRedactingSerializer.serializeResponse nested redaction', () => {
  const serializer: JSONRedactingSerializer = new JSONRedactingSerializer();

  it('omits nested redacted fields when the type argument is a single constructor', () => {
    const order: OrderRecord = new OrderRecord('ord_direct', new CardSecret('visa'), new CardSecret('mastercard'));
    const body: any = JSON.parse(serializer.serializeResponse(order, OrderRecord, 'payments:read', 'customer'));

    expect(body).to.not.have.property('parentSecret');
    expectCardHidden(body.card, 'visa');
    expectCardHidden(body.backup, 'mastercard');
    expect(body.count).to.equal(0);
    expect(body.active).to.equal(false);
    expect(body.tags).to.deep.equal(['alpha', 'beta']);
    expectSecretsAbsent(body, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER, PARENT_SECRET_PLACEHOLDER]);
  });

  it('omits nested redacted fields when the type argument is a single type name', () => {
    const body: any = JSON.parse(serializer.serializeResponse({
      id: 'ord_name',
      instrument: {
        panPlaceholder: PAN_PLACEHOLDER,
        tokenPlaceholder: TOKEN_PLACEHOLDER,
        roleGatedPlaceholder: ROLE_GATED_PLACEHOLDER,
        brand: 'visa',
      },
    }, 'CardSecret', 'payments:read', 'customer'));

    expect(body.id).to.equal('ord_name');
    expectCardHidden(body.instrument, 'visa');
    expectSecretsAbsent(body, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER]);
  });

  it('omits nested redacted fields on each element when the body is an array', () => {
    const orders: OrderRecord[] = [
      new OrderRecord('ord_a', new CardSecret('visa'), new CardSecret('mastercard')),
      new OrderRecord('ord_b', new CardSecret('amex'), new CardSecret('discover')),
    ];
    const body: any[] = JSON.parse(serializer.serializeResponse(orders, OrderRecord, 'payments:read', 'customer'));

    expectCardHidden(body[0].card, 'visa');
    expectCardHidden(body[0].backup, 'mastercard');
    expectCardHidden(body[1].card, 'amex');
    expectCardHidden(body[1].backup, 'discover');
    expectSecretsAbsent(body, [PAN_PLACEHOLDER, TOKEN_PLACEHOLDER, ROLE_GATED_PLACEHOLDER, PARENT_SECRET_PLACEHOLDER]);
  });
});
