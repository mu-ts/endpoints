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
   * application/json is always the fallback.
   */
  private findSerializer(mimeTypes: string[]): HttpSerializer | undefined {
    const mimeType: string | undefined = [...mimeTypes, 'application/json'].find((candidate: string) => this.serializers.has(candidate));
    return mimeType === undefined ? undefined : this.serializers.get(mimeType);
  }
}
