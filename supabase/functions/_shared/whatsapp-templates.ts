export function renderWhatsAppTemplate(template: string, values: Record<string, string>): string {
  const normalizedValues = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, String(value ?? "")]),
  );
  let rendered = template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) =>
    Object.prototype.hasOwnProperty.call(normalizedValues, key) ? normalizedValues[key] : "",
  );

  // Compatibilidade com mensagens antigas que usavam chaves simples.
  const legacyAliases: Record<string, string> = {
    cliente: normalizedValues.nome ?? "",
    horario: normalizedValues.hora ?? "",
    barbearia: normalizedValues.barbearia ?? "",
    servico: normalizedValues.servico ?? "",
    profissional: normalizedValues.profissional ?? "",
    data: normalizedValues.data ?? "",
  };
  for (const [key, value] of Object.entries(legacyAliases)) {
    rendered = rendered = rendered.replaceAll("{" + key + "}", value);
  }
  return rendered.trim();
}
