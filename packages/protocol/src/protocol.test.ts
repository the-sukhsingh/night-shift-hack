import { describe, expect, it } from "vitest";
import {
  ChunkReassembler,
  EncryptedSignalPayloadSchema,
  RelayMessageSchema,
  RpcMethodSchemas,
  WireJsonEnvelopeSchema,
  encodeChunks,
} from "./index.js";

describe("@nightshift/protocol", () => {
  it("validates signaling relay messages and rejects malformed ones", () => {
    const valid = RelayMessageSchema.parse({
      type: "REGISTER",
      roomId: "room_12345678",
      daemonPublicKey: "pk_daemon_1234567890",
    });
    expect(valid.type).toBe("REGISTER");

    expect(() =>
      RelayMessageSchema.parse({
        type: "REGISTER",
        roomId: "bad",
        daemonPublicKey: "short",
      }),
    ).toThrow();
  });

  it("validates encrypted signal payloads and RPC envelopes", () => {
    const sdp = EncryptedSignalPayloadSchema.parse({
      kind: "sdp",
      sdpType: "offer",
      sdp: "v=0...",
    });
    expect(sdp.kind).toBe("sdp");

    const env = WireJsonEnvelopeSchema.parse({
      kind: "req",
      id: "req-1",
      method: "fs.readFile",
      params: { path: "src/index.ts" },
    });
    expect(env.kind).toBe("req");

    const parsedParams = RpcMethodSchemas["fs.readFile"].params.parse({
      path: "src/index.ts",
    });
    expect(parsedParams.encoding).toBe("utf8");
  });

  it("validates agent prompt send parameters with context attachments", () => {
    const params = RpcMethodSchemas["agent.prompt.send"].params.parse({
      sessionId: "sess-1",
      text: "Refactor this component",
      attachments: [
        { kind: "file", path: "apps/web/src/App.tsx" },
        {
          kind: "selection",
          path: "apps/web/src/App.tsx",
          startLine: 10,
          endLine: 25,
          text: "const x = 1;",
        },
      ],
    });
    expect(params.adapterId).toBe("opencode");
    expect(params.attachments).toHaveLength(2);
  });

  it("chunks and reassembles large payloads out of order", () => {
    const payload = new Uint8Array(40_000);
    for (let i = 0; i < payload.length; i++) {
      payload[i] = i % 251;
    }

    const chunks = encodeChunks("rpc", "xfer-1", payload, 1024);
    expect(chunks.length).toBeGreaterThan(30);

    const reassembler = new ChunkReassembler();
    const reversed = [...chunks].reverse();
    let result: ReturnType<ChunkReassembler["push"]> = null;
    for (const c of reversed) {
      result = reassembler.push(c);
    }

    expect(result).not.toBeNull();
    expect(result?.channel).toBe("rpc");
    expect(result?.transferId).toBe("xfer-1");
    expect(result?.payload).toEqual(payload);
  });
});
