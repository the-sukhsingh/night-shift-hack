import { DEFAULT_CHUNK_SIZE_BYTES } from "./envelope.js";

export type TransportChannel = "rpc" | "stream";

const VERSION = 1;
const HEADER_FIXED_BYTES = 12;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface DecodedChunk {
  channel: TransportChannel;
  transferId: string;
  seq: number;
  total: number;
  payload: Uint8Array;
}

/**
 * Split a payload into binary chunk frames suitable for WebRTC DataChannels
 * or encrypted WebSocket relay messages.
 */
export function encodeChunks(
  channel: TransportChannel,
  transferId: string,
  payload: Uint8Array,
  maxChunkBytes = DEFAULT_CHUNK_SIZE_BYTES,
): Uint8Array[] {
  const idBytes = textEncoder.encode(transferId);
  if (idBytes.length > 255) {
    throw new Error("transferId exceeds 255 UTF-8 bytes");
  }

  const headerLen = HEADER_FIXED_BYTES + idBytes.length;
  const effectiveMaxPayload = Math.max(256, maxChunkBytes - headerLen);
  const total = Math.max(1, Math.ceil(payload.length / effectiveMaxPayload));
  const channelByte = channel === "rpc" ? 0 : 1;

  const chunks: Uint8Array[] = [];
  for (let seq = 0; seq < total; seq++) {
    const start = seq * effectiveMaxPayload;
    const end = Math.min(payload.length, start + effectiveMaxPayload);
    const slice = payload.subarray(start, end);

    const frame = new Uint8Array(headerLen + slice.length);
    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    frame[0] = VERSION;
    frame[1] = channelByte;
    view.setUint16(2, idBytes.length, false);
    view.setUint32(4, seq, false);
    view.setUint32(8, total, false);
    frame.set(idBytes, HEADER_FIXED_BYTES);
    frame.set(slice, headerLen);
    chunks.push(frame);
  }

  return chunks;
}

/** Decode a single binary chunk frame. */
export function decodeChunk(frame: Uint8Array): DecodedChunk {
  if (frame.length < HEADER_FIXED_BYTES) {
    throw new Error("Chunk frame too small");
  }
  const version = frame[0];
  if (version !== VERSION) {
    throw new Error(`Unsupported chunk version: ${String(version)}`);
  }

  const channelByte = frame[1];
  const channel: TransportChannel = channelByte === 0 ? "rpc" : "stream";
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  const idLen = view.getUint16(2, false);
  const seq = view.getUint32(4, false);
  const total = view.getUint32(8, false);

  const headerLen = HEADER_FIXED_BYTES + idLen;
  if (frame.length < headerLen || total === 0 || seq >= total) {
    throw new Error("Malformed chunk header");
  }

  const transferId = textDecoder.decode(frame.subarray(HEADER_FIXED_BYTES, headerLen));
  const payload = frame.subarray(headerLen);
  return { channel, transferId, seq, total, payload };
}

interface PendingTransfer {
  channel: TransportChannel;
  total: number;
  received: number;
  parts: (Uint8Array | undefined)[];
  updatedAt: number;
}

/** Reassembles multi-chunk binary frames into complete payloads. */
export class ChunkReassembler {
  private readonly pending = new Map<string, PendingTransfer>();

  constructor(private readonly maxTransferAgeMs = 60_000) {}

  /** Push a raw chunk frame; returns the completed payload once all chunks arrive. */
  push(frame: Uint8Array): { channel: TransportChannel; transferId: string; payload: Uint8Array } | null {
    const chunk = decodeChunk(frame);
    if (chunk.total === 1) {
      return {
        channel: chunk.channel,
        transferId: chunk.transferId,
        payload: chunk.payload,
      };
    }

    let entry = this.pending.get(chunk.transferId);
    if (!entry) {
      entry = {
        channel: chunk.channel,
        total: chunk.total,
        received: 0,
        parts: new Array<Uint8Array | undefined>(chunk.total),
        updatedAt: Date.now(),
      };
      this.pending.set(chunk.transferId, entry);
    }

    if (entry.parts[chunk.seq] === undefined) {
      entry.parts[chunk.seq] = chunk.payload;
      entry.received += 1;
    }
    entry.updatedAt = Date.now();

    if (entry.received < entry.total) {
      return null;
    }

    this.pending.delete(chunk.transferId);
    const totalBytes = entry.parts.reduce((sum, p) => sum + (p?.length ?? 0), 0);
    const assembled = new Uint8Array(totalBytes);
    let offset = 0;
    for (const part of entry.parts) {
      if (part) {
        assembled.set(part, offset);
        offset += part.length;
      }
    }

    return {
      channel: entry.channel,
      transferId: chunk.transferId,
      payload: assembled,
    };
  }

  /** Discard stale incomplete transfers. */
  pruneExpired(now = Date.now()): void {
    for (const [id, entry] of this.pending.entries()) {
      if (now - entry.updatedAt > this.maxTransferAgeMs) {
        this.pending.delete(id);
      }
    }
  }
}
