import type { IceServer } from "@nightshift/protocol";

export type TransportMode = "webrtc" | "relay";

export type TransportConnectionState =
  | { status: "idle" }
  | { status: "connecting" }
  | { status: "handshaking" }
  | { status: "connected"; mode: TransportMode }
  | { status: "closed"; reason?: string }
  | { status: "error"; error: string };

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: "open", listener: () => void): void;
  addEventListener(type: "close", listener: (ev: { code?: number; reason?: string }) => void): void;
  addEventListener(type: "error", listener: (ev: unknown) => void): void;
  addEventListener(type: "message", listener: (ev: { data: unknown }) => void): void;
}

export interface RtcDataChannelLike {
  readonly label: string;
  readonly readyState: string;
  binaryType: string;
  send(data: Uint8Array | ArrayBuffer): void;
  close(): void;
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
}

export interface RtcPeerConnectionLike {
  createDataChannel(label: string, options?: { ordered?: boolean }): RtcDataChannelLike;
  createOffer(): Promise<{ type: string; sdp?: string }>;
  setLocalDescription(desc: { type: string; sdp?: string }): Promise<void>;
  setRemoteDescription(desc: { type: string; sdp?: string }): Promise<void>;
  addIceCandidate(candidate: {
    candidate: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
  }): Promise<void>;
  close(): void;
  onicecandidate: ((ev: { candidate: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null } | null }) => void) | null;
  onconnectionstatechange: (() => void) | null;
  readonly connectionState?: string;
}

export interface ClientTransportOptions {
  relayUrl: string;
  roomId: string;
  secret: string;
  mode?: "pair" | "reconnect";
  webrtcTimeoutMs?: number;
  rpcTimeoutMs?: number;
  webSocketFactory?: (url: string) => WebSocketLike;
  rtcPeerConnectionFactory?: (iceServers: IceServer[]) => RtcPeerConnectionLike;
}
