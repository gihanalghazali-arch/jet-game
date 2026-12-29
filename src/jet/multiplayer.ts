import {
  sanitizeCallsign,
  sanitizeRoomCode,
  type ClientToServerMessage,
  type ConnectionStatus,
  type NetMapId,
  type NetSkinId,
  type RoomSummary,
  type ServerToClientMessage,
} from './netProtocol';

export interface MultiplayerCallbacks {
  onStatus: (status: ConnectionStatus, error?: string | null) => void;
  onMessage: (msg: ServerToClientMessage) => void;
}

export class JetMultiplayerClient {
  private ws: WebSocket | null = null;
  private callbacks: MultiplayerCallbacks;
  private intended = false;
  private reconnectAttempts = 0;
  private readonly maxReconnectAttempts = 3;
  private reconnectTimer: number | null = null;
  private lastJoin: {
    callsign: string;
    mapId: NetMapId;
    roomCode: string;
    skinId: NetSkinId;
  } | null = null;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  public static async fetchRooms(): Promise<RoomSummary[]> {
    try {
      const res = await fetch('/api/rooms', { cache: 'no-store' });
      if (!res.ok) return [];
      const data = (await res.json()) as { rooms?: RoomSummary[] };
      return Array.isArray(data.rooms) ? data.rooms : [];
    } catch {
      return [];
    }
  }

  public connect(params: {
    callsign: string;
    mapId: NetMapId;
    roomCode: string;
    skinId: NetSkinId;
  }): void {
    this.lastJoin = {
      callsign: sanitizeCallsign(params.callsign),
      mapId: params.mapId,
      roomCode: sanitizeRoomCode(params.roomCode),
      skinId: params.skinId,
    };
    this.intended = true;
    this.reconnectAttempts = 0;
    this.clearReconnectTimer();
    this.openSocket(false);
  }

  private openSocket(isReconnect: boolean): void {
    this.closeSocketOnly();
    this.callbacks.onStatus(isReconnect ? 'reconnecting' : 'connecting', null);

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;

    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      this.callbacks.onStatus('error', 'Unable to open live connection.');
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.reconnectAttempts = 0;
      this.callbacks.onStatus('connected', null);
      if (this.lastJoin) {
        this.send({ type: 'join', ...this.lastJoin });
      }
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      let parsed: ServerToClientMessage;
      try {
        parsed = JSON.parse(String(ev.data)) as ServerToClientMessage;
      } catch {
        return;
      }
      if (parsed.type === 'error') {
        this.callbacks.onStatus('error', parsed.message);
      }
      this.callbacks.onMessage(parsed);
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (!this.intended) {
        this.callbacks.onStatus('offline', null);
        return;
      }
      if (!navigator.onLine) {
        this.callbacks.onStatus('error', 'You appear to be offline. Switch to Offline Solo to keep flying.');
        return;
      }
      if (this.reconnectAttempts < this.maxReconnectAttempts) {
        this.reconnectAttempts++;
        const delay = 1000 * this.reconnectAttempts;
        this.callbacks.onStatus('reconnecting', `Reconnecting (${this.reconnectAttempts}/${this.maxReconnectAttempts})...`);
        this.reconnectTimer = window.setTimeout(() => {
          if (this.intended) this.openSocket(true);
        }, delay);
      } else {
        this.callbacks.onStatus('error', 'Live server unreachable. You can retry or play Offline Solo.');
      }
    };

    ws.onerror = () => {
      // onclose handles retry & error status cleanly
    };
  }

  public send(msg: ClientToServerMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public disconnect(): void {
    this.intended = false;
    this.clearReconnectTimer();
    this.closeSocketOnly();
    this.callbacks.onStatus('offline', null);
  }

  private closeSocketOnly(): void {
    if (!this.ws) return;
    const old = this.ws;
    this.ws = null;
    try {
      old.onopen = null;
      old.onmessage = null;
      old.onclose = null;
      old.onerror = null;
      old.close();
    } catch {
      // ignore
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  public dispose(): void {
    this.disconnect();
  }
}
