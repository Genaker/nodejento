// Records in Redis are compressed the way Next.js cache handlers commonly do it: Brotli, quality 4, from 16 KB.
const { promisify } = require('node:util');
const zlib = require('node:zlib');

const compress = promisify(zlib.brotliCompress);
const decompress = promisify(zlib.brotliDecompress);
const FROM_BYTES = 16 * 1024;
// JSON never starts with it.
const MARK = Buffer.from('br:');

/** Text => what is stored: the text, or the mark and Brotli when that is smaller. */
async function pack(text, enabled = true) {
  const plain = Buffer.from(text);
  if (!enabled || plain.length < FROM_BYTES) return plain;
  const { BROTLI_PARAM_QUALITY, BROTLI_PARAM_SIZE_HINT } = zlib.constants;
  const packed = await compress(plain, { params: { [BROTLI_PARAM_QUALITY]: 4, [BROTLI_PARAM_SIZE_HINT]: plain.length } });
  return packed.length + MARK.length < plain.length ? Buffer.concat([MARK, packed]) : plain;
}

/** What is stored => text. Reads both kinds, whatever the setting is now. */
async function unpack(stored) {
  return String(stored.subarray(0, MARK.length).equals(MARK) ? await decompress(stored.subarray(MARK.length)) : stored);
}

module.exports = { pack, unpack };
