import Ajv from 'ajv/dist/jtd';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { URLEncodedSerializer } from '../src/serializers/service/serializers/URLEncodedSerializer';

const jtdSchema = {
  properties: {
    name: { type: 'string' },
  },
};

describe('URLEncodedSerializer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('compiles each JTD serializer once per schema object', () => {
    const compileSerializer = vi.spyOn(Ajv.prototype, 'compileSerializer');
    const serializer = new URLEncodedSerializer();

    serializer.response?.({ name: 'a' }, jtdSchema);
    serializer.response?.({ name: 'b' }, jtdSchema);

    expect(compileSerializer).toHaveBeenCalledTimes(1);
  });

  it('rejects a form body that does not match the deserialize schema', () => {
    const serializer = new URLEncodedSerializer();

    expect(serializer.request?.('name=widget', jtdSchema)).toEqual({ name: 'widget' });
    expect(() => serializer.request?.('name=widget&secret=do-not-trust', jtdSchema)).toThrow('Malformed request body.');
  });

  it('coerces form number and boolean fields before JTD deserialize', () => {
    const serializer = new URLEncodedSerializer();
    const typedSchema = {
      properties: {
        name: { type: 'string' },
        qty: { type: 'uint32' },
        active: { type: 'boolean' },
      },
    };

    expect(serializer.request?.('name=widget&qty=2&active=true', typedSchema)).toEqual({
      name: 'widget',
      qty: 2,
      active: true,
    });
    expect(() => serializer.request?.('name=widget&qty=two&active=true', typedSchema)).toThrow('Malformed request body.');
  });
});
