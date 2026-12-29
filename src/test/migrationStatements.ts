const WORD = /[A-Za-z_][A-Za-z0-9_]*/y;

export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let quote: string | null = null;
  let blockDepth = 0;
  let caseDepth = 0;
  let index = 0;
  while (index < sql.length) {
    const char = sql.charAt(index);
    if (quote === null && char === "-" && sql.charAt(index + 1) === "-") {
      const lineEnd = sql.indexOf("\n", index);
      index = lineEnd === -1 ? sql.length : lineEnd + 1;
      continue;
    }
    if (quote === null && char === "/" && sql.charAt(index + 1) === "*") {
      const commentEnd = sql.indexOf("*/", index + 2);
      index = commentEnd === -1 ? sql.length : commentEnd + 2;
      continue;
    }
    if (quote !== null) {
      if (char === quote && sql.charAt(index + 1) === quote) {
        current += char + char;
        index += 2;
        continue;
      }
      if (char === quote) {
        quote = null;
      }
      current += char;
      index += 1;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      quote = char;
      current += char;
      index += 1;
      continue;
    }
    WORD.lastIndex = index;
    const word = WORD.exec(sql);
    if (word !== null) {
      const keyword = word[0].toUpperCase();
      if (keyword === "BEGIN") {
        blockDepth += 1;
      } else if (keyword === "CASE") {
        caseDepth += 1;
      } else if (keyword === "END") {
        if (caseDepth > 0) {
          caseDepth -= 1;
        } else if (blockDepth > 0) {
          blockDepth -= 1;
        }
      }
      current += word[0];
      index += word[0].length;
      continue;
    }
    if (char === ";" && blockDepth === 0 && caseDepth === 0) {
      if (current.trim() !== "") {
        statements.push(current.trim());
      }
      current = "";
    } else {
      current += char;
    }
    index += 1;
  }
  if (current.trim() !== "") {
    statements.push(current.trim());
  }
  return statements;
}
