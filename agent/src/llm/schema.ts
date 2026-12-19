/** Strip JSON Schema fields that OpenAI/Anthropic tool APIs reject. */
export function toLlmInputSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...schema };
  delete copy.$schema;
  delete copy.$id;
  delete copy.$defs;
  delete copy.definitions;
  if (typeof copy.type !== 'string') {
    copy.type = 'object';
  }
  if (copy.type === 'object' && (copy.properties === undefined || copy.properties === null)) {
    copy.properties = {};
  }
  return copy;
}
