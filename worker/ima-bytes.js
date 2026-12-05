import {sha256} from '@noble/hashes/sha256';
import {bytesToHex} from '@noble/hashes/utils';

export const MAX_BYTES = 200 * 1024 * 1024;

export function textLengthInRange(text, min, max) {
 const units = text.length;
 const least = Math.ceil(units / 2);
 if (units < min || least > max) return false;
 if (least >= min && units <= max) return true;
 // The input is well-formed, so each high surrogate has a low surrogate.
 let count = 0;
 for (let i = 0; i < units; i++) {
  const unit = text.charCodeAt(i);
  if (unit >= 0xd800 && unit <= 0xdbff) i++;
  if (++count > max) return false;
 }
 return count >= min;
}

export class ByteLimitError extends Error {
 constructor() { super('size_limit_exceeded'); }
}

async function readChunks(stream, limit, consume, read = reader => reader.read()) {
 if (!stream?.getReader) throw Error('missing_stream');
 const reader = stream.getReader();
 let size = 0;
 try {
  for (;;) {
   const {done, value} = await read(reader);
   if (done) return size;
   size += value.byteLength;
   if (size > limit) throw new ByteLimitError();
   consume(value);
  }
 } catch (error) {
  void reader.cancel().catch(() => {});
  throw error;
 } finally { reader.releaseLock(); }
}

export async function readJson(stream, limit, read) {
 const decoder = new TextDecoder('utf-8', {fatal: true});
 let text = '';
 await readChunks(stream, limit, chunk => { text += decoder.decode(chunk, {stream: true}); }, read);
 return JSON.parse(text + decoder.decode());
}

export async function scan(stream, {limit = MAX_BYTES, expectedSize, collect = false, text = false} = {}) {
 const hash = sha256.create();
 const head = new Uint8Array(Math.min(65536, limit));
 const parts = [];
 const decoder = text ? new TextDecoder('utf-8', {fatal: true}) : null;
 let headSize = 0;
 const size = await readChunks(stream, limit, chunk => {
  hash.update(chunk);
  const n = Math.min(head.length - headSize, chunk.length);
  if (n) { head.set(chunk.subarray(0, n), headSize); headSize += n; }
  if (collect) parts.push(chunk);
  if (decoder?.decode(chunk, {stream: true}).includes('\u0000')) throw Error('invalid_text_signature');
 });
 if (decoder) decoder.decode();
 if (expectedSize !== undefined && size !== expectedSize) throw Error('size_mismatch');
 return {
  size, sha256: bytesToHex(hash.digest()), head: head.subarray(0, headSize),
  ...(collect ? {bytes: await new Blob(parts).arrayBuffer()} : {}),
 };
}

export function measured(stream, {size, sha256: expectedHash, limit = MAX_BYTES}) {
 const hash = sha256.create();
 const result = {done: false};
 let count = 0;
 result.stream = stream.pipeThrough(new TransformStream({
  transform(chunk, controller) {
   count += chunk.byteLength;
   if (count > size || count > limit) throw new ByteLimitError();
   hash.update(chunk);
   controller.enqueue(chunk);
  },
  flush() {
   const digest = bytesToHex(hash.digest());
   if (count !== size || (expectedHash !== undefined && digest !== expectedHash)) throw Error('blob_changed');
   Object.assign(result, {done: true, size: count, sha256: digest});
  },
 }));
 return result;
}
