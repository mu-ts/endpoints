import Ajv, { JTDParser, SchemaObject } from 'ajv/dist/jtd';

import { HttpSerializer } from '../../model/HttpSerializer';
import { coerceFormToJtd, parseUrlEncodedForm } from './formJtdCoerce';

type JtdSerializer = (data: unknown) => string;

export class URLEncodedSerializer implements HttpSerializer {
  private readonly ajv: Ajv;
  private readonly parsers: WeakMap<object, JTDParser> = new WeakMap();
  private readonly serializers: WeakMap<object, JtdSerializer> = new WeakMap();

  constructor() {
    this.ajv = new Ajv();
  }

  contentType(): string {
    return 'application/x-www-form-urlencoded';
  }

  public request?(body: string, schema?: object): object {
    const parsed: Record<string, string> = parseUrlEncodedForm(body);
    if (!schema) return parsed;

    const coerced: unknown = coerceFormToJtd(parsed, schema);
    const deserialized: unknown = this.parserFor(schema)(JSON.stringify(coerced));
    // Same fail-closed contract as JSONSerializer: a JTD miss must not reach the handler.
    if (deserialized === undefined) {
      throw new Error('Malformed request body.');
    }
    return deserialized as object;
  }

  public response?(body: string | Buffer | object, schema?: object): Buffer {
    if (!schema) {
      if (typeof body === 'string') return Buffer.from(body, 'utf-8');
      if (Buffer.isBuffer(body)) return body;
      if (typeof body === 'number' || typeof body === 'boolean') return Buffer.from(String(body), 'utf-8');
      return URLEncodedSerializer.encodeObject(body as Record<string, unknown>);
    }

    let value: unknown = Buffer.isBuffer(body) ? body.toString('utf-8') : body;
    if (typeof value === 'string') value = JSON.parse(value) as object;

    const filtered: unknown = JSON.parse(
      this.serializerFor(schema)(value),
    ) as unknown;

    if (typeof filtered === 'number' || typeof filtered === 'boolean') return Buffer.from(String(filtered), 'utf-8');
    return URLEncodedSerializer.encodeObject(filtered as Record<string, unknown>);
  }

  private parserFor(schema: object): JTDParser {
    let parser: JTDParser | undefined = this.parsers.get(schema);
    if (!parser) {
      parser = this.ajv.compileParser(schema as SchemaObject);
      this.parsers.set(schema, parser);
    }
    return parser;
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
