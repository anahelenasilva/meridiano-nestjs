export function fillPromptTemplate(
  template: string,
  variables: Record<string, string | undefined>,
): string {
  return template.replace(/\{(\w+)\}/g, (placeholder, key: string) =>
    Object.hasOwn(variables, key) ? (variables[key] ?? '') : placeholder,
  );
}
