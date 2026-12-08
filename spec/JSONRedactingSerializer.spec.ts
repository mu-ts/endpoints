import { expect } from 'chai';
import 'mocha';
import { JSONRedactingSerializer, redacted } from '../src/JSONRedactingSerializer';

type Constructable = new (...args: any[]) => object;

// Node loads these specs by stripping types, which does not compile legacy decorators.
function markRedacted(target: object, property: string): void {
  redacted()(target, property);
}

function markAnonymous<T extends Constructable>(Anonymous: T, property: string): T {
  markRedacted(Anonymous.prototype, property);
  return Anonymous;
}

function withAudit<T extends Constructable>(Base: T) {
  return markAnonymous(class extends Base {
    public audit: string = 'audit';
  }, 'audit');
}

function withToken<T extends Constructable>(Base: T) {
  return markAnonymous(class extends Base {
    public token: string = 'token';
  }, 'token');
}

function withPassword<T extends Constructable>(Base: T) {
  return markAnonymous(class extends Base {
    public password: string = 'password';
  }, 'password');
}

class RedactionProfile {
  public name: string = 'ada';
  public secret: string = 'hidden';
}
markRedacted(RedactionProfile.prototype, 'secret');

class RedactionProfileView extends RedactionProfile {
  public label: string = 'visible';
  public note: string = 'private';
}
markRedacted(RedactionProfileView.prototype, 'note');

class RedactionAccount extends withToken(withAudit(class {})) {
  public name: string = 'ada';
  public token: string = 'secret-token';
  public audit: string = 'secret-audit';
  public password: string = 'secret-password';
}

class RedactionSession extends withPassword(class {}) {
  public name: string = 'session';
  public password: string = 'other';
}

describe('JSONRedactingSerializer', () => {
  const serializer: JSONRedactingSerializer = new JSONRedactingSerializer();

  it('removes @redacted fields declared on a superclass', () => {
    const asSubclass: string = serializer.serializeResponse(new RedactionProfileView(), RedactionProfileView);
    const asParent: string = serializer.serializeResponse(new RedactionProfileView(), RedactionProfile);

    expect(JSON.parse(asSubclass)).to.deep.equal({ name: 'ada', label: 'visible' });
    expect(JSON.parse(asParent)).to.deep.equal({ name: 'ada', label: 'visible' });
  });

  it('removes inherited @redacted fields when the response type is omitted', () => {
    const serialized: string = serializer.serializeResponse(new RedactionProfileView(), []);

    expect(JSON.parse(serialized)).to.deep.equal({ name: 'ada', label: 'visible' });
  });

  it('removes @redacted fields addressed by the class name', () => {
    const serialized: string = serializer.serializeResponse(
      { name: 'ada', secret: 'hidden', label: 'visible' },
      'redactionprofile',
    );

    expect(JSON.parse(serialized)).to.deep.equal({ name: 'ada', label: 'visible' });
  });

  it('leaves an untyped plain object intact', () => {
    const body: { name: string; password: string; token: string } = {
      name: 'ada',
      password: 'secret-password',
      token: 'secret-token',
    };

    const serialized: string = serializer.serializeResponse(body, undefined);

    expect(JSON.parse(serialized)).to.deep.equal(body);
  });

  it('redacts anonymous mixin fields on a subclass without fields from unrelated anonymous classes', () => {
    const account: string = serializer.serializeResponse(new RedactionAccount(), RedactionAccount);
    const untypedAccount: string = serializer.serializeResponse(new RedactionAccount(), undefined);
    const session: string = serializer.serializeResponse(new RedactionSession(), RedactionSession);

    expect(JSON.parse(account)).to.deep.equal({ name: 'ada', password: 'secret-password' });
    expect(JSON.parse(untypedAccount)).to.deep.equal({ name: 'ada', password: 'secret-password' });
    expect(JSON.parse(session)).to.deep.equal({ name: 'session' });
  });

  it('redacts each element when the body is an array', () => {
    const serialized: string = serializer.serializeResponse(
      [new RedactionProfileView(), new RedactionProfileView()],
      RedactionProfileView,
    );

    expect(JSON.parse(serialized)).to.deep.equal([
      { name: 'ada', label: 'visible' },
      { name: 'ada', label: 'visible' },
    ]);
  });
});
