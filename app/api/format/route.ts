import { streamFormat } from "@/lib/claude";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Stream a clean, structured SOP (Markdown) generated from raw source material.
// Plain UTF-8 text streamed token-by-token, same transport as /api/ask.
export async function POST(req: Request) {
  const { raw, title, category } = (await req.json()) as {
    raw?: string;
    title?: string;
    category?: string;
  };

  if (!raw || !raw.trim()) {
    return new Response("Nothing to format — paste or upload some source text first.", {
      status: 400,
    });
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return new Response(
      "ANTHROPIC_API_KEY is not set. Add it to .env.local to enable auto-formatting.",
      { status: 503 }
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        const sdkStream = streamFormat({ raw, title, category });
        sdkStream.on("text", (delta) => controller.enqueue(encoder.encode(delta)));
        await sdkStream.finalMessage();
      } catch (err) {
        controller.enqueue(
          encoder.encode(`\n\n[Error formatting SOP: ${(err as Error).message}]`)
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
