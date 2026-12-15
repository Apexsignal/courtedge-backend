import { getStore } from "@netlify/blobs"
import type { Config } from "@netlify/functions"

// Čísla, kterým už bylo napsáno: klíč = číslo bez "+", hodnota = kdy se označilo
const store = () => getStore({ name: "napsano", consistency: "strong" })

export default async (req: Request) => {
  const s = store()

  if (req.method === "GET") {
    const { blobs } = await s.list()
    const out: Record<string, string> = {}
    await Promise.all(blobs.map(async b => { out[b.key] = (await s.get(b.key)) || "" }))
    return Response.json(out, { headers: { "cache-control": "no-store" } })
  }

  if (req.method === "POST") {
    let body: Record<string, unknown>
    try { body = await req.json() } catch { return new Response("Neplatná data", { status: 400 }) }
    const cislo = String(body.cislo ?? "").replace(/\D/g, "")
    if (cislo.length < 10 || cislo.length > 15) return new Response("Neplatné číslo", { status: 400 })
    if (body.napsano) await s.set(cislo, new Date().toISOString())
    else await s.delete(cislo)
    return new Response(null, { status: 204 })
  }

  return new Response("Metoda není povolena", { status: 405 })
}

export const config: Config = { path: "/api/napsano" }
