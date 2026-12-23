import { arena } from "@/server/game/manager";
import type { Listener } from "@/server/game/room";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Realtime server → client channel (Server-Sent Events). */
export async function GET(req: Request) {
  const found = arena.resolve(new URL(req.url).searchParams.get("s"));
  if (!found) return new Response("Session expired", { status: 410 });
  const { room, member } = found;
  const encoder = new TextEncoder();
  let listener: Listener | null = null;
  const detach = () => {
    if (listener) room.detach(member, listener);
    listener = null;
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true;
      const shut = () => {
        if (!open) return;
        open = false;
        try {
          controller.close();
        } catch {
          // Already closed by the client.
        }
      };
      listener = {
        send(data) {
          // Skip frames for clients that cannot keep up instead of buffering forever.
          if (!open || (controller.desiredSize ?? 0) < -90) return;
          try {
            controller.enqueue(encoder.encode(`data: ${data}\n\n`));
          } catch {
            open = false;
          }
        },
        close: shut,
      };
      room.attach(member, listener);
      req.signal.addEventListener("abort", () => {
        detach();
        shut();
      });
    },
    cancel() {
      detach();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
