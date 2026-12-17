import { describe, expect, it } from "vitest";
import {
  SessionCipher,
  bytesToUtf8,
  computeAuthProof,
  computeInitialJoinProof,
  deriveSessionKeys,
  formatPairingFragment,
  generatePairingSecret,
  generateRoomId,
  generateX25519KeyPair,
  parsePairingFragment,
  utf8ToBytes,
  verifyAuthProof,
  verifyInitialJoinProof,
} from "./index.js";

describe("@nightshift/crypto", () => {
  it("formats and parses pairing fragments", () => {
    const roomId = generateRoomId();
    const secret = generatePairingSecret();
    const fragment = formatPairingFragment({ roomId, secret });

    expect(parsePairingFragment(fragment)).toEqual({ roomId, secret });
    expect(parsePairingFragment(`#${fragment}`)).toEqual({ roomId, secret });
    expect(() => parsePairingFragment("invalid-no-dot")).toThrow();
    expect(() => parsePairingFragment("short.secret")).toThrow();
  });

  it("performs mutual authentication and bidirectional E2EE", () => {
    const roomId = generateRoomId();
    const secret = generatePairingSecret();
    const daemonKeys = generateX25519KeyPair();
    const browserKeys = generateX25519KeyPair();

    const joinProof = computeInitialJoinProof({
      sharedSecretToken: secret,
      roomId,
      clientPublicKey: browserKeys.publicKey,
    });
    expect(
      verifyInitialJoinProof({
        sharedSecretToken: secret,
        roomId,
        clientPublicKey: browserKeys.publicKey,
        proof: joinProof,
      }),
    ).toBe(true);
    expect(
      verifyInitialJoinProof({
        sharedSecretToken: "wrong-secret-1234567890",
        roomId,
        clientPublicKey: browserKeys.publicKey,
        proof: joinProof,
      }),
    ).toBe(false);

    const daemonSession = deriveSessionKeys({
      mySecretKey: daemonKeys.secretKey,
      theirPublicKey: browserKeys.publicKey,
      sharedSecretToken: secret,
      roomId,
      role: "daemon",
    });

    const browserSession = deriveSessionKeys({
      mySecretKey: browserKeys.secretKey,
      theirPublicKey: daemonKeys.publicKey,
      sharedSecretToken: secret,
      roomId,
      role: "browser",
    });

    const clientProof = computeAuthProof({
      authKey: browserSession.authKey,
      label: "client",
      roomId,
      clientPublicKey: browserKeys.publicKey,
      daemonPublicKey: daemonKeys.publicKey,
    });

    expect(
      verifyAuthProof({
        authKey: daemonSession.authKey,
        label: "client",
        roomId,
        clientPublicKey: browserKeys.publicKey,
        daemonPublicKey: daemonKeys.publicKey,
        proof: clientProof,
      }),
    ).toBe(true);

    const hostProof = computeAuthProof({
      authKey: daemonSession.authKey,
      label: "host",
      roomId,
      clientPublicKey: browserKeys.publicKey,
      daemonPublicKey: daemonKeys.publicKey,
    });

    expect(
      verifyAuthProof({
        authKey: browserSession.authKey,
        label: "host",
        roomId,
        clientPublicKey: browserKeys.publicKey,
        daemonPublicKey: daemonKeys.publicKey,
        proof: hostProof,
      }),
    ).toBe(true);

    const daemonCipher = new SessionCipher(daemonSession);
    const browserCipher = new SessionCipher(browserSession);

    const p1 = browserCipher.encryptText("hello daemon");
    expect(bytesToUtf8(daemonCipher.decrypt(p1))).toBe("hello daemon");

    const p2 = daemonCipher.encryptText("hello browser");
    expect(bytesToUtf8(browserCipher.decrypt(p2))).toBe("hello browser");
  });

  it("rejects mismatched pairing secrets and tampered packets", () => {
    const roomId = generateRoomId();
    const daemonKeys = generateX25519KeyPair();
    const browserKeys = generateX25519KeyPair();

    const daemonSession = deriveSessionKeys({
      mySecretKey: daemonKeys.secretKey,
      theirPublicKey: browserKeys.publicKey,
      sharedSecretToken: generatePairingSecret(),
      roomId,
      role: "daemon",
    });

    const attackerSession = deriveSessionKeys({
      mySecretKey: browserKeys.secretKey,
      theirPublicKey: daemonKeys.publicKey,
      sharedSecretToken: generatePairingSecret(),
      roomId,
      role: "browser",
    });

    const badProof = computeAuthProof({
      authKey: attackerSession.authKey,
      label: "client",
      roomId,
      clientPublicKey: browserKeys.publicKey,
      daemonPublicKey: daemonKeys.publicKey,
    });

    expect(
      verifyAuthProof({
        authKey: daemonSession.authKey,
        label: "client",
        roomId,
        clientPublicKey: browserKeys.publicKey,
        daemonPublicKey: daemonKeys.publicKey,
        proof: badProof,
      }),
    ).toBe(false);

    const validPairSession = deriveSessionKeys({
      mySecretKey: browserKeys.secretKey,
      theirPublicKey: daemonKeys.publicKey,
      sharedSecretToken: "shared-secret-token-with-enough-entropy",
      roomId,
      role: "browser",
    });
    const daemonValidSession = deriveSessionKeys({
      mySecretKey: daemonKeys.secretKey,
      theirPublicKey: browserKeys.publicKey,
      sharedSecretToken: "shared-secret-token-with-enough-entropy",
      roomId,
      role: "daemon",
    });

    const bCipher = new SessionCipher(validPairSession);
    const dCipher = new SessionCipher(daemonValidSession);

    const packet = bCipher.encrypt(utf8ToBytes("secret payload"));
    const tampered = new Uint8Array(packet);
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;

    expect(() => dCipher.decrypt(tampered)).toThrow();
  });

  it("enforces anti-replay while allowing out-of-order packets in window", () => {
    const roomId = generateRoomId();
    const secret = generatePairingSecret();
    const dKeys = generateX25519KeyPair();
    const bKeys = generateX25519KeyPair();

    const dCipher = new SessionCipher(
      deriveSessionKeys({
        mySecretKey: dKeys.secretKey,
        theirPublicKey: bKeys.publicKey,
        sharedSecretToken: secret,
        roomId,
        role: "daemon",
      }),
    );
    const bCipher = new SessionCipher(
      deriveSessionKeys({
        mySecretKey: bKeys.secretKey,
        theirPublicKey: dKeys.publicKey,
        sharedSecretToken: secret,
        roomId,
        role: "browser",
      }),
    );

    const pkt0 = bCipher.encryptText("msg-0");
    const pkt1 = bCipher.encryptText("msg-1");
    const pkt2 = bCipher.encryptText("msg-2");

    // Deliver out of order: 2, then 0, then 1
    expect(bytesToUtf8(dCipher.decrypt(pkt2))).toBe("msg-2");
    expect(bytesToUtf8(dCipher.decrypt(pkt0))).toBe("msg-0");
    expect(bytesToUtf8(dCipher.decrypt(pkt1))).toBe("msg-1");

    // Replaying any already-seen packet must fail
    expect(() => dCipher.decrypt(pkt1)).toThrow(/Replayed/);
    expect(() => dCipher.decrypt(pkt0)).toThrow(/Replayed/);
  });
});
