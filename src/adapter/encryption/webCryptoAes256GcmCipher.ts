const NONCE_BYTE_LENGTH = 12;
const TAG_BIT_LENGTH = 128;
const MINIMUM_CIPHERTEXT_BYTE_LENGTH = TAG_BIT_LENGTH / 8;
const KEY_BYTE_LENGTH = 32;
const KEY_VERSION_PATTERN = /^[A-Za-z0-9_-]+$/;

export type WebCryptoAes256GcmCipherOptions = {
  activeKeyVersion: string;
  keysBase64ByVersion: Readonly<Record<string, string>>;
};

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function base64UrlToBytes(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) {
    throw new Error("sealed value is malformed");
  }
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new Error("sealed value is malformed");
  }
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function keyVersionRequire(keyVersion: string): void {
  if (!KEY_VERSION_PATTERN.test(keyVersion)) {
    throw new Error(
      "encryption key version must use only letters, digits, - and _",
    );
  }
}

function keyBytesFromBase64(keyBase64: string): Uint8Array {
  const bytes = Uint8Array.from(atob(keyBase64), (character) =>
    character.charCodeAt(0),
  );
  if (bytes.byteLength !== KEY_BYTE_LENGTH) {
    throw new Error("encryption key must be 32 bytes encoded as base64");
  }
  return bytes;
}

export class WebCryptoAes256GcmCipher {
  private readonly activeKeyVersion: string;
  private readonly keyBytesByVersion: ReadonlyMap<string, Uint8Array>;

  constructor(options: WebCryptoAes256GcmCipherOptions) {
    keyVersionRequire(options.activeKeyVersion);
    const keyBytesByVersion = new Map<string, Uint8Array>();
    for (const [keyVersion, keyBase64] of Object.entries(
      options.keysBase64ByVersion,
    )) {
      keyVersionRequire(keyVersion);
      keyBytesByVersion.set(keyVersion, keyBytesFromBase64(keyBase64));
    }
    if (!keyBytesByVersion.has(options.activeKeyVersion)) {
      throw new Error("the active encryption key version has no key");
    }
    this.activeKeyVersion = options.activeKeyVersion;
    this.keyBytesByVersion = keyBytesByVersion;
  }

  async seal(plaintext: string): Promise<string> {
    const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTE_LENGTH));
    const key = await this.importKey(this.activeKeyVersion);
    const ciphertext = new Uint8Array(
      await crypto.subtle.encrypt(
        {
          name: "AES-GCM",
          iv: nonce,
          additionalData: new TextEncoder().encode(this.activeKeyVersion),
          tagLength: TAG_BIT_LENGTH,
        },
        key,
        new TextEncoder().encode(plaintext),
      ),
    );
    return [
      this.activeKeyVersion,
      bytesToBase64Url(nonce),
      bytesToBase64Url(ciphertext),
    ].join(".");
  }

  async open(sealed: string): Promise<string> {
    const parts = sealed.split(".");
    if (parts.length !== 3) {
      throw new Error("sealed value is malformed");
    }
    const [keyVersion, nonceText, ciphertextText] = parts as [
      string,
      string,
      string,
    ];
    if (!KEY_VERSION_PATTERN.test(keyVersion)) {
      throw new Error("sealed value is malformed");
    }
    const nonce = base64UrlToBytes(nonceText);
    const ciphertext = base64UrlToBytes(ciphertextText);
    if (
      nonce.byteLength !== NONCE_BYTE_LENGTH ||
      ciphertext.byteLength < MINIMUM_CIPHERTEXT_BYTE_LENGTH
    ) {
      throw new Error("sealed value is malformed");
    }
    const key = await this.importKey(keyVersion);
    try {
      const plaintext = await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: nonce,
          additionalData: new TextEncoder().encode(keyVersion),
          tagLength: TAG_BIT_LENGTH,
        },
        key,
        ciphertext,
      );
      return new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
    } catch {
      throw new Error("sealed value could not be opened");
    }
  }

  private async importKey(keyVersion: string): Promise<CryptoKey> {
    const keyBytes = this.keyBytesByVersion.get(keyVersion);
    if (!keyBytes) {
      throw new Error("sealed value uses an unknown encryption key version");
    }
    return crypto.subtle.importKey(
      "raw",
      keyBytes,
      { name: "AES-GCM" },
      false,
      ["encrypt", "decrypt"],
    );
  }
}
