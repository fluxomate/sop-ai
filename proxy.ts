import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Next 16 renamed `middleware` -> `proxy` (runs on the Node.js runtime by
// default). This is a lightweight HTTP Basic Auth gate for the hosted demo so
// the public Railway URL isn't open to the world (and can't burn the Claude API
// budget). Disabled automatically if DEMO_PASSWORD is unset, so local dev is
// unaffected.
export const config = {
  // Gate everything (including /api) except Next's own static assets. Once the
  // browser has authenticated once, it attaches the Basic credentials to every
  // same-origin request automatically, so API/fetch calls stay authorized.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

export function proxy(req: NextRequest) {
  const expectedPass = process.env.DEMO_PASSWORD;
  if (!expectedPass) return NextResponse.next(); // gate disabled when no password set

  const expectedUser = process.env.DEMO_USER || "demo";
  const auth = req.headers.get("authorization");

  if (auth?.startsWith("Basic ")) {
    const decoded = Buffer.from(auth.slice(6), "base64").toString("utf8");
    const sep = decoded.indexOf(":");
    const user = decoded.slice(0, sep);
    const pass = decoded.slice(sep + 1);
    if (user === expectedUser && pass === expectedPass) {
      return NextResponse.next();
    }
  }

  return new NextResponse("Authentication required.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="SOP AI Demo Access"' },
  });
}
