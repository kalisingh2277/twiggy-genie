import { trackOrder } from "@/core/orders";
import { userRoute } from "@/server/http";

export const maxDuration = 300;

const POLL_MS = 3000;
/** Close before the host's time limit. EventSource reconnects by itself. */
const MAX_MS = 280_000;

/** Server-sent events: the order now, then again each time its status changes. */
export const GET = userRoute<{ id: string }>(async ({ request, db, user, params }) => {
  let order = await trackOrder(db, user, params.id); // a wrong id fails here, as a normal 404
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = () => controller.enqueue(encoder.encode(`data: ${JSON.stringify(order)}\n\n`));
      const stopAt = Date.now() + MAX_MS;
      try {
        send();
        while (!["DELIVERED", "CANCELLED"].includes(order.status) && Date.now() < stopAt && !request.signal.aborted) {
          await new Promise((resolve) => setTimeout(resolve, POLL_MS));
          const latest = await trackOrder(db, user, params.id);
          if (latest.status !== order.status) {
            order = latest;
            send();
          }
        }
        controller.close();
      } catch (error) {
        if (!request.signal.aborted) {
          console.error(error);
          controller.error(error);
        }
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" } });
});
