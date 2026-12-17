import { bytesToUtf8, utf8ToBytes } from "@nightshift/crypto";
import {
  EventTopicSchemas,
  RpcMethodSchemas,
  WireJsonEnvelopeSchema,
  type EventPayload,
  type EventTopic,
  type RpcMethod,
  type RpcParams,
  type RpcResult,
} from "@nightshift/protocol";

export class RemoteRpcError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "RemoteRpcError";
  }
}

interface PendingRequest {
  method: RpcMethod;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Typed JSON-RPC and event dispatcher layered over Browcode's encrypted transport.
 */
export class RpcClient {
  private readonly pending = new Map<string, PendingRequest>();
  private readonly listeners = new Map<string, Set<(payload: unknown) => void>>();
  private seq = 0;

  constructor(
    private readonly sendEnvelopeBytes: (bytes: Uint8Array) => void,
    private readonly defaultTimeoutMs = 30_000,
  ) {}

  /** Invoke a typed RPC method on the remote machine daemon. */
  call<M extends RpcMethod>(
    method: M,
    params: RpcParams<M>,
    timeoutMs = this.defaultTimeoutMs,
  ): Promise<RpcResult<M>> {
    const schema = RpcMethodSchemas[method];
    const parsedParams = schema.params.parse(params);
    const id = `req_${++this.seq}_${Math.random().toString(36).slice(2, 8)}`;

    const payload = JSON.stringify({
      kind: "req",
      id,
      method,
      params: parsedParams,
    });

    return new Promise<RpcResult<M>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new RemoteRpcError("TIMEOUT", `RPC call ${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, {
        method,
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });

      try {
        this.sendEnvelopeBytes(utf8ToBytes(payload));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  /** Subscribe to a typed server event topic; returns an unsubscribe function. */
  onEvent<T extends EventTopic>(
    topic: T,
    listener: (payload: EventPayload<T>) => void,
  ): () => void {
    let set = this.listeners.get(topic);
    if (!set) {
      set = new Set();
      this.listeners.set(topic, set);
    }
    const wrapped = listener as (payload: unknown) => void;
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
    };
  }

  /** Process a decrypted UTF-8 JSON envelope received from the daemon. */
  handleIncomingBytes(bytes: Uint8Array): void {
    const raw = JSON.parse(bytesToUtf8(bytes)) as unknown;
    const envelope = WireJsonEnvelopeSchema.parse(raw);

    if (envelope.kind === "res") {
      const pending = this.pending.get(envelope.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(envelope.id);

      if (!envelope.ok) {
        pending.reject(
          new RemoteRpcError(envelope.error.code, envelope.error.message, envelope.error.details),
        );
        return;
      }

      // A result that does not match the schema must reject the call; throwing here would leave
      // the caller waiting forever, since the pending entry is already gone.
      const resultSchema = RpcMethodSchemas[pending.method].result;
      const checked = resultSchema.safeParse(envelope.result);
      if (checked.success) {
        pending.resolve(checked.data);
      } else {
        pending.reject(
          new RemoteRpcError(
            "BAD_RESULT",
            `The daemon sent an unexpected result for ${pending.method}. The daemon is running an older build: rebuild it (pnpm --filter browcode build) and restart it.`,
            checked.error.issues.slice(0, 5),
          ),
        );
      }
      return;
    }

    if (envelope.kind === "evt") {
      const set = this.listeners.get(envelope.topic);
      if (!set || set.size === 0) return;

      const topicSchema = EventTopicSchemas[envelope.topic as EventTopic];
      const parsed = topicSchema ? topicSchema.parse(envelope.payload) : envelope.payload;
      for (const listener of set) {
        listener(parsed);
      }
    }
  }

  /** Reject all in-flight RPC calls when the transport closes or resets. */
  rejectAll(reason: string): void {
    for (const [id, pending] of this.pending.entries()) {
      clearTimeout(pending.timer);
      this.pending.delete(id);
      pending.reject(new RemoteRpcError("TRANSPORT_CLOSED", reason));
    }
  }
}
