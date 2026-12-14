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
});
