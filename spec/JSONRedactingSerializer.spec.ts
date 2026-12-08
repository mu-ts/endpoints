import { expect } from 'chai';
import 'mocha';
import { JSONRedactingSerializer, redacted } from '../src/JSONRedactingSerializer';

const serializer: JSONRedactingSerializer = new JSONRedactingSerializer();

function parseResponse(body: any, type: any, scopes?: string, role?: string): any {
  return JSON.parse(serializer.serializeResponse(body, type, scopes, role));
}

/**
 * Same call a `@redacted` property decorator makes. Specs are loaded as
 * TypeScript with type stripping, which does not accept decorator syntax.
 */
function redactProperty(
  type: Function,
  property: string,
  exceptions?: string,
  adjustments?: { [role: string]: (target: any) => any },
): void {
  redacted(exceptions, adjustments)(type.prototype, property);
}

class HiddenAccount {}
redactProperty(HiddenAccount, 'number');

class BlankTokenAccount {}
redactProperty(BlankTokenAccount, 'number', ' ');

class PaddedScopeAccount {}
redactProperty(PaddedScopeAccount, 'number', ' payments ');

class LeadingBlankAccount {}
redactProperty(LeadingBlankAccount, 'number', ' admin');

class LocalAccount {}
redactProperty(LocalAccount, 'number', 'local', {
  local: (value: string): string => `local:${value}`,
});

class OtherAccount {}
redactProperty(OtherAccount, 'number', 'other', {
  other: (value: string): string => `other:${value}`,
});

class LeftAccount {}
redactProperty(LeftAccount, 'number', 'left');

class RightAccount {}
redactProperty(RightAccount, 'number', 'right');

class AlwaysHiddenAccount {}
redactProperty(AlwaysHiddenAccount, 'number');
redactProperty(AlwaysHiddenAccount, 'number', 'admin');

class OpenAgentAccount {}
redactProperty(OpenAgentAccount, 'number', 'agent');

const inheritedAdjustments: { [role: string]: (target: string) => string } = {
  inherited: (target: string): string => `inherited:${target}`,
};
const ownAdjustments: { [role: string]: (target: string) => string } = Object.create(inheritedAdjustments);
ownAdjustments.agent = (target: string): string => `agent:${target}`;

class InheritedAdjustmentAccount {}
redactProperty(InheritedAdjustmentAccount, 'number', 'agent inherited', ownAdjustments);

class RevealingAccount {}
redactProperty(RevealingAccount, 'number', 'agent', {
  agent: (value: string): string => `revealed(${value})`,
});

class MaskingAccount {}
redactProperty(MaskingAccount, 'number', 'agent', {
  agent: (value: string): string => `masked(${value})`,
});

describe('JSONRedactingSerializer', () => {
  const account = { number: '4111111111111111', holder: 'Ada' };

  it('removes a redacted field and keeps the rest', () => {
    expect(parseResponse(account, HiddenAccount)).to.deep.equal({ holder: 'Ada' });
  });

  it('returns the body unchanged when no type is given', () => {
    expect(parseResponse(account, undefined)).to.deep.equal(account);
  });

  it('redacts each object when the body is an array', () => {
    expect(parseResponse([
      { number: '4111111111111111', holder: 'Ada' },
      { number: '4222222222222222', holder: 'Lin' },
    ], HiddenAccount)).to.deep.equal([
      { holder: 'Ada' },
      { holder: 'Lin' },
    ]);
  });

  it('ignores blank exception and scope tokens', () => {
    expect(parseResponse(account, BlankTokenAccount, ' ', ' ')).to.deep.equal({ holder: 'Ada' });
    expect(parseResponse(account, LeadingBlankAccount, ' ', '')).to.deep.equal({ holder: 'Ada' });
    expect(parseResponse(account, PaddedScopeAccount, '   ')).to.deep.equal({ holder: 'Ada' });
  });

  it('reveals a field when a padded scope or role exception matches', () => {
    expect(parseResponse(account, PaddedScopeAccount, '  payments  ')).to.deep.equal(account);
    expect(parseResponse(account, PaddedScopeAccount, undefined, 'payments')).to.deep.equal(account);
    expect(parseResponse(account, LeadingBlankAccount, 'admin')).to.deep.equal(account);
  });

  it('does not let one model exception or adjustment reveal another model', () => {
    expect(parseResponse(account, LocalAccount, undefined, 'local')).to.deep.equal({
      number: 'local:4111111111111111',
      holder: 'Ada',
    });
    expect(parseResponse(account, OtherAccount, 'local', 'local')).to.deep.equal({ holder: 'Ada' });
    expect(parseResponse(account, OtherAccount, undefined, 'other')).to.deep.equal({
      number: 'other:4111111111111111',
      holder: 'Ada',
    });
  });

  it('returns a shared field only when every model registration allows the caller', () => {
    expect(parseResponse(account, [LeftAccount, RightAccount], 'left')).to.deep.equal({ holder: 'Ada' });
    expect(parseResponse(account, [LeftAccount, RightAccount], 'right')).to.deep.equal({ holder: 'Ada' });
    expect(parseResponse(account, [LeftAccount, RightAccount], undefined, 'left')).to.deep.equal({ holder: 'Ada' });
    expect(parseResponse(account, [LeftAccount, RightAccount], 'left', 'right')).to.deep.equal(account);
    expect(parseResponse(account, [LeftAccount, RightAccount], 'left right')).to.deep.equal(account);
    expect(parseResponse(account, AlwaysHiddenAccount, undefined, 'admin')).to.deep.equal({ holder: 'Ada' });
  });

  it('runs a role adjustment only for an own property of that registration', () => {
    expect(parseResponse(account, InheritedAdjustmentAccount, undefined, 'agent')).to.deep.equal({
      number: 'agent:4111111111111111',
      holder: 'Ada',
    });
    expect(parseResponse(account, InheritedAdjustmentAccount, undefined, 'inherited')).to.deep.equal(account);
    expect(parseResponse(account, RevealingAccount, 'agent')).to.deep.equal(account);
    expect(parseResponse(account, RevealingAccount, undefined, 'customer')).to.deep.equal({ holder: 'Ada' });
  });

  it('applies every role adjustment so an earlier rewrite cannot skip a later mask', () => {
    expect(parseResponse(account, [RevealingAccount, MaskingAccount], undefined, 'agent')).to.deep.equal({
      number: 'masked(revealed(4111111111111111))',
      holder: 'Ada',
    });
    expect(parseResponse(account, [MaskingAccount, RevealingAccount], undefined, 'agent')).to.deep.equal({
      number: 'revealed(masked(4111111111111111))',
      holder: 'Ada',
    });
    expect(parseResponse(account, [OpenAgentAccount, MaskingAccount], undefined, 'agent')).to.deep.equal({
      number: 'masked(4111111111111111)',
      holder: 'Ada',
    });
    expect(parseResponse(account, [MaskingAccount, OpenAgentAccount], undefined, 'agent')).to.deep.equal({
      number: 'masked(4111111111111111)',
      holder: 'Ada',
    });
  });
});
