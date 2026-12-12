import Ajv from 'ajv';
import { describe, expect, it, vi } from 'vitest';

import { HttpRequest } from '../src/endpoints/model/HttpRequest';
import { AjvRequestValidator } from '../src/validation/service/AjvRequestValidator';

const request = (body: object): HttpRequest<object> => ({ action: 'POST', resource: '/x', path: '/x', body, requestContext: {} });

describe('AjvRequestValidator', () => {
  it('compiles each schema object once', () => {
    const ajv = new Ajv({ allErrors: true, strict: false });
    const validator = new AjvRequestValidator(ajv);
    const compile = vi.spyOn(ajv, 'compile');
    const schema = { type: 'object', required: ['a'] };

    validator.validate(request({}), schema);
    validator.validate(request({ a: 1 }), schema);

    expect(compile).toHaveBeenCalledTimes(1);
  });

  it('flattens every level of a nested instancePath', () => {
    const validator = new AjvRequestValidator();
    const schema = { type: 'object', properties: { a: { type: 'object', properties: { b: { type: 'object', properties: { c: { type: 'number' } } } } } } };
    const body = { a: { b: { c: 'nope' } } };

    const errors = validator.validate(request(body), schema) ?? [];
    const response = validator.format(errors, request(body));

    expect(response.body).toMatchObject({ errors: [{ attribute: 'a.b.c', keyword: 'type' }] });
  });

  it('validates an already-decoded string body without JSON.parse', () => {
    const validator = new AjvRequestValidator();
    const schema = { type: 'object', required: ['name'], properties: { name: { type: 'string' } } };
    const decoded = 'password-secret-token' as unknown as object;

    const errors = validator.validate(request(decoded), schema) ?? [];

    expect(errors.length).toBeGreaterThan(0);
    expect(() => validator.validate(request(decoded), schema)).not.toThrow();
  });
});
