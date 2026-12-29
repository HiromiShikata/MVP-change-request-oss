const FORBIDDEN_NAME_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".localdomain",
];

export function assertOutboundHttpsUrl(value: string): URL {
  const url = parseUrl(value);
  if (url.protocol !== "https:") {
    throw new Error("OpenID Connect URL is not https");
  }
  if (url.username !== "" || url.password !== "") {
    throw new Error("OpenID Connect URL contains userinfo");
  }
  if (url.port !== "") {
    throw new Error("OpenID Connect URL uses a non-default port");
  }
  if (isForbiddenHostname(url.hostname)) {
    throw new Error("OpenID Connect URL targets a forbidden host");
  }
  return url;
}

function parseUrl(value: string): URL {
  try {
    return new URL(value);
  } catch {
    throw new Error("OpenID Connect URL is not a valid URL");
  }
}

function isForbiddenHostname(hostname: string): boolean {
  if (hostname.startsWith("[")) {
    const hextets = parseIpv6Hextets(hostname.slice(1, -1));
    return hextets === null || isForbiddenIpv6(hextets);
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
    return isForbiddenIpv4(hostname.split(".").map(Number));
  }
  const name = hostname.endsWith(".") ? hostname.slice(0, -1) : hostname;
  return (
    !name.includes(".") ||
    FORBIDDEN_NAME_SUFFIXES.some((suffix) => name.endsWith(suffix))
  );
}

function isForbiddenIpv4(octets: number[]): boolean {
  const [a = 0, b = 0, c = 0] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isForbiddenIpv6(hextets: number[]): boolean {
  const first = hextets[0] ?? 0;
  const zeros = (from: number, to: number) =>
    hextets.slice(from, to).every((value) => value === 0);
  return (
    zeros(0, 6) ||
    (zeros(0, 5) && hextets[5] === 0xffff) ||
    (first === 0x64 && hextets[1] === 0xff9b && zeros(2, 6)) ||
    first === 0x2002 ||
    (first & 0xfe00) === 0xfc00 ||
    (first & 0xffc0) === 0xfe80 ||
    (first & 0xffc0) === 0xfec0 ||
    (first & 0xff00) === 0xff00 ||
    (first === 0x0100 && zeros(1, 4))
  );
}

function parseIpv6Hextets(text: string): number[] | null {
  const halves = text.split("::");
  if (halves.length > 2) {
    return null;
  }
  const head = groupsOf(halves[0] ?? "");
  const tail = halves.length === 2 ? groupsOf(halves[1] ?? "") : [];
  if (head === null || tail === null) {
    return null;
  }
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) {
    return null;
  }
  const gap = new Array<number>(halves.length === 2 ? missing : 0).fill(0);
  return [...head, ...gap, ...tail];
}

function groupsOf(part: string): number[] | null {
  if (part === "") {
    return [];
  }
  const groups = part.split(":");
  if (!groups.every((group) => /^[0-9a-f]{1,4}$/i.test(group))) {
    return null;
  }
  return groups.map((group) => Number.parseInt(group, 16));
}
