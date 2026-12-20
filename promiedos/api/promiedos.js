// Lee los partidos de un día en Promiedos desde San Pablo (gru1),
// para que las horas salgan en hora argentina. No usa claves ni guarda nada.
export default async function handler(req, res) {
  const fecha = String(req.query.fecha || "");
  if (!/^\d{2}-\d{2}-\d{4}$/.test(fecha)) return res.status(400).json({ error: "fecha DD-MM-AAAA" });
  let r;
  try {
    r = await fetch("https://api.promiedos.com.ar/games/" + fecha, {
      headers: { "User-Agent": "Mozilla/5.0", "X-VER": "1.11.7.3" },
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    return res.status(502).json({ error: "Promiedos no respondió" });
  }
  if (!r.ok) return res.status(502).json({ error: "Promiedos respondió " + r.status });
  const j = await r.json();
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({
    region: process.env.VERCEL_REGION || "?",
    fecha,
    torneos: (j.leagues || []).map((l) => ({
      torneo: l.name,
      torneo_id: l.id,
      partidos: (l.games || []).map((g) => ({
        id: g.id,
        hora: g.start_time,
        estado: g.status && g.status.name,
        local: g.teams && g.teams[0] && g.teams[0].name,
        visitante: g.teams && g.teams[1] && g.teams[1].name,
        local_id: g.teams && g.teams[0] && g.teams[0].id,
        visitante_id: g.teams && g.teams[1] && g.teams[1].id,
      })),
    })),
  });
}
