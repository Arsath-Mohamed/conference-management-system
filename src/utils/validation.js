function normalizeStringList(value, maxItems = 20, maxLength = 80) {
  if (value === undefined || value === null || value === "") return [];
  const items = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : null;
  if (!items || items.length > maxItems || items.some(item => typeof item !== "string" || item.trim().length > maxLength)) {
    return null;
  }
  return items.map(item => item.trim()).filter(Boolean);
}

module.exports = { normalizeStringList };
