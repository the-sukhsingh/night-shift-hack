import { gcm } from "@noble/ciphers/aes";
import { concatBytes, utf8ToBytes } from "./encoding.js";
import type { DerivedSessionKeys } from "./handshake.js";

const HEADER_BYTES = 9; // 1 byte direction + 8 bytes uint64 sequence number
const REPLAY_WINDOW = 64n;

/**
 * Stateful authenticated AEAD cipher for Browcode sessions.
 * Uses directional AES-256-GCM keys, monotonic 64-bit sequence nonces,
 * and a sliding anti-replay window.
 */
export class SessionCipher {
  private readonly sendKey: Uint8Array;
  private readonly recvKey: Uint8Array;
  private readonly sendDir: number;
  private readonly recvDir: number;

  private sendSeq = 0n;
  private highestRecvSeq = -1n;
  private replayBitmap = 0n;

  constructor(keys: DerivedSessionKeys) {
    this.sendKey = keys.sendKey;
    this.recvKey = keys.recvKey;
    this.sendDir = keys.sendDirectionByte;
    this.recvDir = keys.recvDirectionByte;
  }

  /** Encrypt plaintext bytes with optional AAD into `[dir(1B)][seq(8B)][ciphertext+tag]`. */
  encrypt(plaintext: Uint8Array, extraAad?: Uint8Array): Uint8Array {
    const seq = this.sendSeq;
    this.sendSeq += 1n;

    const header = encodeHeader(this.sendDir, seq);
    const nonce = buildNonce(this.sendDir, seq);
    const aad = extraAad ? concatBytes(header, extraAad) : header;

    const ciphertext = gcm(this.sendKey, nonce, aad).encrypt(plaintext);
    return concatBytes(header, ciphertext);
  }

  /** Encrypt a UTF-8 string message. */
  encryptText(text: string, extraAad?: Uint8Array): Uint8Array {
    return this.encrypt(utf8ToBytes(text), extraAad);
  }

  /** Decrypt and authenticate a packet produced by the peer's SessionCipher. */
  decrypt(packet: Uint8Array, extraAad?: Uint8Array): Uint8Array {
    if (packet.length < HEADER_BYTES + 16) {
      throw new Error("Encrypted packet is truncated");
    }

    const header = packet.subarray(0, HEADER_BYTES);
    const dir = header[0];
    if (dir !== this.recvDir) {
      throw new Error(`Unexpected packet direction byte: ${String(dir)}`);
    }

    const seq = decodeSeq(header);
    this.assertNotReplayed(seq);

    const nonce = buildNonce(dir, seq);
    const aad = extraAad ? concatBytes(header, extraAad) : header;
    const ciphertext = packet.subarray(HEADER_BYTES);

    const plaintext = gcm(this.recvKey, nonce, aad).decrypt(ciphertext);
    this.markSeqSeen(seq);
    return plaintext;
  }

  private assertNotReplayed(seq: bigint): void {
    if (seq > this.highestRecvSeq) return;
    const diff = this.highestRecvSeq - seq;
    if (diff >= REPLAY_WINDOW) {
      throw new Error(`Packet sequence ${seq.toString()} outside replay window`);
    }
    const bit = 1n << diff;
    if ((this.replayBitmap & bit) !== 0n) {
      throw new Error(`Replayed packet sequence detected: ${seq.toString()}`);
    }
  }

  private markSeqSeen(seq: bigint): void {
    if (seq > this.highestRecvSeq) {
      const shift = seq - this.highestRecvSeq;
      if (this.highestRecvSeq < 0n) {
        this.replayBitmap = 1n;
      } else if (shift >= REPLAY_WINDOW) {
        this.replayBitmap = 1n;
      } else {
        this.replayBitmap = ((this.replayBitmap << shift) | 1n) & ((1n << REPLAY_WINDOW) - 1n);
      }
      this.highestRecvSeq = seq;
    } else {
      const diff = this.highestRecvSeq - seq;
      this.replayBitmap |= 1n << diff;
    }
  }
}

function encodeHeader(dir: number, seq: bigint): Uint8Array {
  const out = new Uint8Array(HEADER_BYTES);
  out[0] = dir & 0xff;
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setBigUint64(1, seq, false);
  return out;
}

function decodeSeq(header: Uint8Array): bigint {
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  return view.getBigUint64(1, false);
}

function buildNonce(dir: number, seq: bigint): Uint8Array {
  const nonce = new Uint8Array(12);
  nonce[0] = dir & 0xff;
  const view = new DataView(nonce.buffer, nonce.byteOffset, nonce.byteLength);
  view.setBigUint64(4, seq, false);
  return nonce;
}
