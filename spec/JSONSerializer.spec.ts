import Ajv from 'ajv/dist/jtd';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { JSONSerializer } from '../src/serializers/service/serializers/JSONSerializer';

const jtdSchema = {
  properties: {
    name: { type: 'string' },
  },
};

describe('JSONSerializer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('compiles each JTD parser and serializer once per schema object', () => {
    const compileParser = vi.spyOn(Ajv.prototype, 'compileParser');
    const compileSerializer = vi.spyOn(Ajv.prototype, 'compileSerializer');
    const serializer = new JSONSerializer();

    serializer.request?.(JSON.stringify({ name: 'a' }), jtdSchema);
    serializer.request?.(JSON.stringify({ name: 'b' }), jtdSchema);
    serializer.response?.({ name: 'a' }, jtdSchema);
    serializer.response?.({ name: 'b' }, jtdSchema);

    expect(compileParser).toHaveBeenCalledTimes(1);
    expect(compileSerializer).toHaveBeenCalledTimes(1);
  });

  it('throws a generic error when JTD parsing fails instead of returning undefined', () => {
    const serializer = new JSONSerializer();

    expect(() => serializer.request?.('{not-json', jtdSchema)).toThrow('Malformed request body.');
    expect(() => serializer.request?.(JSON.stringify({ name: 1 }), jtdSchema)).toThrow('Malformed request body.');
  });

  it('parses valid JSON against a JTD schema', () => {
    const serializer = new JSONSerializer();

    expect(serializer.request?.(JSON.stringify({ name: 'widget' }), jtdSchema)).toEqual({ name: 'widget' });
  });

  it('applies a serialize schema to string and Buffer JSON bodies', () => {
    const serializer = new JSONSerializer();
    const payload = { name: 'widget', secret: 'do-not-emit' };
    const expected = '{"name":"widget"}';

    expect(serializer.response?.(payload, jtdSchema)?.toString()).toBe(expected);
    expect(serializer.response?.(JSON.stringify(payload), jtdSchema)?.toString()).toBe(expected);
    expect(serializer.response?.(Buffer.from(JSON.stringify(payload), 'utf-8'), jtdSchema)?.toString()).toBe(expected);
  });

  it('applies an array serialize schema to a string JSON array', () => {
    const serializer = new JSONSerializer();
    const payload = [{ name: 'widget', secret: 'do-not-emit' }];
    const schema = { elements: { properties: { name: { type: 'string' } } } };

    expect(serializer.response?.(JSON.stringify(payload), schema)?.toString()).toBe('[{"name":"widget"}]');
  });

  it('passes string bodies through unchanged when no serialize schema is set', () => {
    const serializer = new JSONSerializer();
    const payload = JSON.stringify({ name: 'widget', secret: 'keep' });

    expect(serializer.response?.(payload)?.toString()).toBe(payload);
  });

  it('serializes JSON primitive bodies 0 and false and keeps an empty string', () => {
    const serializer = new JSONSerializer();

    expect(serializer.response?.(0 as unknown as object)?.toString()).toBe('0');
    expect(serializer.response?.(false as unknown as object)?.toString()).toBe('false');
    expect(serializer.response?.('')?.toString()).toBe('');
    expect(serializer.response?.(undefined)?.toString()).toBe('{}');
  });
});
