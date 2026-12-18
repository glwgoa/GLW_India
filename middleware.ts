import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  // This public browser client contains no credentials or customer data.
  // Exempt this exact static file only; all dashboard/API routes keep existing auth.
  if (request.nextUrl.pathname === "/website-attribution-v2.js" &&
      (request.method === "GET" || request.method === "HEAD")) {
    return NextResponse.next();
  }
  return updateSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
