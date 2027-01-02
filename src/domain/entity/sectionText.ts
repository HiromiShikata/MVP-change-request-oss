type BoundaryKind = "paragraph" | "line" | "sentence" | "word";

type Boundary = { position: number; kind: BoundaryKind };
type ProtectedRange = { start: number; end: number; fenced: boolean };
const boundaryKinds: BoundaryKind[] = ["paragraph", "line", "sentence", "word"];

function normalizeText(text: string): string {
  const normalized = text.replace(/\r\n?/gu, "\n");
  const withoutLeadingBlankLines = normalized.replace(/^(?:[ \t]*\n)+/u, "");
  const withoutTrailingBlankLines = withoutLeadingBlankLines.replace(
    /(?:\n[ \t]*)+$/u,
    "",
  );
  return /^\s*$/u.test(withoutTrailingBlankLines)
    ? ""
    : withoutTrailingBlankLines;
}

function protectedRanges(text: string): ProtectedRange[] {
  const ranges: ProtectedRange[] = [];
  let lineStart = 0;
  let fencedStart: number | null = null;
  while (lineStart <= text.length) {
    const lineBreak = text.indexOf("\n", lineStart);
    const lineEnd = lineBreak === -1 ? text.length : lineBreak;
    if (/^[ \t]*```/u.test(text.slice(lineStart, lineEnd))) {
      if (fencedStart === null) fencedStart = lineStart;
      else {
        ranges.push({ start: fencedStart, end: lineEnd, fenced: true });
        fencedStart = null;
      }
    }
    if (lineBreak === -1) break;
    lineStart = lineBreak + 1;
  }
  if (fencedStart !== null)
    ranges.push({ start: fencedStart, end: text.length, fenced: true });

  let rangeIndex = 0;
  let position = 0;
  while (position < text.length) {
    while (
      rangeIndex < ranges.length &&
      position >= (ranges[rangeIndex]?.end ?? Number.POSITIVE_INFINITY)
    )
      rangeIndex += 1;
    const fenced = ranges[rangeIndex];
    if (fenced && position >= fenced.start && position < fenced.end) {
      position = fenced.end;
      continue;
    }
    if (text[position] !== "`") {
      position += 1;
      continue;
    }
    const end = text.indexOf("`", position + 1);
    if (end === -1 || text.slice(position + 1, end).includes("\n")) {
      position += 1;
      continue;
    }
    ranges.push({ start: position, end: end + 1, fenced: false });
    position = end + 1;
  }
  return ranges.sort((left, right) => left.start - right.start);
}

function insideRange(
  ranges: ProtectedRange[],
  position: number,
  rangeIndex: number,
): { range: ProtectedRange | null; index: number } {
  let index = rangeIndex;
  while (index < ranges.length && position >= (ranges[index]?.end ?? 0))
    index += 1;
  const range = ranges[index];
  return {
    range:
      range && position >= range.start && position < range.end ? range : null,
    index,
  };
}

function boundaries(
  text: string,
  start: number,
  limit: number,
  ranges: ProtectedRange[],
  segmenter: Intl.Segmenter,
  initialRangeIndex: number,
): { boundaries: Boundary[]; rangeIndex: number } {
  const result: Boundary[] = [];
  const window = text.slice(start, limit + 1);
  let rangeIndex = initialRangeIndex;
  const isProtected = (position: number) => {
    const found = insideRange(ranges, position, rangeIndex);
    rangeIndex = found.index;
    return found.range;
  };
  for (const segment of segmenter.segment(window)) {
    const position = start + segment.index;
    if (
      position > start &&
      position <= limit &&
      /[\u3040-\u30ff\u3400-\u9fff]/u.test(text[position - 1] ?? "") &&
      /[\u3040-\u30ff\u3400-\u9fff]/u.test(text[position] ?? "") &&
      !isProtected(position - 1) &&
      !isProtected(position)
    )
      result.push({ position, kind: "word" });
  }
  rangeIndex = initialRangeIndex;
  for (
    let position = start;
    position <= limit && position < text.length;
    position += 1
  ) {
    const range = isProtected(position);
    const character = text[position];
    if (range) {
      if (!range.fenced || character !== "\n") continue;
    }
    if (character === "\n") {
      let next = position + 1;
      while (text[next] === " " || text[next] === "\t") next += 1;
      result.push({
        position,
        kind: text[next] === "\n" ? "paragraph" : "line",
      });
      continue;
    }
    if (range) continue;
    if (/\s/u.test(character ?? "")) {
      result.push({ position, kind: "word" });
      continue;
    }
    if (/[。！？]/u.test(character ?? "")) {
      result.push({ position: position + 1, kind: "sentence" });
      continue;
    }
    if (/[.!?]/u.test(character ?? "") && /\s/u.test(text[position + 1] ?? ""))
      result.push({ position: position + 1, kind: "sentence" });
  }
  return { boundaries: result, rangeIndex };
}

function nextTokenEnd(
  start: number,
  text: string,
  ranges: ProtectedRange[],
  rangeIndex: number,
): number {
  const found = insideRange(ranges, start, rangeIndex).range;
  if (found) {
    if (!found.fenced) return found.end;
    const lineEnd = text.indexOf("\n", start);
    return lineEnd === -1 || lineEnd > found.end ? found.end : lineEnd;
  }
  let end = start;
  while (end < text.length && !/\s/u.test(text[end] ?? "")) end += 1;
  return end;
}

function nextStart(position: number, kind: BoundaryKind | null, text: string) {
  let start = position;
  if (kind === "line" || kind === "paragraph") {
    while (text[start] === "\n") start += 1;
  } else {
    while (/\s/u.test(text[start] ?? "")) start += 1;
  }
  return start;
}

function splitNormalizedText(
  text: string,
  maximumCharacters: number,
): string[] {
  if (text.length <= maximumCharacters) return [text];
  const ranges = protectedRanges(text);
  const segmenter = new Intl.Segmenter("ja", { granularity: "word" });
  const pieces: string[] = [];
  let start = 0;
  let rangeIndex = 0;
  while (start < text.length) {
    const limit = Math.min(start + maximumCharacters, text.length);
    if (limit === text.length) {
      pieces.push(text.slice(start));
      break;
    }
    const boundaryResult = boundaries(
      text,
      start,
      limit,
      ranges,
      segmenter,
      rangeIndex,
    );
    const candidates = boundaryResult.boundaries;
    rangeIndex = boundaryResult.rangeIndex;
    const shortFencedRanges = ranges.filter(
      (range) =>
        range.fenced &&
        range.end - range.start <= maximumCharacters &&
        range.start < limit &&
        range.end > start,
    );
    const selectableCandidates = candidates.filter(
      (candidate) =>
        !shortFencedRanges.some(
          (range) =>
            candidate.position >= range.start && candidate.position < range.end,
        ),
    );
    const minimum = start + maximumCharacters / 2;
    let selected: Boundary | null = null;
    for (const kind of boundaryKinds) {
      for (
        let index = selectableCandidates.length - 1;
        index >= 0;
        index -= 1
      ) {
        const candidate = selectableCandidates[index];
        if (candidate?.kind !== kind) continue;
        if (candidate.position >= minimum) {
          selected = candidate;
          break;
        }
      }
      if (selected) break;
    }
    selected ??= selectableCandidates.at(-1) ?? null;
    const startRangeResult = insideRange(ranges, start, 0);
    const startRange = startRangeResult.range;
    const tokenEnd = nextTokenEnd(start, text, ranges, startRangeResult.index);
    const end =
      startRange && startRange.end - start <= maximumCharacters
        ? startRange.end
        : Math.min(selected?.position ?? tokenEnd, limit);
    const piece = text.slice(start, end).replace(/[ \t]+$/u, "");
    if (piece) pieces.push(piece);
    start = nextStart(end, selected?.kind ?? null, text);
  }
  return pieces;
}

export function sectionTextSplit(
  text: string,
  maximumCharacters: number,
): string[] {
  if (!Number.isFinite(maximumCharacters) || maximumCharacters <= 0)
    throw new RangeError("maximumCharacters must be positive");
  const normalized = normalizeText(text);
  return normalized
    ? splitNormalizedText(normalized, Math.floor(maximumCharacters))
    : [];
}

export function sectionTextExcerpt(
  text: string,
  maximumCharacters: number,
): string {
  return sectionTextSplit(text, maximumCharacters)[0] ?? "";
}

function hasFencedLine(
  body: string,
  quote: string,
  normalize: (text: string) => string,
): boolean {
  let fenced = false;
  for (const line of body.split(/\r\n|[\r\n]/u)) {
    const trimmed = line.trim();
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      fenced = !fenced;
    } else if (fenced && normalize(line) === quote) {
      return true;
    }
  }
  return false;
}

export function isCitableQuote(sectionBody: string, quote: string): boolean {
  const normalize = (text: string) => text.replace(/\s+/gu, " ").trim();
  const normalizedQuote = normalize(quote);
  if (!normalizedQuote) return false;
  if (normalizedQuote.startsWith("#"))
    return hasFencedLine(sectionBody, normalizedQuote, normalize);
  if (normalizedQuote.length >= 15)
    return normalize(sectionBody).includes(normalizedQuote);
  return sectionBody.split(/\r\n|[\r\n]/u).some((line) => {
    if (normalize(line) === normalizedQuote) return true;
    return line
      .split(/(?<=[。！？!?])|(?<=\.)(?=\s|$)/u)
      .some((sentence) => normalize(sentence) === normalizedQuote);
  });
}
