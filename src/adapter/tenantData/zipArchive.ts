export type ZipStoreEntry = {
  name: string;
  chunks: AsyncIterable<Uint8Array>;
};

type CentralDirectoryRecord = {
  name: Uint8Array;
  crc: number;
  size: number;
  localHeaderOffset: number;
};

const ZIP_VERSION = 20;
const ZIP_UTF8_AND_DATA_DESCRIPTOR_FLAGS = 0x0808;
const ZIP_DOS_DATE_1980_01_01 = 0x0021;
const ZIP_MAX_UINT32 = 0xffffffff;
const ZIP_MAX_ENTRY_COUNT = 0xffff;
const LOCAL_FILE_HEADER_LENGTH = 30;
const DATA_DESCRIPTOR_LENGTH = 16;
const CENTRAL_DIRECTORY_HEADER_LENGTH = 46;
const END_OF_CENTRAL_DIRECTORY_LENGTH = 22;

const encoder = new TextEncoder();

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crcTableEntry(index: number): number {
  const entry = CRC_TABLE[index];
  if (entry === undefined) {
    throw new RangeError("crc table index is out of range");
  }
  return entry;
}

export function crc32Initial(): number {
  return 0xffffffff;
}

export function crc32Update(state: number, bytes: Uint8Array): number {
  let value = state;
  for (const byte of bytes) {
    value = crcTableEntry((value ^ byte) & 0xff) ^ (value >>> 8);
  }
  return value >>> 0;
}

export function crc32Finish(state: number): number {
  return (state ^ 0xffffffff) >>> 0;
}

export function crc32(bytes: Uint8Array): number {
  return crc32Finish(crc32Update(crc32Initial(), bytes));
}

function assertZipRange(value: number, limit: number, what: string): void {
  if (value > limit) {
    throw new RangeError(`zip ${what} exceeds the non-ZIP64 limit`);
  }
}

function localFileHeader(name: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(LOCAL_FILE_HEADER_LENGTH + name.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, ZIP_VERSION, true);
  view.setUint16(6, ZIP_UTF8_AND_DATA_DESCRIPTOR_FLAGS, true);
  view.setUint16(8, 0, true);
  view.setUint16(10, 0, true);
  view.setUint16(12, ZIP_DOS_DATE_1980_01_01, true);
  view.setUint32(14, 0, true);
  view.setUint32(18, 0, true);
  view.setUint32(22, 0, true);
  view.setUint16(26, name.length, true);
  view.setUint16(28, 0, true);
  bytes.set(name, LOCAL_FILE_HEADER_LENGTH);
  return bytes;
}

function dataDescriptor(crc: number, size: number): Uint8Array {
  const bytes = new Uint8Array(DATA_DESCRIPTOR_LENGTH);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x08074b50, true);
  view.setUint32(4, crc, true);
  view.setUint32(8, size, true);
  view.setUint32(12, size, true);
  return bytes;
}

function centralDirectoryHeader(record: CentralDirectoryRecord): Uint8Array {
  const bytes = new Uint8Array(
    CENTRAL_DIRECTORY_HEADER_LENGTH + record.name.length,
  );
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x02014b50, true);
  view.setUint16(4, ZIP_VERSION, true);
  view.setUint16(6, ZIP_VERSION, true);
  view.setUint16(8, ZIP_UTF8_AND_DATA_DESCRIPTOR_FLAGS, true);
  view.setUint16(10, 0, true);
  view.setUint16(12, 0, true);
  view.setUint16(14, ZIP_DOS_DATE_1980_01_01, true);
  view.setUint32(16, record.crc, true);
  view.setUint32(20, record.size, true);
  view.setUint32(24, record.size, true);
  view.setUint16(28, record.name.length, true);
  view.setUint16(30, 0, true);
  view.setUint16(32, 0, true);
  view.setUint16(34, 0, true);
  view.setUint16(36, 0, true);
  view.setUint32(38, 0, true);
  view.setUint32(42, record.localHeaderOffset, true);
  bytes.set(record.name, CENTRAL_DIRECTORY_HEADER_LENGTH);
  return bytes;
}

function endOfCentralDirectory(
  entryCount: number,
  centralDirectorySize: number,
  centralDirectoryOffset: number,
): Uint8Array {
  const bytes = new Uint8Array(END_OF_CENTRAL_DIRECTORY_LENGTH);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(4, 0, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, entryCount, true);
  view.setUint16(10, entryCount, true);
  view.setUint32(12, centralDirectorySize, true);
  view.setUint32(16, centralDirectoryOffset, true);
  view.setUint16(20, 0, true);
  return bytes;
}

async function* zipStoreChunks(
  entries: AsyncIterable<ZipStoreEntry>,
): AsyncGenerator<Uint8Array> {
  const records: CentralDirectoryRecord[] = [];
  let offset = 0;
  for await (const entry of entries) {
    const name = encoder.encode(entry.name);
    const localHeaderOffset = offset;
    assertZipRange(localHeaderOffset, ZIP_MAX_UINT32, "offset");
    const header = localFileHeader(name);
    yield header;
    offset += header.length;
    let state = crc32Initial();
    let size = 0;
    for await (const chunk of entry.chunks) {
      state = crc32Update(state, chunk);
      size += chunk.byteLength;
      assertZipRange(size, ZIP_MAX_UINT32, "entry size");
      yield chunk;
      offset += chunk.byteLength;
    }
    const crc = crc32Finish(state);
    const descriptor = dataDescriptor(crc, size);
    yield descriptor;
    offset += descriptor.length;
    records.push({ name, crc, size, localHeaderOffset });
  }
  assertZipRange(records.length, ZIP_MAX_ENTRY_COUNT, "entry count");
  const centralDirectoryOffset = offset;
  assertZipRange(centralDirectoryOffset, ZIP_MAX_UINT32, "offset");
  let centralDirectorySize = 0;
  for (const record of records) {
    const header = centralDirectoryHeader(record);
    yield header;
    centralDirectorySize += header.length;
  }
  yield endOfCentralDirectory(
    records.length,
    centralDirectorySize,
    centralDirectoryOffset,
  );
}

export function zipStoreStream(
  entries: AsyncIterable<ZipStoreEntry>,
): ReadableStream<Uint8Array> {
  const chunks = zipStoreChunks(entries);
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await chunks.next();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    async cancel() {
      await chunks.return(undefined);
    },
  });
}

export async function* readableStreamChunks(
  stream: ReadableStream<Uint8Array>,
): AsyncGenerator<Uint8Array> {
  const reader = stream.getReader();
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) return;
      yield next.value;
    }
  } finally {
    reader.releaseLock();
  }
}
