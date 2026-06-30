import { streamAnswer, type AskSection, type PriorTurn } from "@/lib/claude";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Stream a grounded answer over the provided SOP sections. The body is plain
// UTF-8 text streamed token-by-token; citations like [1] map to the order of
// the `sections` array the client passed in (and shows as source cards).
export async function POST(req: Request) {
  const { query, sections, mode, history } = (await req.json()) as {
    query?: string;
    sections?: AskSection[];
    mode?: string;
    history?: PriorTurn[];
  };

  if (!query || !sections?.length) {
    return new Response("Missing query or sections", { status: 400 });
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return new Response(
      "ANTHROPIC_API_KEY is not set. Add it to .env.local to enable answers.",
      { status: 503 }
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        const sdkStream = streamAnswer({ query, sections, mode, history });
        sdkStream.on("text", (delta) => {
          controller.enqueue(encoder.encode(delta));
        });
        await sdkStream.finalMessage();
      } catch (err) {
        controller.enqueue(
          encoder.encode(`\n\n[Error generating answer: ${(err as Error).message}]`)
        );
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
