import { randomUUID } from "node:crypto";
import type { IceServer, RelayMessage } from "@nightshift/protocol";
import type WebSocket from "ws";

interface PeerEntry {
  peerId: string;
  socket: WebSocket;
  accepted: boolean;
}

interface RoomState {
  roomId: string;
  daemonSocket: WebSocket;
  daemonPublicKey: string;
  peers: Map<string, PeerEntry>;
  lastActiveAt: number;
}

interface SocketRole {
  role: "daemon" | "browser";
  roomId: string;
  peerId?: string;
}

/**
 * In-memory ephemeral room registry for signaling and encrypted WebSocket relay.
 * Never handles plaintext payloads or pairing secrets.
 */
export class RoomRegistry {
  private readonly rooms = new Map<string, RoomState>();
  private readonly socketRoles = new WeakMap<WebSocket, SocketRole>();

  constructor(
    private readonly defaultIceServers: IceServer[],
    private readonly roomTtlMs: number,
  ) {}

  get roomCount(): number {
    return this.rooms.size;
  }

  /** Register or re-bind a machine daemon room. */
  registerDaemon(roomId: string, daemonPublicKey: string, socket: WebSocket): void {
    const existing = this.rooms.get(roomId);
    if (existing && existing.daemonSocket !== socket) {
      this.send(existing.daemonSocket, {
        type: "ERROR",
        code: "ROOM_REPLACED",
        message: "Another daemon registered this room ID.",
      });
      existing.daemonSocket.close(4001, "Room replaced");
    }

    this.rooms.set(roomId, {
      roomId,
      daemonSocket: socket,
      daemonPublicKey,
      peers: new Map(),
      lastActiveAt: Date.now(),
    });
    this.socketRoles.set(socket, { role: "daemon", roomId });

    this.send(socket, {
      type: "REGISTERED",
      roomId,
      iceServers: this.defaultIceServers,
    });
  }

  /** Forward a browser JOIN request to the room's daemon for cryptographic verification. */
  joinPeer(
    roomId: string,
    clientPublicKey: string,
    clientProof: string,
    mode: "pair" | "reconnect",
    socket: WebSocket,
  ): void {
    const room = this.rooms.get(roomId);
    if (!room) {
      this.send(socket, {
        type: "ERROR",
        code: "ROOM_NOT_FOUND",
        message: "Pairing room does not exist or has expired.",
      });
      return;
    }

    room.lastActiveAt = Date.now();
    const peerId = randomUUID();
    room.peers.set(peerId, { peerId, socket, accepted: false });
    this.socketRoles.set(socket, { role: "browser", roomId, peerId });

    this.send(room.daemonSocket, {
      type: "PEER_JOIN",
      peerId,
      clientPublicKey,
      clientProof,
      mode,
    });
  }

  /** Handle daemon's PEER_ACCEPT and forward daemon identity + ICE servers to the peer. */
  acceptPeer(
    sender: WebSocket,
    msg: Extract<RelayMessage, { type: "PEER_ACCEPT" }>,
  ): void {
    const meta = this.socketRoles.get(sender);
    if (!meta || meta.role !== "daemon" || meta.roomId !== msg.roomId) {
      this.sendError(sender, "UNAUTHORIZED", "Only the room daemon may accept peers.");
      return;
    }

    const room = this.rooms.get(msg.roomId);
    const peer = room?.peers.get(msg.peerId);
    if (!room || !peer) return;

    peer.accepted = true;
    room.lastActiveAt = Date.now();
    this.send(peer.socket, {
      type: "PEER_ACCEPT",
      roomId: msg.roomId,
      peerId: msg.peerId,
      daemonPublicKey: msg.daemonPublicKey,
      hostProof: msg.hostProof,
      iceServers: msg.iceServers.length > 0 ? msg.iceServers : this.defaultIceServers,
    });
  }

  /** Handle daemon's PEER_REJECT and disconnect the rejected peer. */
  rejectPeer(
    sender: WebSocket,
    msg: Extract<RelayMessage, { type: "PEER_REJECT" }>,
  ): void {
    const meta = this.socketRoles.get(sender);
    if (!meta || meta.role !== "daemon" || meta.roomId !== msg.roomId) return;

    const room = this.rooms.get(msg.roomId);
    const peer = room?.peers.get(msg.peerId);
    if (!room || !peer) return;

    this.send(peer.socket, msg);
    room.peers.delete(msg.peerId);
    peer.socket.close(4003, msg.reason);
  }

  /** Forward opaque SIGNAL_ENC or RELAY_ENC messages between daemon and an accepted peer. */
  forwardOpaque(
    sender: WebSocket,
    msg: Extract<RelayMessage, { type: "SIGNAL_ENC" | "RELAY_ENC" }>,
  ): void {
    const meta = this.socketRoles.get(sender);
    if (!meta || meta.roomId !== msg.roomId) {
      this.sendError(sender, "UNAUTHORIZED", "Sender is not a member of this room.");
      return;
    }

    const room = this.rooms.get(msg.roomId);
    if (!room) {
      this.sendError(sender, "ROOM_NOT_FOUND", "Room not found.");
      return;
    }

    room.lastActiveAt = Date.now();
    if (meta.role === "daemon") {
      const peer = room.peers.get(msg.peerId);
      if (!peer || !peer.accepted) return;
      this.send(peer.socket, msg);
      return;
    }

    const peer = meta.peerId ? room.peers.get(meta.peerId) : undefined;
    if (!peer || !peer.accepted || meta.peerId !== msg.peerId) {
      this.sendError(sender, "PEER_NOT_ACCEPTED", "Peer must be accepted before signaling.");
      return;
    }

    this.send(room.daemonSocket, msg);
  }

  /** Clean up room or peer registrations when a WebSocket closes. */
  handleDisconnect(socket: WebSocket): void {
    const meta = this.socketRoles.get(socket);
    if (!meta) return;
    this.socketRoles.delete(socket);

    const room = this.rooms.get(meta.roomId);
    if (!room) return;

    if (meta.role === "daemon" && room.daemonSocket === socket) {
      for (const peer of room.peers.values()) {
        this.send(peer.socket, {
          type: "PEER_DISCONNECTED",
          roomId: room.roomId,
          peerId: peer.peerId,
        });
        peer.socket.close(1001, "Daemon disconnected");
      }
      this.rooms.delete(meta.roomId);
      return;
    }

    if (meta.role === "browser" && meta.peerId) {
      if (room.peers.delete(meta.peerId)) {
        this.send(room.daemonSocket, {
          type: "PEER_DISCONNECTED",
          roomId: room.roomId,
          peerId: meta.peerId,
        });
      }
    }
  }

  /** Evict rooms that have exceeded the idle TTL. */
  cleanupExpired(now = Date.now()): number {
    let removed = 0;
    for (const [roomId, room] of this.rooms.entries()) {
      if (now - room.lastActiveAt > this.roomTtlMs) {
        for (const peer of room.peers.values()) {
          peer.socket.close(4008, "Room expired");
        }
        room.daemonSocket.close(4008, "Room expired");
        this.rooms.delete(roomId);
        removed += 1;
      }
    }
    return removed;
  }

  sendError(socket: WebSocket, code: string, message: string): void {
    this.send(socket, { type: "ERROR", code, message });
  }

  private send(socket: WebSocket, message: RelayMessage): void {
    if (socket.readyState === socket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }
}
