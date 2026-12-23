import type { Command, ServerMsg } from "@/game/shared/types";

export type NetStatus = "connecting" | "connected" | "reconnecting" | "lost";

/** Whatever feeds the engine snapshots: the dedicated server or a match running in this tab. */
export interface Connection {
  ping: number;
  readonly offline?: boolean;
  send(cmd: Command): void;
  chat(text: string): void;
  flush(): void;
  close(): void;
}

/** Server-Sent Events downstream plus batched POSTs upstream. */
export class GameConnection implements Connection {
  ping = 0;
  private source: EventSource;
  private queue: Command[] = [];
  private chats: string[] = [];
  private inFlight = false;
  private lastSent = 0;
  private closed = false;
  private timer: ReturnType<typeof setInterval>;
  private readonly onPageHide = () => this.sendLeave();

  constructor(
    private readonly session: string,
    onMessage: (msg: ServerMsg) => void,
    private readonly onStatus: (status: NetStatus) => void,
  ) {
    this.source = new EventSource(`/api/game/stream?s=${session}`);
    this.source.onopen = () => onStatus("connected");
    this.source.onmessage = (e) => onMessage(JSON.parse(e.data) as ServerMsg);
    this.source.onerror = () => {
      if (this.closed) return;
      onStatus(this.source.readyState === EventSource.CLOSED ? "lost" : "reconnecting");
    };
    this.timer = setInterval(() => void this.flush(), 33);
    window.addEventListener("pagehide", this.onPageHide);
  }

  send(cmd: Command) {
    this.queue.push(cmd);
    if (this.queue.length > 60) this.queue.splice(0, this.queue.length - 60);
  }

  chat(text: string) {
    this.chats.push(text);
    void this.flush();
  }

  /** Only one request is in flight at a time so commands arrive in order. */
  async flush() {
    if (this.closed || this.inFlight) return;
    const now = performance.now();
    if (!this.queue.length && !this.chats.length && now - this.lastSent < 1000) return;
    this.inFlight = true;
    this.lastSent = now;
    const batch = this.queue.splice(0, 60);
    const chat = this.chats.shift();
    try {
      const res = await fetch("/api/game/input", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ s: this.session, c: batch, p: Math.round(this.ping), chat }),
        signal: AbortSignal.timeout(5000),
      });
      if (res.status === 410) this.onStatus("lost");
      const rtt = performance.now() - now;
      this.ping = this.ping ? this.ping * 0.85 + rtt * 0.15 : rtt;
    } catch {
      // Lost packets are fine: the server state is authoritative.
    } finally {
      this.inFlight = false;
    }
  }

  private sendLeave() {
    navigator.sendBeacon("/api/game/input", JSON.stringify({ s: this.session, leave: true }));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    window.removeEventListener("pagehide", this.onPageHide);
    this.source.close();
    this.sendLeave();
  }
}
