/**
 * Helper for quickly finding/loading JSON files on the classpath.
 *
 * @param path to the JSON to load.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- public 3.x signature; callers read schema fields directly
export function json(path: string): any {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, security/detect-non-literal-require -- loads caller-supplied JSON schema files
  return require(path);
}
