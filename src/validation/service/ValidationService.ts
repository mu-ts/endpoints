import { HttpRequest } from '../../endpoints/model/HttpRequest';
import { HttpResponse } from '../../endpoints/model/HttpResponse';
import { Headers } from '../../endpoints/services/Headers';
import { Validator } from '../model/Validator';
import { AjvRequestValidator } from './AjvRequestValidator';

/**
 * Validates the inbound request against the schema on the route.
 */
export class ValidationService {
  private readonly validator: Validator<unknown>;

  constructor(provider: string | Validator<unknown> = 'ajv') {
    this.validator = provider === 'ajv' || typeof provider === 'string' ? new AjvRequestValidator() : provider;
  }

  public validate(request: HttpRequest<object>, schema: object): HttpResponse | undefined {
    const errors: unknown[] | undefined = this.validator.validate(request, schema);
    if (!errors) return undefined;
    if (this.validator.format) return this.validator.format(errors, request);
    return {
      body: { errors },
      statusCode: 400,
      headers: Headers.get(),
    };
  }
}
