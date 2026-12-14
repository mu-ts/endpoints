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
});
