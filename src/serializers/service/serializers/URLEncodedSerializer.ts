import Ajv, { JTDParser, SchemaObject } from 'ajv/dist/jtd';

import { HttpSerializer } from '../../model/HttpSerializer';

type JtdSerializer = (data: unknown) => string;

type JtdSchema = {
  nullable?: boolean;
  type?: string;
  enum?: string[];
  elements?: JtdSchema;
  properties?: Record<string, JtdSchema>;
  optionalProperties?: Record<string, JtdSchema>;
  values?: JtdSchema;
  discriminator?: string;
  mapping?: Record<string, JtdSchema>;
  ref?: string;
  definitions?: Record<string, JtdSchema>;
};

const JTD_NUMBER_TYPES: Set<string> = new Set([
  'float32',
  'float64',
  'int8',
  'uint8',
  'int16',
  'uint16',
  'int32',
  'uint32',
]);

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
    const parsed: Record<string, string> = body.split('&')
      .reduce((accumulator: Record<string, string>, kvp: string) => {
        const separator: number = kvp.indexOf('=');
        const key: string = separator === -1 ? kvp : kvp.substring(0, separator);
        const value: string = separator === -1 ? '' : kvp.substring(separator + 1);
        accumulator[URLEncodedSerializer.decode(key)] = URLEncodedSerializer.decode(value);
        return accumulator;
      }, {});
    if (!schema) return parsed;

    const coerced: unknown = URLEncodedSerializer.coerceFormValue(parsed, schema, schema);
    const deserialized: unknown = this.parserFor(schema)(JSON.stringify(coerced));
    // Same fail-closed contract as JSONSerializer: a JTD miss must not reach the handler.
    if (deserialized === undefined) {
      throw new Error('Malformed request body.');
    }
    return deserialized as object;
  }

  private static decode(component: string): string {
    return decodeURIComponent(component.replaceAll('+', ' '));
  }

  private static coerceFormValue(value: unknown, schema: JtdSchema, root: JtdSchema): unknown {
    const resolved: JtdSchema = URLEncodedSerializer.resolveSchema(schema, root);
    if (resolved.nullable === true && (value === null || value === 'null')) return null;

    if (typeof value === 'string' && (resolved.properties !== undefined || resolved.optionalProperties !== undefined || resolved.discriminator !== undefined || resolved.values !== undefined || resolved.elements !== undefined)) {
      const parsedJson: unknown = URLEncodedSerializer.parseJsonIfStructured(value);
      if (parsedJson !== undefined) return URLEncodedSerializer.coerceFormValue(parsedJson, resolved, root);
    }

    if (resolved.properties !== undefined || resolved.optionalProperties !== undefined) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
      const source: Record<string, unknown> = value as Record<string, unknown>;
      const coerced: Record<string, unknown> = {};
      for (const [key, fieldValue] of Object.entries(source)) {
        const fieldSchema: JtdSchema | undefined = resolved.properties?.[key] ?? resolved.optionalProperties?.[key];
        coerced[key] = fieldSchema === undefined
          ? fieldValue
          : URLEncodedSerializer.coerceFormValue(fieldValue, fieldSchema, root);
      }
      return coerced;
    }

    if (resolved.elements !== undefined) {
      if (!Array.isArray(value)) return value;
      return value.map((entry: unknown) => URLEncodedSerializer.coerceFormValue(entry, resolved.elements as JtdSchema, root));
    }

    if (resolved.values !== undefined) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
      const coerced: Record<string, unknown> = {};
      for (const [key, fieldValue] of Object.entries(value as Record<string, unknown>)) {
        coerced[key] = URLEncodedSerializer.coerceFormValue(fieldValue, resolved.values, root);
      }
      return coerced;
    }

    if (resolved.discriminator !== undefined && resolved.mapping !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value)) {
      const tag: unknown = (value as Record<string, unknown>)[resolved.discriminator];
      const mapped: JtdSchema | undefined = typeof tag === 'string' ? resolved.mapping[tag] : undefined;
      if (mapped === undefined) return value;
      return {
        ...(URLEncodedSerializer.coerceFormValue(value, mapped, root) as Record<string, unknown>),
        [resolved.discriminator]: tag,
      };
    }

    if (typeof value !== 'string') return value;
    if (resolved.enum !== undefined) return value;
    if (resolved.type === 'boolean') {
      if (value === 'true') return true;
      if (value === 'false') return false;
      return value;
    }
    if (resolved.type !== undefined && JTD_NUMBER_TYPES.has(resolved.type)) {
      if (value.trim() === '') return value;
      const numeric: number = Number(value);
      return Number.isFinite(numeric) ? numeric : value;
    }
    return value;
  }

  private static resolveSchema(schema: JtdSchema, root: JtdSchema): JtdSchema {
    if (schema.ref === undefined) return schema;
    return root.definitions?.[schema.ref] ?? schema;
  }

  private static parseJsonIfStructured(value: string): unknown {
    const trimmed: string = value.trim();
    if (!(trimmed.startsWith('{') || trimmed.startsWith('['))) return undefined;
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return undefined;
    }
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
