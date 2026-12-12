import Ajv, { ErrorObject, ValidateFunction } from 'ajv';
import ajvErrors from 'ajv-errors';
import ajvFormats from 'ajv-formats';
import ajvKeywords from 'ajv-keywords';

import { HttpRequest } from '../../endpoints/model/HttpRequest';
import { HttpResponse } from '../../endpoints/model/HttpResponse';
import { Headers } from '../../endpoints/services/Headers';
import { Validator } from '../model/Validator';

export interface ValidationErrorDetail {
  attribute?: string;
  message?: string;
  keyword: string;
}

export class AjvRequestValidator implements Validator<ErrorObject> {
  // eslint-disable-next-line security/detect-unsafe-regex -- fixed-length groups, no nested quantifiers
  private static readonly UUID_REGEX = /^(?:urn:uuid:)?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

  private readonly compiled: WeakMap<object, ValidateFunction> = new WeakMap();

  constructor(
    private readonly ajv: Ajv = new Ajv({ allErrors: true, strict: false }),
  ) {
    this.ajv.addKeyword({
      keyword: 'isUUID',
      validate: (schema: unknown, data: unknown) => {
        if (schema) return typeof data === 'string' && data.trim() !== '' && AjvRequestValidator.UUID_REGEX.test(data);
        return true;
      },
    });
    ajvErrors(this.ajv);
    ajvFormats(this.ajv);
    ajvKeywords(this.ajv, ['transform']);
  }

  public validate(request: HttpRequest<object>, schema: object): ErrorObject[] | undefined {
    const validate: ValidateFunction = this.compile(schema);
    // Body is already decoded by the request serializer; do not JSON.parse again (SyntaxError quotes payload).
    if (validate(request.body)) return undefined;
    return validate.errors ?? undefined;
  }

  /**
   * Submitted values are never echoed back; only the attribute, message, and keyword.
   */
  public format(errors: ErrorObject[], request: HttpRequest<object>): HttpResponse {
    return {
      body: {
        path: request.path,
        action: request.action,
        errors: errors
          .filter(({ message }: ErrorObject) => message !== 'must match "then" schema')
          .map(({ keyword, message, instancePath, params }: ErrorObject): ValidationErrorDetail => ({
            attribute: AjvRequestValidator.attribute(instancePath, params as Record<string, unknown>),
            message,
            keyword,
          })),
      },
      statusCode: 400,
      headers: Headers.get(),
    };
  }

  private compile(schema: object): ValidateFunction {
    let validate: ValidateFunction | undefined = this.compiled.get(schema);
    if (!validate) {
      validate = this.ajv.compile(schema);
      this.compiled.set(schema, validate);
    }
    return validate;
  }

  private static attribute(instancePath: string, params: Record<string, unknown>): string | undefined {
    const property: unknown = params.missingProperty ?? params.additionalProperty;
    const segments: string[] = instancePath.split('/').slice(1);
    if (typeof property === 'string' && property !== '') segments.push(property);
    const attribute: string = segments.join('.');
    return attribute === '' ? undefined : attribute;
  }
}
