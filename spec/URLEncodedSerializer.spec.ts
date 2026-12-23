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

  it('rejects non-decimal numeric form values', () => {
    const serializer = new URLEncodedSerializer();
    const schema = { properties: { qty: { type: 'uint32' } } };

    expect(serializer.request?.('qty=16', schema)).toEqual({ qty: 16 });
    expect(() => serializer.request?.('qty=0x10', schema)).toThrow('Malformed request body.');
    expect(() => serializer.request?.('qty=0b10', schema)).toThrow('Malformed request body.');
    expect(() => serializer.request?.('qty=0o10', schema)).toThrow('Malformed request body.');
  });

  it('accepts null for a nullable ref field', () => {
    const serializer = new URLEncodedSerializer();
    const schema = {
      definitions: { qty: { type: 'uint32' } },
      properties: { qty: { ref: 'qty', nullable: true } },
    };

    expect(serializer.request?.('qty=null', schema)).toEqual({ qty: null });
    expect(serializer.request?.('qty=4', schema)).toEqual({ qty: 4 });
  });

  it('follows chained JTD refs when coercing form fields', () => {
    const serializer = new URLEncodedSerializer();
    const schema = {
      definitions: {
        inner: { type: 'uint32' },
        outer: { ref: 'inner' },
      },
      properties: { qty: { ref: 'outer' } },
    };

    expect(serializer.request?.('qty=2', schema)).toEqual({ qty: 2 });
  });

  it('keeps the literal form string null on nullable string and enum fields', () => {
    const serializer = new URLEncodedSerializer();

    expect(serializer.request?.('name=null', {
      properties: { name: { type: 'string', nullable: true } },
    })).toEqual({ name: 'null' });
    expect(serializer.request?.('role=null', {
      properties: { role: { enum: ['null', 'admin'], nullable: true } },
    })).toEqual({ role: 'null' });
    expect(serializer.request?.('qty=null', {
      properties: { qty: { type: 'uint32', nullable: true } },
    })).toEqual({ qty: null });
  });

  it('treats form null as JSON null on a nullable enum that does not list null', () => {
    const serializer = new URLEncodedSerializer();

    expect(serializer.request?.('role=null', {
      properties: { role: { enum: ['admin', 'user'], nullable: true } },
    })).toEqual({ role: null });
    expect(serializer.request?.('role=null', {
      definitions: { role: { enum: ['admin', 'user'] } },
      properties: { role: { ref: 'role', nullable: true } },
    })).toEqual({ role: null });
    expect(() => serializer.request?.('role=null', {
      properties: { role: { enum: ['admin', 'user'] } },
    })).toThrow('Malformed request body.');
  });

  it('keeps own __proto__ keys so extra properties still fail closed', () => {
    const serializer = new URLEncodedSerializer();
    const extraSchema = {
      properties: { name: { type: 'string' } },
      additionalProperties: false,
    };
    const nestedSchema = {
      properties: {
        payload: {
          properties: { name: { type: 'string' } },
          additionalProperties: false,
        },
      },
    };

    expect(() => serializer.request?.('name=widget&__proto__=x', extraSchema)).toThrow('Malformed request body.');
    expect(() => serializer.request?.(
      `payload=${encodeURIComponent('{"name":"widget","__proto__":{"x":1}}')}`,
      nestedSchema,
    )).toThrow('Malformed request body.');
    expect(Object.prototype.hasOwnProperty.call(
      serializer.request?.('name=widget&__proto__=x') ?? {},
      '__proto__',
    )).toBe(true);
  });
});
