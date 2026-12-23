export type JtdSchema = {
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

function isDecimalNumber(value: string): boolean {
  let index: number = value.startsWith('-') ? 1 : 0;
  if (index >= value.length) return false;

  const integerDigits: number = countDigits(value, index);
  if (integerDigits === 0) return false;
  index += integerDigits;

  if (value.charAt(index) === '.') {
    index += 1;
    const fractionDigits: number = countDigits(value, index);
    if (fractionDigits === 0) return false;
    index += fractionDigits;
  }

  const exponentMarker: string = value.charAt(index);
  if (exponentMarker === 'e' || exponentMarker === 'E') {
    index += 1;
    const exponentSign: string = value.charAt(index);
    if (exponentSign === '+' || exponentSign === '-') index += 1;
    const exponentDigits: number = countDigits(value, index);
    if (exponentDigits === 0) return false;
    index += exponentDigits;
  }

  return index === value.length;
}

function countDigits(value: string, start: number): number {
  let index: number = start;
  while (index < value.length) {
    const code: number = value.charCodeAt(index);
    if (code < 48 || code > 57) break;
    index += 1;
  }
  return index - start;
}

export function parseUrlEncodedForm(body: string): Record<string, string> {
  const parsed: Record<string, string> = {};
  for (const kvp of body.split('&')) {
    const separator: number = kvp.indexOf('=');
    const key: string = separator === -1 ? kvp : kvp.substring(0, separator);
    const value: string = separator === -1 ? '' : kvp.substring(separator + 1);
    defineOwn(parsed, decodeFormComponent(key), decodeFormComponent(value));
  }
  return parsed;
}

export function coerceFormToJtd(value: unknown, schema: object): unknown {
  return coerceFormValue(value, schema, schema);
}

function decodeFormComponent(component: string): string {
  return decodeURIComponent(component.replaceAll('+', ' '));
}

function coerceFormValue(value: unknown, schema: JtdSchema, root: JtdSchema): unknown {
  const resolved: JtdSchema = resolveSchema(schema, root);
  if (isNullableFormNull(value, resolved)) return null;

  if (typeof value === 'string' && isStructuredSchema(resolved)) {
    const parsedJson: unknown = parseJsonIfStructured(value);
    if (parsedJson !== undefined) return coerceFormValue(parsedJson, resolved, root);
  }

  if (resolved.properties !== undefined || resolved.optionalProperties !== undefined) {
    return coerceProperties(value, resolved, root);
  }
  if (resolved.elements !== undefined) {
    return coerceElements(value, resolved.elements, root);
  }
  if (resolved.values !== undefined) {
    return coerceValues(value, resolved.values, root);
  }
  if (resolved.discriminator !== undefined && resolved.mapping !== undefined) {
    return coerceDiscriminator(value, resolved, root);
  }
  return coerceScalar(value, resolved);
}

function isStructuredSchema(schema: JtdSchema): boolean {
  return schema.properties !== undefined
    || schema.optionalProperties !== undefined
    || schema.discriminator !== undefined
    || schema.values !== undefined
    || schema.elements !== undefined;
}

function isNullableFormNull(value: unknown, schema: JtdSchema): boolean {
  if (schema.nullable !== true) return false;
  if (value === null) return true;
  if (value !== 'null') return false;
  if (schema.type === 'string') return false;
  return schema.enum === undefined || !schema.enum.includes('null');
}

function coerceProperties(value: unknown, schema: JtdSchema, root: JtdSchema): unknown {
  if (!isPlainObject(value)) return value;
  const coerced: Record<string, unknown> = emptyRecord();
  for (const [key, fieldValue] of Object.entries(value)) {
    const fieldSchema: JtdSchema | undefined = schema.properties?.[key] ?? schema.optionalProperties?.[key];
    defineOwn(
      coerced,
      key,
      fieldSchema === undefined ? fieldValue : coerceFormValue(fieldValue, fieldSchema, root),
    );
  }
  return coerced;
}

function coerceElements(value: unknown, elements: JtdSchema, root: JtdSchema): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((entry: unknown) => coerceFormValue(entry, elements, root));
}

function coerceValues(value: unknown, values: JtdSchema, root: JtdSchema): unknown {
  if (!isPlainObject(value)) return value;
  const coerced: Record<string, unknown> = emptyRecord();
  for (const [key, fieldValue] of Object.entries(value)) {
    defineOwn(coerced, key, coerceFormValue(fieldValue, values, root));
  }
  return coerced;
}

function coerceDiscriminator(value: unknown, schema: JtdSchema, root: JtdSchema): unknown {
  if (!isPlainObject(value) || schema.discriminator === undefined || schema.mapping === undefined) {
    return value;
  }
  const tag: unknown = value[schema.discriminator];
  const mapped: JtdSchema | undefined = typeof tag === 'string' ? schema.mapping[tag] : undefined;
  if (mapped === undefined) return value;

  const coercedMapped: unknown = coerceFormValue(value, mapped, root);
  if (!isPlainObject(coercedMapped)) return coercedMapped;

  const coerced: Record<string, unknown> = emptyRecord();
  for (const [key, fieldValue] of Object.entries(coercedMapped)) {
    defineOwn(coerced, key, fieldValue);
  }
  defineOwn(coerced, schema.discriminator, tag);
  return coerced;
}

function coerceScalar(value: unknown, schema: JtdSchema): unknown {
  if (typeof value !== 'string') return value;
  if (schema.enum !== undefined) return value;
  if (schema.type === 'boolean') {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  }
  if (schema.type !== undefined && JTD_NUMBER_TYPES.has(schema.type)) {
    return coerceDecimalNumber(value);
  }
  return value;
}

function coerceDecimalNumber(value: string): unknown {
  const trimmed: string = value.trim();
  if (!isDecimalNumber(trimmed)) return value;
  const numeric: number = Number(trimmed);
  return Number.isFinite(numeric) ? numeric : value;
}

function resolveSchema(schema: JtdSchema, root: JtdSchema): JtdSchema {
  let nullable: boolean = schema.nullable === true;
  let current: JtdSchema = schema;
  const seen: Set<string> = new Set();

  while (current.ref !== undefined) {
    if (seen.has(current.ref)) break;
    seen.add(current.ref);
    const next: JtdSchema | undefined = root.definitions?.[current.ref];
    if (next === undefined) break;
    if (next.nullable === true) nullable = true;
    current = next;
  }

  if (nullable && current.nullable !== true) return { ...current, nullable: true };
  return current;
}

function parseJsonIfStructured(value: string): unknown {
  const trimmed: string = value.trim();
  if (!(trimmed.startsWith('{') || trimmed.startsWith('['))) return undefined;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return undefined;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function emptyRecord(): Record<string, unknown> {
  return Object.create(null) as Record<string, unknown>;
}

function defineOwn(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}
