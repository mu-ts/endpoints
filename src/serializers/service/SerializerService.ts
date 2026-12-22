import { HttpRequest } from '../../endpoints/model/HttpRequest';
import { HttpResponse } from '../../endpoints/model/HttpResponse';
import { Headers } from '../../endpoints/services/Headers';
import { HttpSerializer } from '../model/HttpSerializer';
import { JSONSerializer } from './serializers/JSONSerializer';
import { URLEncodedSerializer } from './serializers/URLEncodedSerializer';

function toMimeTypes(headerValue: string | undefined): string[] {
  return (headerValue ?? '')
    .split(',')
    .map((header: string) => header.split(';')[0].trim().toLowerCase())
    .filter((mimeType: string) => mimeType !== '');
}

function isTextContentType(contentType: string | undefined): boolean {
  if (contentType === undefined) return false;
  const mimeType: string = contentType.split(';')[0].trim().toLowerCase();
  return mimeType.startsWith('text/')
    || mimeType === 'application/json'
    || mimeType.endsWith('+json')
    || mimeType === 'application/xml'
    || mimeType.endsWith('+xml')
    || mimeType === 'application/javascript'
    || mimeType === 'application/x-www-form-urlencoded';
}

function withContentType(headers: Record<string, string> | undefined, contentType: string): Record<string, string> {
  const next: Record<string, string> = { ...headers };
  for (const key of Object.keys(next)) {
    if (key.toLowerCase() === 'content-type') delete next[key];
  }
  next['Content-Type'] = contentType;
  return next;
}

export class SerializerService {
  private readonly serializers: Map<string, HttpSerializer> = new Map();

  constructor() {
    this.register(new JSONSerializer());
    this.register(new URLEncodedSerializer());
  }

  public register(serializer: HttpSerializer): void {
    this.serializers.set(serializer.contentType(), serializer);
  }

  /**
   * @param request to find the content-type of the payload from.
   */
  public forRequest(request: HttpRequest<string>): HttpSerializer | undefined {
    return this.findSerializer(toMimeTypes(Headers.find(request.headers, 'content-type')));
  }

  /**
   * Prefers the request accept header, then the response content-type.
   */
  public forResponse(response: HttpResponse, request?: HttpRequest<unknown>): HttpSerializer | undefined {
    return this.findSerializer([
      ...toMimeTypes(Headers.find(request?.headers, 'accept')),
      ...toMimeTypes(Headers.find(response.headers, 'content-type')),
    ]);
  }

  /**
   * Encodes the response body and aligns Content-Type with the serializer that encoded it.
   * A base64 response is only converted from a Buffer. Default headers are merged by the caller.
   *
   * @see https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-payload-encodings-workflow.html
   */
  public serializeResponse(response: HttpResponse, request: HttpRequest<unknown> | undefined, schema: object | undefined): void {
    if (response.isBase64Encoded === true) {
      if (Buffer.isBuffer(response.body)) response.body = response.body.toString('base64');
      return;
    }
    if (response.body === undefined || response.body === null || response.body === '') return;

    const responseSerializer: HttpSerializer | undefined = this.forResponse(response, request);
    if (!responseSerializer?.response) return;

    const body: string | Buffer | object = response.body;
    const serialized: Buffer = responseSerializer.response(body, schema);
    const serializerContentType: string = responseSerializer.contentType() || 'application/json';
    const existingContentType: string | undefined = Headers.find(response.headers, 'content-type');
    const passThrough: boolean = !schema && (typeof body === 'string' || Buffer.isBuffer(body));
    const bufferPassThrough: boolean = passThrough && Buffer.isBuffer(body);
    const binaryPassThrough: boolean = bufferPassThrough && !isTextContentType(existingContentType);
    const isBase64: boolean = binaryPassThrough || (responseSerializer.isBase64?.() ?? false);
    const acceptSelectsSerializer: boolean = toMimeTypes(Headers.find(request?.headers, 'accept'))
      .includes(serializerContentType.toLowerCase());

    /**
     * Sync Content-Type to the serializer when the body was encoded, Accept chose this type,
     * or no type was set. Preserve an explicit handler type for raw string/buffer pass-through
     * (e.g. text/csv) when JSON is only the fallback. Always replace case variants of the
     * header name so API Gateway does not see duplicate Content-Type keys.
     * Buffer pass-through keeps the handler type even when Accept selects JSON.
     * Unlabeled Buffers are binary and default to application/octet-stream.
     */
    const keepHandlerType: boolean = bufferPassThrough && existingContentType !== undefined;
    const rewriteSerializerType: boolean = !keepHandlerType && (
      existingContentType === undefined
      || existingContentType.toLowerCase() === serializerContentType.toLowerCase()
      || !passThrough
      || acceptSelectsSerializer
    );
    let contentType: string | undefined = existingContentType;
    if (binaryPassThrough && existingContentType === undefined) {
      contentType = 'application/octet-stream';
    } else if (rewriteSerializerType) {
      contentType = serializerContentType;
    }
    if (contentType !== undefined) {
      response.headers = withContentType(response.headers, contentType);
    }

    response.body = serialized.toString(isBase64 ? 'base64' : 'utf-8');
    response.isBase64Encoded = isBase64;
  }

  /**
   * application/json is always the fallback.
   */
  private findSerializer(mimeTypes: string[]): HttpSerializer | undefined {
    const mimeType: string | undefined = [...mimeTypes, 'application/json'].find((candidate: string) => this.serializers.has(candidate));
    return mimeType === undefined ? undefined : this.serializers.get(mimeType);
  }
}
