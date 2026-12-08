/* START: Unambiguous JSON documents at verification boundaries */
export function parseUniqueJson(text, invalidMessage = "Enter valid JSON.") {
  let value;
  try { value = JSON.parse(text); }
  catch { throw new Error(invalidMessage); }

  // Parse grammar natively. Inspect only container boundaries and member names in the valid source.
  const objects = [];
  for (const [token, separator] of text.matchAll(/"(?:[^"\\]|\\[\s\S])*"(\s*:)?|[{}\[\]]/g)) {
    if (token === "{" || token === "[") {
      if (objects.length === 17) throw new Error("The JSON is nested too deeply.");
      objects.push(token === "{" ? new Set() : null);
    } else if (token === "}" || token === "]") {
      objects.pop();
    } else if (separator) {
      const key = JSON.parse(token.slice(0, -separator.length));
      const names = objects.at(-1);
      if (names.has(key)) throw new Error("The JSON contains a duplicate field.");
      names.add(key);
    }
  }
  return value;
}
/* END: Unambiguous JSON documents at verification boundaries */
