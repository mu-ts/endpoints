import Ajv, { JTDParser, SchemaObject } from 'ajv/dist/jtd';

import { HttpSerializer } from '../../model/HttpSerializer';

type JtdSerializer = (data: unknown) => string;

export class JSONSerializer implements HttpSerializer {
  private readonly ajv: Ajv;
  private readonly parsers: WeakMap<object, JTDParser> = new WeakMap();
  private readonly serializers: WeakMap<object, JtdSerializer> = new WeakMap();

  constructor() {
    this.ajv = new Ajv();
  }

  contentType(): string {
    return 'application/json';
  }

  request?(body: string, schema?: object): object {
    if (!schema) return JSON.parse(body) as object;
    const parser: JTDParser = this.parserFor(schema);
    const parsed: unknown = parser(body);
    // Ajv JTD parsers return undefined (and set parser.message/position) instead of throwing.
    if (parsed === undefined) {
      throw new Error('Malformed request body.');
    }
    return parsed as object;
  }

  response?(body?: string | Buffer | object, schema?: object): Buffer {
    if (body === undefined || body === null) return Buffer.from('{}');
    if (!schema) {
      if (typeof body === 'string') return Buffer.from(body, 'utf-8');
      if (Buffer.isBuffer(body)) return body;
      return Buffer.from(JSON.stringify(body), 'utf-8');
    }
    if (body === '') return Buffer.from('');

    let value: unknown = Buffer.isBuffer(body) ? body.toString('utf-8') : body;
    if (typeof value === 'string') value = JSON.parse(value) as unknown;
    return Buffer.from(this.serializerFor(schema)(value), 'utf-8');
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
}
