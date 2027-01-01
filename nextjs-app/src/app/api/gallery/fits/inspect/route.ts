import { NextRequest } from "next/server";

const API_BACKEND = process.env.API_BACKEND || "http://localhost:8181";

export async function POST(req: NextRequest) {
  try {
    const adminKey = req.headers.get("X-Admin-Key") || "";
    const formData = await req.formData();
    const res = await fetch(`${API_BACKEND}/api/gallery/fits/inspect`, {
      method: "POST",
      headers: {
        Origin: "http://localhost:3000",
        "X-Admin-Key": adminKey,
      },
      body: formData,
    });
    const data = await res.json();
    return Response.json(data, { status: res.status });
  } catch {
    return Response.json({ detail: "Failed to inspect FITS file" }, { status: 502 });
  }
}
