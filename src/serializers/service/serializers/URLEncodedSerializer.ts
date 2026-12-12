import Ajv, { SchemaObject } from 'ajv/dist/jtd';

import { HttpSerializer } from '../../model/HttpSerializer';

export class URLEncodedSerializer implements HttpSerializer {
  private readonly ajv: Ajv;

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
    } else if (typeof body === 'string' || Buffer.isBuffer(body)) {
      body = this.request!(typeof body === 'string' ? body : body.toString('utf-8'));
    }

    const filtered: Record<string, unknown> = schema
      ? JSON.parse(this.ajv.compileSerializer(schema as SchemaObject)(body)) as Record<string, unknown>
      : body as Record<string, unknown>;

    return Buffer.from(Object.keys(filtered)
      .map((key: string) => `${key}=${URLEncodedSerializer.encodeFormValue(filtered[key])}`)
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
