/** Real Browcode source, shown as the plaintext inside the hero's lens (packages/crypto/src/handshake.ts). */
export const HANDSHAKE_SOURCE = `const INFO_AUTH = utf8ToBytes("browcode-v1-auth");
const INFO_DAEMON_TO_BROWSER = utf8ToBytes("browcode-v1-d2b");
const INFO_BROWSER_TO_DAEMON = utf8ToBytes("browcode-v1-b2d");

/** Generate an ephemeral X25519 key pair for session key agreement. */
export function generateX25519KeyPair(): KeyPair {
  const secretKey = x25519.utils.randomPrivateKey();
  const publicKey = x25519.getPublicKey(secretKey);
  return { publicKey, secretKey };
}

/** Generate a 256-bit URL-safe pairing secret (never sent to the relay). */
export function generatePairingSecret(): string {
  return toBase64Url(randomBytes(32));
}

/** Parse a URL fragment or pairing string. */
export function parsePairingFragment(input: string): PairingBundle {
  const trimmed = input.trim().replace(/^#/, "");
  const dotIdx = trimmed.indexOf(".");
  const roomId = trimmed.slice(0, dotIdx);
  const secret = trimmed.slice(dotIdx + 1);
  return { roomId, secret };
}
`;
