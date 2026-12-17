import { x25519 } from "@noble/curves/ed25519";
import { hmac } from "@noble/hashes/hmac";
import { expand as hkdfExpand, extract as hkdfExtract } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha256";
import {
  concatBytes,
  constantTimeEqual,
  fromBase64Url,
  randomBytes,
  toBase64Url,
  utf8ToBytes,
} from "./encoding.js";

export type PeerRole = "daemon" | "browser";

export interface KeyPair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

export interface DerivedSessionKeys {
  authKey: Uint8Array;
  sendKey: Uint8Array;
  recvKey: Uint8Array;
  sendDirectionByte: number;
  recvDirectionByte: number;
}

export interface PairingBundle {
  roomId: string;
  secret: string;
}

const INFO_AUTH = utf8ToBytes("browcode-v1-auth");
const INFO_DAEMON_TO_BROWSER = utf8ToBytes("browcode-v1-d2b");
const INFO_BROWSER_TO_DAEMON = utf8ToBytes("browcode-v1-b2d");

/** Generate an ephemeral X25519 key pair for session key agreement. */
export function generateX25519KeyPair(): KeyPair {
  const secretKey = x25519.utils.randomPrivateKey();
  const publicKey = x25519.getPublicKey(secretKey);
  return { publicKey, secretKey };
}

/** Generate a 128-bit URL-safe room identifier. */
export function generateRoomId(): string {
  return toBase64Url(randomBytes(16));
}

/** Generate a 256-bit URL-safe pairing secret (never sent to the relay). */
export function generatePairingSecret(): string {
  return toBase64Url(randomBytes(32));
}

/** Format a room ID and secret into a URL fragment payload (`<roomId>.<secret>`). */
export function formatPairingFragment(bundle: PairingBundle): string {
  return `${bundle.roomId}.${bundle.secret}`;
}

/** Parse a URL fragment or pairing string (`#<roomId>.<secret>` or `<roomId>.<secret>`). */
export function parsePairingFragment(input: string): PairingBundle {
  const trimmed = input.trim().replace(/^#/, "");
  const dotIdx = trimmed.indexOf(".");
  if (dotIdx <= 0 || dotIdx === trimmed.length - 1) {
    throw new Error("Invalid pairing token format; expected <roomId>.<secret>");
  }
  const roomId = trimmed.slice(0, dotIdx);
  const secret = trimmed.slice(dotIdx + 1);
  if (!/^[A-Za-z0-9_-]{8,}$/.test(roomId) || !/^[A-Za-z0-9_-]{16,}$/.test(secret)) {
    throw new Error("Invalid pairing token characters or entropy");
  }
  return { roomId, secret };
}

/**
 * Derive directional AES-256-GCM traffic keys and an HMAC authentication key
 * from X25519 ECDH combined with the out-of-band pairing or reconnect secret.
 */
export function deriveSessionKeys(params: {
  mySecretKey: Uint8Array;
  theirPublicKey: Uint8Array;
  sharedSecretToken: string;
  roomId: string;
  role: PeerRole;
}): DerivedSessionKeys {
  const ecdhShared = x25519.getSharedSecret(params.mySecretKey, params.theirPublicKey);
  const ikm = concatBytes(ecdhShared, utf8ToBytes(params.sharedSecretToken));
  const salt = sha256(utf8ToBytes(params.roomId));
  const prk = hkdfExtract(sha256, ikm, salt);

  const authKey = hkdfExpand(sha256, prk, INFO_AUTH, 32);
  const d2bKey = hkdfExpand(sha256, prk, INFO_DAEMON_TO_BROWSER, 32);
  const b2dKey = hkdfExpand(sha256, prk, INFO_BROWSER_TO_DAEMON, 32);

  if (params.role === "daemon") {
    return {
      authKey,
      sendKey: d2bKey,
      recvKey: b2dKey,
      sendDirectionByte: 0x01,
      recvDirectionByte: 0x02,
    };
  }

  return {
    authKey,
    sendKey: b2dKey,
    recvKey: d2bKey,
    sendDirectionByte: 0x02,
    recvDirectionByte: 0x01,
  };
}

function buildTranscript(
  label: "client" | "host",
  roomId: string,
  clientPublicKey: Uint8Array,
  daemonPublicKey: Uint8Array,
): Uint8Array {
  return concatBytes(
    utf8ToBytes(`browcode-v1-proof:${label}:${roomId}:`),
    clientPublicKey,
    daemonPublicKey,
  );
}

/** Compute a pre-ECDH join proof from the shared pairing/reconnect secret. */
export function computeInitialJoinProof(params: {
  sharedSecretToken: string;
  roomId: string;
  clientPublicKey: Uint8Array;
}): string {
  const key = sha256(utf8ToBytes(`browcode-v1-join:${params.roomId}:${params.sharedSecretToken}`));
  return toBase64Url(hmac(sha256, key, params.clientPublicKey));
}

/** Verify a pre-ECDH join proof in constant time. */
export function verifyInitialJoinProof(params: {
  sharedSecretToken: string;
  roomId: string;
  clientPublicKey: Uint8Array;
  proof: string;
}): boolean {
  try {
    const key = sha256(utf8ToBytes(`browcode-v1-join:${params.roomId}:${params.sharedSecretToken}`));
    const expected = hmac(sha256, key, params.clientPublicKey);
    const actual = fromBase64Url(params.proof);
    return constantTimeEqual(expected, actual);
  } catch {
    return false;
  }
}

/** Compute an authenticated channel-binding proof encoded as base64url. */
export function computeAuthProof(params: {
  authKey: Uint8Array;
  label: "client" | "host";
  roomId: string;
  clientPublicKey: Uint8Array;
  daemonPublicKey: Uint8Array;
}): string {
  const msg = buildTranscript(
    params.label,
    params.roomId,
    params.clientPublicKey,
    params.daemonPublicKey,
  );
  return toBase64Url(hmac(sha256, params.authKey, msg));
}

/** Verify an authenticated channel-binding proof in constant time. */
export function verifyAuthProof(params: {
  authKey: Uint8Array;
  label: "client" | "host";
  roomId: string;
  clientPublicKey: Uint8Array;
  daemonPublicKey: Uint8Array;
  proof: string;
}): boolean {
  try {
    const expected = hmac(
      sha256,
      params.authKey,
      buildTranscript(
        params.label,
        params.roomId,
        params.clientPublicKey,
        params.daemonPublicKey,
      ),
    );
    const actual = fromBase64Url(params.proof);
    return constantTimeEqual(expected, actual);
  } catch {
    return false;
  }
}
