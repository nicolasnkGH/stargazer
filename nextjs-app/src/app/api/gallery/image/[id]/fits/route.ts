import { NextRequest } from "next/server";

const API_BACKEND = process.env.API_BACKEND || "http://localhost:8181";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  try {
    const res = await fetch(`${API_BACKEND}/api/gallery/image/${id}/fits`, {
      headers: { Origin: "http://localhost:3000" },
      redirect: "manual",
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (location) {
        return Response.redirect(location, 302);
      }
    }
    if (!res.ok) {
      return Response.json({ detail: "FITS file unavailable" }, { status: res.status });
    }
    const buf = await res.arrayBuffer();
    const disp = res.headers.get("content-disposition") || `attachment; filename="capture-${id}.fits"`;
    return new Response(buf, {
      status: 200,
      headers: {
        "Content-Type": "application/fits",
        "Content-Disposition": disp,
      },
    });
  } catch {
    return Response.json({ detail: "Failed to download FITS file" }, { status: 502 });
  }
}
