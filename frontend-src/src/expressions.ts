/** The key of the expression that shows or hides an item. */
export const VISIBLE_KEY = "visible";

/**
 * A value is an expression when it is a string holding a Jinja delimiter. The same
 * rule is `is_expression` in the backend's `validation.py`; expressions are stored
 * and shown exactly as typed.
 */
export const isExpressionValue = (value: unknown): value is string =>
  typeof value === "string" && (value.includes("{{") || value.includes("{%"));

const DELIMITERS = ["{{", "}}", "{%", "%}"];

const hasDelimiter = (text: string): boolean =>
  DELIMITERS.some((delimiter) => text.includes(delimiter));

/**
 * Whether a template is one `{{ … }}` expression and nothing else. The same rule is
 * `single_expression_body` in the backend's `validation.py`.
 */
export const isSingleExpression = (template: string): boolean => {
  const text = template.trim();
  if (!text.startsWith("{{") || !text.endsWith("}}")) return false;
  return !hasDelimiter(text.slice(2, -2));
};

const BACKSLASH = String.fromCharCode(92);

/**
 * A Jinja string literal: backslashes and single quotes are escaped. So are the braces of a
 * text that looks like a template, because a single expression has none inside.
 */
export const quoted = (text: string): string => {
  const escaped = text
    .replaceAll(BACKSLASH, BACKSLASH + BACKSLASH)
    .replaceAll("'", `${BACKSLASH}'`);
  if (!hasDelimiter(text)) return `'${escaped}'`;
  const plain = escaped
    .replaceAll("{", `${BACKSLASH}x7b`)
    .replaceAll("}", `${BACKSLASH}x7d`);
  return `'${plain}'`;
};

/**
 * The expression a field starts with when the user switches it to expression mode:
 * one that yields its current value, so nothing changes until they edit it.
 */
export const seedExpression = (literal: unknown): string => {
  if (typeof literal === "string") return `{{ ${quoted(literal)} }}`;
  if (typeof literal === "boolean") return `{{ ${literal} }}`;
  if (typeof literal === "number") return `{{ ${literal} }}`;
  return "{{ none }}";
};
