import { describe, expect, it } from "vitest";

import { readStoredZip, responseBytes } from "@/test/zipReader";
import { crc32, type ZipStoreEntry, zipStoreStream } from "./zipArchive";

const encoder = new TextEncoder();

async function* chunksOf(...parts: string[]): AsyncGenerator<Uint8Array> {
  for (const part of parts) {
    yield encoder.encode(part);
  }
}

async function archiveOf(entries: ZipStoreEntry[]): Promise<Uint8Array> {
  async function* generate(): AsyncGenerator<ZipStoreEntry> {
    for (const entry of entries) {
      yield entry;
    }
  }
  return responseBytes(zipStoreStream(generate()));
}

describe("crc32", () => {
  it("matches the known check value", () => {
    expect(crc32(encoder.encode("123456789"))).toBe(0xcbf43926);
  });
});

describe("zipStoreStream", () => {
  it.each([
    {
      name: "an archive without entries",
      entries: [] as { name: string; parts: string[] }[],
    },
    {
      name: "entries with ASCII and UTF-8 names",
      entries: [
        { name: "one.txt", parts: ["first"] },
        { name: "tables/日本語.jsonl", parts: ['{"a":1}\n', '{"a":2}\n'] },
      ],
    },
    {
      name: "an entry with no data",
      entries: [{ name: "empty.txt", parts: [] }],
    },
  ])("reads back $name with their data and CRC", async ({ entries }) => {
    const bytes = await archiveOf(
      entries.map((entry) => ({
        name: entry.name,
        chunks: chunksOf(...entry.parts),
      })),
    );
    const read = readStoredZip(bytes);
    expect(read.map((entry) => entry.name)).toEqual(
      entries.map((entry) => entry.name),
    );
    expect(read.map((entry) => new TextDecoder().decode(entry.data))).toEqual(
      entries.map((entry) => entry.parts.join("")),
    );
  });

  it("writes the end record alone for an archive without entries", async () => {
    const bytes = await archiveOf([]);
    expect(bytes.byteLength).toBe(22);
    expect(readStoredZip(bytes)).toEqual([]);
  });

  it("rejects a reader that finds a CRC different from the data", async () => {
    const bytes = await archiveOf([
      { name: "one.txt", chunks: chunksOf("first") },
    ]);
    const corrupted = bytes.slice();
    corrupted[30 + "one.txt".length] ^= 0xff;
    expect(() => readStoredZip(corrupted)).toThrow("crc mismatch: one.txt");
  });

  it("propagates a failure of an entry to the reader of the stream", async () => {
    async function* failing(): AsyncGenerator<Uint8Array> {
      yield encoder.encode("partial");
      throw new Error("source failed");
    }
    async function* generate(): AsyncGenerator<ZipStoreEntry> {
      yield { name: "broken.txt", chunks: failing() };
    }
    await expect(responseBytes(zipStoreStream(generate()))).rejects.toThrow(
      "source failed",
    );
  });
});
