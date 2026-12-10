export function isMissingLoginCodeTemplateError(message: string) {
  const normalized = message.toLowerCase();
  return normalized.includes("login_code")
    && normalized.includes("template")
    && /\b(no template|not found|does not exist|doesn't exist|missing|not configured)\b/.test(normalized);
}
