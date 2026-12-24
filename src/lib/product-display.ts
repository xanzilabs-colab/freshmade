export function displayProductName(name: string) {
  const trimmedName = name.trim();
  const cleanedName = trimmedName
    .replace(/^(?:item\s+)*(?:-[a-z0-9]+(?:-[a-z0-9]+)+\s+)+/i, "")
    .trim();
  const containsOnlyIdentifiers = /^(?:-[a-z0-9]+(?:-[a-z0-9]+)+\s*)+$/i.test(cleanedName);
  return cleanedName && !containsOnlyIdentifiers ? cleanedName : trimmedName;
}
