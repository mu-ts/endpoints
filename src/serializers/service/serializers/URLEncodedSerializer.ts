import Ajv, { SchemaObject } from 'ajv/dist/jtd';

import { HttpSerializer } from '../../model/HttpSerializer';

type JtdSerializer = (data: unknown) => string;

export class URLEncodedSerializer implements HttpSerializer {
  private readonly ajv: Ajv;
  private readonly serializers: WeakMap<object, JtdSerializer> = new WeakMap();

  constructor() {
    this.ajv = new Ajv();
  }

  contentType(): string {
    return 'application/x-www-form-urlencoded';
  }

  public request?(body: string): object {
    return body.split('&')
      .reduce((accumulator: Record<string, string>, kvp: string) => {
        const separator: number = kvp.indexOf('=');
        const key: string = separator === -1 ? kvp : kvp.substring(0, separator);
        const value: string = separator === -1 ? '' : kvp.substring(separator + 1);
        accumulator[URLEncodedSerializer.decode(key)] = URLEncodedSerializer.decode(value);
        return accumulator;
      }, {});
  }

  private static decode(component: string): string {
    return decodeURIComponent(component.replaceAll('+', ' '));
  }

  public response?(body: string | Buffer | object, schema?: object): Buffer {
    if (!schema) {
      if (typeof body === 'string') return Buffer.from(body, 'utf-8');
      if (Buffer.isBuffer(body)) return body;
      return URLEncodedSerializer.encodeObject(body as Record<string, unknown>);
    }

    let value: unknown = Buffer.isBuffer(body) ? body.toString('utf-8') : body;
    if (typeof value === 'string') value = JSON.parse(value) as object;

    const filtered: Record<string, unknown> = JSON.parse(
      this.serializerFor(schema)(value),
    ) as Record<string, unknown>;

    return URLEncodedSerializer.encodeObject(filtered);
  }

  private serializerFor(schema: object): JtdSerializer {
    let serialize: JtdSerializer | undefined = this.serializers.get(schema);
    if (!serialize) {
      serialize = this.ajv.compileSerializer(schema as SchemaObject);
      this.serializers.set(schema, serialize);
    }
    return serialize;
  }

  private static encodeObject(body: Record<string, unknown>): Buffer {
    return Buffer.from(Object.keys(body)
      .map((key: string) => `${key}=${URLEncodedSerializer.encodeFormValue(body[key])}`)
      .join('&'), 'utf-8');
  }

  private static encodeFormValue(value: unknown): string {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      return encodeURIComponent(String(value));
    }
    if (value == null) return '';
    return encodeURIComponent(JSON.stringify(value));
  }
}
