# Objective

Create a lightweight solution for routing endpoint requests received by a lambda function to different handlers, written in TypeScript. Targeted to work for AWS http/rest endpoints and own all the normal middleware that might exist, like facilitating validation, serialization and cors.

# Migrating from v3

Version 4 requires Node.js 24, or Node.js 26 and later. It needs a peer `@mu-ts/logger` at `4.0.0-beta.14` or later. It also stops adding CORS `*` to library errors. Read [Migrating from v3 to v4](docs/migrating-v3-to-v4.md) before you upgrade.

# Start

Your handler for lambda needs to create and map the handling function to the router.

```
/**
 * It is recommended that you export an instance, and not just the class. This will help your system maintain
 * better control over how the class is constructed, as its not uncommon for contructors to contain dependencies
 * and if you have an IoC solution handling this, lets this framework stay un involved.
 *
 * _This has not yet been tested with a stand alon function outside of a class._
 */
export * from './path/to/class/with/endpoints';

const router: Router = HttpHandler.instance().router();
module.exports.rest = async (event: any, context: LambdaContext) => router.handle(event, context);
```

Above this, you would export any of the classes (or functions) that are decorated with endpoint decorators.

# Endpoints

To map an endpoint, use the appropriate decorator for the action you want. Then add the resource path as the second argument.

These mappings must be done in addition to the definition of the pathing within your API gateway definition, that routes the requests to the Lambda function.

* @any('/my-path', validation?: ajvValidationSchema, deserialize?: jsonSchema, serialize?: jsonSchema) [beta] This has not gotten a lot of testing, but intended to be a 'catch all' for any action used on this path.
* @get('/my-path', deserialize?: jsonSchema)
* @put('/my-path', validation?: ajvValidationSchema, deserialize?: jsonSchema, serialize?: jsonSchema)
* @post('/my-path', validation?: ajvValidationSchema, deserialize?: jsonSchema, serialize?: jsonSchema)
* @patch('/my-path', validation?: ajvValidationSchema, deserialize?: jsonSchema, serialize?: jsonSchema)
* @xdelete('/my-path')
* @options('/my-path')

The validation schema depends on the implementation of your Validator. The above presumes you are using AJV, which also provides the ability to transform an object to an alternative format. Generally this would be useful for the outbound request where you want to ensure that a contract is always respected, regardless of how the underlying object being serialized is changed. For example, adding a properly to the object would not result in the property being returned in a response, if you had a deserialization schema defined that did not include that additional property.

# Sugar

These helper methods can help reduce the amount of code you need to write.

* `response(statusCode, objectToSerialize)` can be used to return a quick HttpResponse and not having to format a whole object.
* `json('jsonFile.json')` to load a JSON file. Useful for externalizing JSON schema files for validation. `@post('/some/path', json('myschema.validation.json'))`

# Object Factory

If your instances need complex instantiation, you can implement the `ObjectFactory` interface to populate the instances. The default factory calls `new` once per decorated class and reuses that instance.

Decorated functions recieve the registered 'instance' as the basis for execution of the function, `function.apply(instance, [request, context])`.

This is useful if you are using IoC.

```
import { ObjectFactory, Constructable, HttpHandler } from '@mu-ts/endpoints';

class MyObjectFactory implements ObjectFactory {
  
  public resolve<T>(constructable: Constructable<T>): T {
    const name: string = constructable.name;
    const instance: T = superSpecialStuff(name);
    return instance
  }
} 

const router = HttpHandler.instance().objectFactory(new MyObjectFactory()).router();
```

# Validation

```
/** AJV is used by default **/
const router: Router = HttpHandler.instance().validation('ajv').router();

/** Supply your own **/
const myValidator: Validator = {
  validate(request: HttpRequest<object>, schema: object): T[] | undefined { 
    // it does a validation.
  }
  /**
   * Optional, but used to format the response based on the validation errors identified.
   */
  format(errors: T[], request: HttpRequest<object>): HttpResponse { 
    // it does formatting.
  }
}
const router: Router = HttpHandler.instance().validation(myValidator).router();
```

# Serialization

Both application/json and application/x-www-form-urlencoded are supported out of the box.

```
/** AJV is used by default **/
const xmlSerializer: HttpSerializer = {
  request?(body: string, schema?: object): object { 
    // do a de-serialize
  }
  response?(body: string | Buffer | object, schema?: object): string {
    // do a serialize
  }
}

/**
 * You can add as many serializers to the main handler as you want by chainining more .serializer calls.
 */
const router: Router = HttpHandler.instance().serializer('application/xml', xmlSerializer).router();
```

# Cors

Use the `@cors` decorator to add CORS headers to the responses that a method returns. `HttpHandler.instance().cors()` sets shared values that each `@cors` options object overrides. If you are using http endpoints instead of rest endpoints then cors should be a cloud formation setting and not something your code needs to handle.

The library never sets `Access-Control-Allow-Origin: *` for you. If `allowOrigin` is not set, the response has no `Access-Control-Allow-Origin` header.

Library-generated responses (400 validation, 501 no route, 500 errors, and 400 or 502 for malformed events) do not pass through `@cors`. They carry only the default headers. If browsers must read those errors, put your origin in the defaults:

```
const origin = 'https://app.example.com';

const router = HttpHandler.instance()
  .cors({ allowOrigin: origin, allowHeaders: ['Authorization', 'Content-Type'] })
  .headers({ 'Access-Control-Allow-Origin': origin })
  .router();
```

Do not use `*` with credentials. A browser rejects the response to a credentialed request when `Access-Control-Allow-Origin` is `*`. If you set `allowCredentials: true`, set `allowOrigin` to one exact origin, and add `'Access-Control-Allow-Credentials': 'true'` to the defaults. `Access-Control-Allow-Headers: *` does not cover `Authorization`, so list it by name.

# Base64 bodies

When `isBase64Encoded` is true, the library decodes the body during normalize. If your handler decodes the body itself (for example webhook signature checks on the raw bytes), clear the flag after you decode so the library does not decode a second time:

```
if (event.isBase64Encoded && typeof event.body === 'string') {
  event.body = Buffer.from(event.body, 'base64').toString('utf8');
  event.isBase64Encoded = false;
}
```

# Request context

`HttpRequest.requestContext` is typed as `Partial<RequestContext> & Record<string, unknown>`. Prefer a string guard before using values that pagination or redirects need:

```
const domainName = request.requestContext.domainName;
if (typeof domainName !== 'string' || !domainName) {
  // fall back or 400
}
```

# Headers

Default headers apply to every response the router returns, and response headers override them.

```
HttpHandler.instance().headers({ 'X-Frame-Options': 'DENY' });

/** Opt in to the Authvia REST security set (CSP, HSTS, nosniff, frame DENY, Referrer-Policy, Permissions-Policy, no-store). */
Headers.useAuthviaRestDefaults();

/** Or spread it yourself with overrides. */
HttpHandler.instance().headers(authviaRestSecurityHeaders({ 'Cache-Control': 'private, max-age=60' }));
```

Each of these calls replaces the defaults from an earlier call. To keep a CORS origin with the Authvia set, pass it as an override, for example `Headers.useAuthviaRestDefaults({ 'Access-Control-Allow-Origin': 'https://app.example.com' })`.

# Logging

Logs go through the `@mu-ts/logger` peer under `mu-ts.endpoints.Router`. Raise it with `LOG_LEVEL='info;mu-ts.endpoints.Router debug'`.

# Example

handler.ts
```
import { HttpHandler, LambdaContext, Router } from '@mu-ts/endpoints';

/*
 * A class per endpoint can help keep your code easier to test and manage.
 */
export * from './memories/CreateUser';  // @post
export * from './memories/GetUser';     // @get
export * from './memories/UpdateUser';  // @patch
export * from './memories/DeleteUser';  // @_delete
export * from './memories/ListUsers';   // @get

/**
 * Creating a router instance. Execute the handle event on the router
 * when the endpoint is invoked.
 */
const router: Router = HttpHandler.instance().router();
module.exports.rest = async (event: any, context: LambdaContext) => router.handle(event, context);
```

endpoint implementations

```
class CreateUser {

  /**
   * If userPersistence is provided (for unit testing) then a new instance is not
   * created. 
   */
  constructor(private userPersistence: UserPersistence = new UserPersistence()){}

  @post('/v1/users', {
    type: "object",
    properties: {
      phone: { type: "string", pattern: "(^\\+[1-9]\\d{1,14}$)" },
      name: { type: "string" },
    },
    required: ["phone", "name"],
    additionalProperties: false
  })
  public async create({ body }: HttpRequest<Pick<User, 'to' | 'name'>>): Promise<HttpResponse> {
    console.log('create()', { body });
    const user: User = await this.userPersistence.create(body!);
    return response(201, user);
  }
}

export const createUser: CreateUser = new CreateUser();
```

# Common Problems

Don't map invocation directly to router.handle, it loses hold of 'this' and has trouble executing functions. So while it's a bit cleaner, it doesn't work.

```
module.export.rest = HttpHandler.instance().router().handle;
```