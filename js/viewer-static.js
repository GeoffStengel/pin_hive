/* START: Inert static document reconstruction */
const tags = new Set(("article section main header footer nav div span p h1 h2 h3 h4 h5 h6 ul ol li " +
  "b strong em i u s small mark sub sup code pre blockquote br hr dl dt dd figure figcaption").split(" "));
const omit = new Set("script iframe object template svg math audio video textarea title style".split(" "));
const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const policy = "default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; " +
  "script-src 'none'; style-src 'none'; img-src 'none'; frame-src 'none'; object-src 'none'";
const prefix = '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="' +
  policy + '"><meta name="referrer" content="no-referrer"></head><body>';

// Translate a small CSS vocabulary into presentation only. No CSS or attribute
// strings from the input ever reach a browser parser.
function presentation(declarations) {
  const wrappers = new Set();
  let color = "", align = "";
  for (const part of declarations.toLowerCase().split(";")) {
    const pair = part.split(":");
    if (pair.length !== 2) continue;
    const [key, value] = pair.map(item => item.trim());
    if (key === "font-weight" && /^(bold|[7-9]00)$/.test(value)) wrappers.add("strong");
    if (key === "font-style" && value === "italic") wrappers.add("em");
    if (key === "text-decoration" && value === "underline") wrappers.add("u");
    if (key === "text-decoration" && value === "line-through") wrappers.add("s");
    if (key === "font-family" && value === "monospace") wrappers.add("code");
    if (key === "color" && /^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/.test(value)) color = value;
    if (key === "text-align" && /^(left|right|center)$/.test(value)) align = value;
  }
  let open = "", close = "";
  if (color) {
    open = '<font color="' + color + '">';
    close = "</font>";
  }
  for (const name of wrappers) {
    open += "<" + name + ">";
    close = "</" + name + ">" + close;
  }
  return { open, close, align: align ? ' align="' + align + '"' : "" };
}

export function staticDocument(text) {
  if (text.length > 131072) return null;
  let index = 0, tokens = 0, output = prefix, omitted = "", active = false;
  const stack = [], styles = new Map();
  while (index < text.length) {
    if (++tokens > 2048 || stack.length > 32 || output.length > 524288) return null;
    const start = text.indexOf("<", index);
    if (!omitted) output += escape(text.slice(index, start < 0 ? text.length : start));
    if (start < 0) break;
    const end = text.indexOf(">", start + 1);
    if (end < 0 || end - start > 4096) return null;
    const raw = text.slice(start + 1, end);
    const match = /^(\/?)([a-zA-Z][a-zA-Z0-9]*)(?=[\s/]|$)/.exec(raw);
    const name = match?.[2].toLowerCase();
    const closing = Boolean(match?.[1]);
    if (omitted) {
      if (closing && omitted === name) {
        if (name === "style" && start - index <= 4096) {
          for (const rule of text.slice(index, start).split("}")) {
            const [selector, value, extra] = rule.split("{");
            if (value && value.length <= 256 && extra === undefined && /^\.?[a-zA-Z0-9_-]{1,48}$/.test(selector.trim()))
              styles.set(selector.trim(), value);
          }
        }
        omitted = "";
      }
      index = end + 1;
      continue;
    }
    index = end + 1;
    if (name === "script" || /\bon[a-z]+\s*=|javascript\s*:/i.test(raw)) active = true;
    if (!closing && omit.has(name)) omitted = name;
    if (!tags.has(name)) continue;
    if (closing) {
      if (stack.at(-1)?.name === name) output += stack.pop().close;
      continue;
    }
    if (name === "br" || name === "hr") {
      output += "<" + name + ">";
      continue;
    }
    const inline = /\sstyle\s*=\s*(["'])([^"']{1,512})\1/i.exec(raw)?.[2];
    const group = /\sclass\s*=\s*(["'])([a-zA-Z0-9_-]{1,48})\1/i.exec(raw)?.[2];
    const style = presentation([styles.get(name), group && styles.get("." + group), inline].join(";"));
    output += "<" + name + style.align + ">" + style.open;
    stack.push({ name, close: style.close + "</" + name + ">" });
  }
  while (stack.length) output += stack.pop().close;
  return { html: output + "</body></html>", active };
}
/* END: Inert static document reconstruction */

/* START: Bounded non-animated raster previews */
function dimensions(width, height, type) {
  if (width && height && width <= 4096 && height <= 4096 && width * height <= 4000000)
    return { width, height, type };
  return null;
}

export function raster(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (bytes.length < 33) return null;
  if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a) {
    let data = false, offset = 8;
    for (let i = 0; i < 256 && offset + 12 <= bytes.length; i++) {
      const length = view.getUint32(offset);
      const tag = view.getUint32(offset + 4);
      offset += 12 + length;
      if (offset > bytes.length) return null;
      if (!i) {
        if (tag !== 0x49484452 || length !== 13 || bytes[24] !== 8 || bytes[28] !== 0) return null;
      } else if (tag === 0x49444154) data = true;
      else if (tag === 0x49454e44 && !length && data && offset === bytes.length)
        return dimensions(view.getUint32(16), view.getUint32(20), "image/png");
      else if (![0x504c5445, 0x74524e53, 0x73524742, 0x67414d41, 0x70485973].includes(tag)) return null;
    }
  }
  if (view.getUint16(0) === 0xffd8 && view.getUint16(bytes.length - 2) === 0xffd9) {
    let size = null, offset = 2;
    const parts = [bytes.subarray(0, 2)];
    for (let i = 0; i < 128 && offset + 4 <= bytes.length; i++) {
      const marker = view.getUint16(offset), length = view.getUint16(offset + 2);
      if (length < 2 || offset + 2 + length > bytes.length) return null;
      // Drop application segments and comments, including EXIF thumbnails,
      // orientation and ICC profiles. Decode only the primary baseline scan.
      if ((marker >= 0xffe0 && marker <= 0xffef) || marker === 0xfffe) {
        offset += 2 + length;
        continue;
      }
      if (marker === 0xffc0 && !size && length >= 11 && bytes[offset + 4] === 8) {
        if (![1, 3].includes(bytes[offset + 9]) || length !== 8 + 3 * bytes[offset + 9]) return null;
        size = dimensions(view.getUint16(offset + 7), view.getUint16(offset + 5), "image/jpeg");
        if (!size) return null;
      } else if (marker === 0xffda && size) {
        for (let j = offset + 2 + length; j < bytes.length - 2; j++) {
          if (bytes[j] === 255 && bytes[j + 1] !== 0 && (bytes[j + 1] < 208 || bytes[j + 1] > 215)) return null;
        }
        return { ...size, parts: [...parts, bytes.subarray(offset)] };
      } else if (![0xffdb, 0xffc4, 0xffdd].includes(marker)) return null;
      parts.push(bytes.subarray(offset, offset + 2 + length));
      offset += 2 + length;
    }
  }
  return null;
}
/* END: Bounded non-animated raster previews */
