/* Packs files into an uncompressed ZIP, so folders can be downloaded in one go. */
const Zip = (() => {
  const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  function crc32(parts) {
    let c = 0xffffffff;
    for (const part of parts) for (let i = 0; i < part.length; i++) c = TABLE[(c ^ part[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function record(fields) {
    const out = new DataView(new ArrayBuffer(fields.reduce((sum, [bytes]) => sum + bytes, 0)));
    let at = 0;
    for (const [bytes, value] of fields) {
      if (bytes === 2) out.setUint16(at, value, true); else out.setUint32(at, value, true);
      at += bytes;
    }
    return new Uint8Array(out.buffer);
  }
  const DATE = 0x21; // 1 January 1980, the earliest a ZIP allows

  return function pack(files) {
    const body = [], directory = [];
    let offset = 0, directorySize = 0;
    for (const { path, parts } of files) {
      const name = new TextEncoder().encode(path);
      const size = parts.reduce((sum, p) => sum + p.length, 0);
      const shared = [[2, 20], [2, 0x0800], [2, 0], [2, 0], [2, DATE], [4, crc32(parts)], [4, size], [4, size], [2, name.length], [2, 0]];
      const local = record([[4, 0x04034b50], ...shared]);
      const entry = record([[4, 0x02014b50], [2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]);
      body.push(local, name, ...parts);
      directory.push(entry, name);
      offset += local.length + name.length + size;
      directorySize += entry.length + name.length;
    }
    const end = record([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, directorySize], [4, offset], [2, 0]]);
    return new Blob([...body, ...directory, end], { type: "application/zip" });
  };
})();
