// Vigía de Chiqui Tapia. Programa común: lee las fuentes, guarda lo que ya vio y junta solo lo nuevo.
// La única parte con IA es el filtro de títulos (Claude Haiku), que decide si un título puede traer programación.
// Uso: node vigia.mjs [--estado estado.json] [--clubes clubes.json] [--sin-filtro] [--sin-aviso]
// Claves (solo en secretos de GitHub, nunca en archivos): CLAUDE_CODE_OAUTH_TOKEN, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID.
import fs from "fs";
import { execFileSync } from "child_process";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const flag = (n) => process.argv.includes(n);
const RUTA_ESTADO = arg("--estado", "estado.json");
const RUTA_COLA = arg("--cola", "cola.json");
const CLUBES = JSON.parse(fs.readFileSync(arg("--clubes", "clubes.json"), "utf8")).clubes;
const PROMIEDOS = "https://chiqui-promiedos.vercel.app/api/promiedos?fecha=";
const DIAS_PROMIEDOS = 14;
const FALLAS_PARA_AVISAR = 3;

const ahora = new Date();
const estado = fs.existsSync(RUTA_ESTADO) ? JSON.parse(fs.readFileSync(RUTA_ESTADO, "utf8")) : {};
estado.vistos ??= {}; estado.salud ??= {}; estado.partidos ??= {};
const novedades = [];
const titulosParaFiltrar = [];

// ---------- herramientas ----------
const UA = { "User-Agent": "Mozilla/5.0" };
const ent = { aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", quot: '"', amp: "&", apos: "'", nbsp: " ", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"' };
const dec = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&([a-z]+);/gi, (m, n) => ent[n] ?? m).replace(/\s+/g, " ").trim();
const tag = (s, t) => dec((s.match(new RegExp("<" + t + "[^>]*>([\\s\\S]*?)</" + t + ">")) || [])[1] || "");
const sinTildes = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const slugATitulo = (s) => decodeURIComponent(s).replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
async function pedir(u, extra = {}) {
  const r = await fetch(u, { headers: { ...UA, ...extra }, signal: AbortSignal.timeout(40000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return Buffer.from(await r.arrayBuffer());
}
const pedirTexto = async (u, x) => (await pedir(u, x)).toString("utf8");
const pedirJSON = async (u, x) => JSON.parse(await pedirTexto(u, x));
const hora = (d) => d.toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const fechaPromiedos = (d) => { const p = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(d); const v = (t) => p.find((x) => x.type === t).value; return `${v("day")}-${v("month")}-${v("year")}`; };

const clubesBA = Object.entries(CLUBES).filter(([, c]) => c.buenos_aires);
const idsBA = new Set(clubesBA.map(([id]) => id));
const nombresBA = [...new Set(clubesBA.flatMap(([, c]) => [c.nombre, ...c.apodos]))];

// Marca lo nuevo de una fuente. La primera vez que se lee una fuente, solo la memoriza (no avisa todo lo viejo).
function nuevos(fuente, items) {
  const previo = estado.vistos[fuente];
  const lista = items.filter((x) => x.id);
  estado.vistos[fuente] = [...new Set([...lista.map((x) => x.id), ...(previo || [])])].slice(0, 600);
  if (!previo) return [];
  const vistos = new Set(previo);
  return lista.filter((x) => !vistos.has(x.id));
}

// ---------- fuentes ----------
async function boletines(fuente, url, siempre) {
  const html = await pedirTexto(url);
  const pdfs = [...new Set([...html.matchAll(/href="([^"]*\.pdf)"/gi)].map((m) => new URL(m[1], "https://www.afa.com.ar").href))];
  if (!pdfs.length) throw new Error("no encontré boletines en la página");
  for (const n of nuevos(fuente, pdfs.slice(0, 20).map((u) => ({ id: u })))) {
    const nombre = slugATitulo(n.id.split("/").pop().replace(/\.pdf$/i, ""));
    let texto = "";
    try { fs.writeFileSync("boletin.pdf", await pedir(n.id)); texto = execFileSync("pdftotext", ["-layout", "boletin.pdf", "-"]).toString().replace(/\s+/g, " "); }
    catch (e) { texto = ""; }
    const clubes = nombresBA.filter((c) => texto && sinTildes(texto).includes(sinTildes(c)));
    if (siempre || clubes.length || !texto)
      novedades.push({ fuente, tipo: "oficial", titulo: `Boletín ${nombre}`, url: n.id, motivo: !texto ? "boletín nuevo (no pude leer el PDF)" : clubes.length ? "nombra a " + clubes.slice(0, 6).join(", ") : "boletín nuevo" });
  }
}

const FUENTES = {
  "AFA Comité Ejecutivo": () => boletines("AFA Comité Ejecutivo", "https://www.afa.com.ar/es/boletins/comite-ejecutivo?s=3&page=1", true),
  "AFA Tribunal de Disciplina": () => boletines("AFA Tribunal de Disciplina", "https://www.afa.com.ar/es/boletins/tribunal-de-disciplina?s=10&page=1", false),
  "AFA Noticias": async () => {
    const html = await pedirTexto("https://www.afa.com.ar/es/posts?s=Noticias&page=1");
    const slugs = [...new Set([...html.matchAll(/href="(?:https:\/\/www\.afa\.com\.ar)?\/es\/posts\/([^"?\/]+)"/g)].map((m) => m[1]))];
    if (!slugs.length) throw new Error("no encontré noticias");
    for (const n of nuevos("AFA Noticias", slugs.map((s) => ({ id: s }))))
      titulosParaFiltrar.push({ fuente: "AFA Noticias", tipo: "oficial", titulo: slugATitulo(n.id), url: "https://www.afa.com.ar/es/posts/" + n.id });
  },
  "Liga Profesional": async () => {
    const j = await pedirJSON("https://www.ligaprofesional.ar/wp-json/wp/v2/posts?per_page=20&_fields=id,link,title");
    for (const n of nuevos("Liga Profesional", j.map((p) => ({ id: String(p.id), titulo: dec(p.title.rendered), url: p.link }))))
      titulosParaFiltrar.push({ fuente: "Liga Profesional", tipo: "oficial", titulo: n.titulo, url: n.url });
  },
  "APREVIDE": async () => {
    const base = "https://www.mseg.gba.gov.ar/areas/aprevide/";
    const html = await pedirTexto(base + "index.html");
    const links = [...new Set([...html.matchAll(/href="([^"]*prensa\/aprevide\/[^"]+)"/gi)].map((m) => new URL(m[1], base).href))];
    if (!links.length) throw new Error("no encontré notas");
    for (const n of nuevos("APREVIDE", links.map((u) => ({ id: u }))))
      titulosParaFiltrar.push({ fuente: "APREVIDE", tipo: "oficial", titulo: slugATitulo(n.id.split("/").pop().replace(/\.html?$/, "")), url: n.id });
  },
  "CONMEBOL": async () => {
    const items = [...(await pedirTexto("https://www.conmebol.com/feed/")).matchAll(/<item>[\s\S]*?<\/item>/g)].map((m) => m[0]);
    if (!items.length) throw new Error("el feed vino vacío");
    for (const n of nuevos("CONMEBOL", items.map((i) => ({ id: tag(i, "link"), titulo: tag(i, "title") }))))
      titulosParaFiltrar.push({ fuente: "CONMEBOL", tipo: "oficial", titulo: n.titulo, url: n.id });
  },
  "FIFA": async () => {
    const d = (x) => x.toISOString().slice(0, 10) + "T00:00:00Z"; // FIFA solo acepta la hora en cero
    const hasta = new Date(ahora.getTime() + 365 * 864e5);
    const j = await pedirJSON(`https://api.fifa.com/api/v3/calendar/matches?idTeam=43922&from=${d(ahora)}&to=${d(hasta)}&language=es&count=100`);
    const partidos = (j.Results || []).map((m) => ({ id: "fifa-" + m.IdMatch, fecha: m.Date, texto: `${m.Home?.TeamName?.[0]?.Description ?? "?"} vs ${m.Away?.TeamName?.[0]?.Description ?? "?"}`, estadio: m.Stadium?.Name?.[0]?.Description ?? "" }));
    compararPartidos("FIFA", "oficial", partidos, (p) => `${hora(new Date(p.fecha))} · ${p.estadio}`);
  },
  "Copa Argentina": async () => {
    const b = "https://www.copaargentina.org";
    const ed = await pedirJSON(b + "/es/fixture/feed/editions.json");
    const actual = (Array.isArray(ed) ? ed : Object.values(ed)).find((x) => x.default === "1");
    const j = Object.values(await pedirJSON(b + actual.url)).filter((x) => x && x.teams);
    const partidos = j.filter((m) => m.match_status_text !== "Finalizado").map((m) => ({ id: "copa-" + m.id, fecha: m.datetime ? m.datetime.replace(" ", "T") + "Z" : "", texto: m.teams.map((t) => t.team_name).join(" vs "), estadio: m.venue?.title ?? "sin estadio" }));
    compararPartidos("Copa Argentina", "oficial", partidos, (p) => `${p.fecha ? hora(new Date(p.fecha)) : "sin día"} · ${p.estadio}`);
  },
  "Promiedos": async () => {
    const partidos = [];
    for (let i = 0; i < DIAS_PROMIEDOS; i++) {
      const f = fechaPromiedos(new Date(ahora.getTime() + i * 864e5));
      const j = await pedirJSON(PROMIEDOS + f);
      if (j.region !== "gru1") throw new Error("el lector no corrió en San Pablo (" + j.region + ")");
      for (const t of j.torneos) for (const p of t.partidos) {
        const seleccion = [p.local, p.visitante].includes("Argentina");
        const deBA = idsBA.has(p.local_id) || idsBA.has(p.visitante_id);
        // Copas argentinas y finales de títulos que sigue Chiqui (no las supercopas de otros países).
        const final = /copa argentina|supercopa argentina|supercopa internacional|trofeo de campeones|recopa sudamericana/i.test(t.torneo);
        if (!(seleccion || deBA || final)) continue;
        const [dd, mm, resto] = p.hora.split("-"); const [aa, hh] = resto.split(" ");
        if (new Date(`${aa}-${mm}-${dd}T${hh || "00:00"}:00-03:00`) < ahora) continue;
        partidos.push({ id: "prom-" + p.id, fecha: p.hora, texto: `${p.local} vs ${p.visitante}`, estadio: t.torneo });
      }
    }
    compararPartidos("Promiedos", "promiedos", partidos, (p) => `${p.fecha} · ${p.estadio}`, true);
  },
  "Olé": async () => medios("Olé", "https://www.ole.com.ar/sitemaps/sitemap_google_news.xml"),
  "TyC Sports": async () => medios("TyC Sports", "https://www.tycsports.com/sitemap_news_48hs.xml"),
  "Solo Ascenso": async () => {
    const html = await pedirTexto("https://www.soloascenso.com.ar/");
    const notas = new Map();
    for (const m of html.matchAll(/href="[^"]*(notas\/([^/"]+)\/([^/"]+)\/(\d+))"/g)) notas.set(m[4], { id: m[4], titulo: slugATitulo(m[3]), url: "https://www.soloascenso.com.ar/" + m[1] });
    if (!notas.size) throw new Error("no encontré notas");
    for (const n of nuevos("Solo Ascenso", [...notas.values()])) titulosParaFiltrar.push({ fuente: "Solo Ascenso", tipo: "medio", titulo: n.titulo, url: n.url });
  },
};

const SECCIONES_FUERA = /^(tenis|basquet|boxeo|running|poli|padel|autos|rugby|fuera-de-juego|informacion-general|agenda-deportiva|futbol-internacional|opinion|nba|motor|automovilismo|polideportivo|voley|hockey|ufc|interes-general|esports|tendencias|golf|turf|mma)$/;
async function medios(fuente, url) {
  const urls = [...(await pedirTexto(url)).matchAll(/<url>[\s\S]*?<\/url>/g)].map((m) => m[0]);
  if (!urls.length) throw new Error("el sitemap vino vacío");
  const items = urls.map((x) => ({ id: tag(x, "loc"), titulo: tag(x, "news:title") })).filter((x) => !SECCIONES_FUERA.test(x.id.split("/")[3] || ""));
  for (const n of nuevos(fuente, items)) titulosParaFiltrar.push({ fuente, tipo: "medio", titulo: n.titulo, url: n.id });
}

// Partidos con día y hora: avisa si aparece uno nuevo, si cambia el día/hora/estadio o si desaparece.
function compararPartidos(fuente, tipo, partidos, describir, puedeDesaparecer = false) {
  const previo = estado.partidos[fuente];
  const nuevo = Object.fromEntries(partidos.map((p) => [p.id, p]));
  estado.partidos[fuente] = nuevo;
  if (!previo) return;
  for (const p of partidos) {
    const a = previo[p.id];
    if (!a) novedades.push({ fuente, tipo, titulo: p.texto, motivo: "partido nuevo: " + describir(p) });
    else if (a.fecha !== p.fecha || a.estadio !== p.estadio) novedades.push({ fuente, tipo, titulo: p.texto, motivo: `cambió: ${describir(a)} → ${describir(p)}` });
  }
  if (puedeDesaparecer) for (const [id, a] of Object.entries(previo)) {
    const [dd, mm, resto] = a.fecha.split("-"); const [aa, hh] = resto.split(" ");
    const cuando = new Date(`${aa}-${mm}-${dd}T${hh || "00:00"}:00-03:00`);
    if (!nuevo[id] && cuando > ahora) novedades.push({ fuente, tipo, titulo: a.texto, motivo: "ya no figura (estaba " + describir(a) + ")" });
  }
}

// ---------- filtro de títulos (Claude Haiku) ----------
// Lleva la cuenta por día de cuánto usa el filtro, para decidir si sigue con el plan o con una clave aparte.
function anotarUso(cantidad, j) {
  const dia = fechaPromiedos(ahora);
  const u = ((estado.uso_filtro ??= {})[dia] ??= { llamadas: 0, titulos: 0, tokens_entrada: 0, tokens_salida: 0, costo_equivalente_usd: 0 });
  u.llamadas++; u.titulos += cantidad;
  const us = j.usage || {};
  u.tokens_entrada += (us.input_tokens || 0) + (us.cache_read_input_tokens || 0) + (us.cache_creation_input_tokens || 0);
  u.tokens_salida += us.output_tokens || 0;
  u.costo_equivalente_usd = +(u.costo_equivalente_usd + (j.total_cost_usd || 0)).toFixed(4);
  estado.uso_filtro = Object.fromEntries(Object.entries(estado.uso_filtro).slice(-30));
}
function conocidos() {
  return Object.values(estado.partidos["Promiedos"] || {}).map((p) => `${p.texto} · ${p.fecha}`).join("\n") || "(ninguno)";
}
function filtrar(titulos) {
  if (!titulos.length) return;
  if (flag("--sin-filtro") || !process.env.CLAUDE_CODE_OAUTH_TOKEN) {
    console.log(`(filtro apagado: ${titulos.length} títulos nuevos sin filtrar)`);
    for (const t of titulos) console.log("  ·", t.fuente, "|", t.titulo);
    return;
  }
  const reglas = fs.readFileSync("reglas_filtro.txt", "utf8");
  const pedido = `${reglas}\n\nPARTIDOS QUE CHIQUI YA CONOCE (Promiedos, hora argentina):\n${conocidos()}\n\nTÍTULOS:\n${titulos.map((t, i) => `${i + 1} | ${t.fuente} | ${t.titulo}`).join("\n")}\n\nRespondé solo líneas con el formato «número|SI», «número|DUDA» o «número|NO», una por título, sin nada más.`;
  let salida = "";
  try {
    // Sin ninguna herramienta (--tools ""), sin servidores MCP, un solo turno, en una carpeta vacía: solo lee los títulos y contesta.
    const crudo = execFileSync("claude", ["-p", "--model", "claude-haiku-5-5", "--tools", "", "--strict-mcp-config", "--max-turns", "1", "--no-session-persistence", "--output-format", "json"], { input: pedido, encoding: "utf8", timeout: 240000, cwd: fs.mkdtempSync("/tmp/filtro-") });
    const j = JSON.parse(crudo);
    salida = String(j.result || "");
    anotarUso(titulos.length, j);
  } catch (e) {
    marcar("Filtro de títulos", e);
    for (const t of titulos) novedades.push({ ...t, motivo: "sin filtrar (el filtro falló)" });
    return;
  }
  marcar("Filtro de títulos");
  const res = new Map([...salida.matchAll(/(\d+)\s*\|\s*(SI|DUDA|NO)/gi)].map((m) => [+m[1], m[2].toUpperCase()]));
  titulos.forEach((t, i) => {
    const r = res.get(i + 1) || "DUDA";
    if (r !== "NO") novedades.push({ ...t, motivo: r === "SI" ? "el filtro dice que trae programación" : "el filtro tiene dudas" });
  });
  console.log(`filtro: ${titulos.length} títulos → ${[...res.values()].filter((r) => r !== "NO").length} pasan`);
}

// ---------- salud de las fuentes ----------
function marcar(fuente, error) {
  const s = (estado.salud[fuente] ??= { fallas_seguidas: 0 });
  if (error) {
    s.fallas_seguidas++; s.ultimo_error = String(error.message || error).slice(0, 160); s.ultima_falla = ahora.toISOString();
    if (s.fallas_seguidas === FALLAS_PARA_AVISAR) novedades.push({ fuente, tipo: "falla", titulo: `${fuente} no abre`, motivo: `${FALLAS_PARA_AVISAR} veces seguidas: ${s.ultimo_error}` });
  } else {
    if (s.fallas_seguidas >= FALLAS_PARA_AVISAR) novedades.push({ fuente, tipo: "falla", titulo: `${fuente} volvió a abrir`, motivo: `después de ${s.fallas_seguidas} fallas` });
    s.fallas_seguidas = 0; s.ultima_ok = ahora.toISOString(); delete s.ultimo_error;
  }
}

// ---------- aviso directo por Telegram (sin Chiqui, o cuando Chiqui no pudo arrancar) ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
async function avisar(lista, titulo = `👀 <b>Vigía (prueba)</b> · ${hora(ahora)}\nEsto despertaría a Chiqui:\n`) {
  const { TELEGRAM_BOT_TOKEN: tok, TELEGRAM_CHAT_ID: chat } = process.env;
  if (flag("--sin-aviso") || !tok || !chat) { console.log("(aviso apagado)"); return; }
  const lineas = lista.map((n) => `• <b>${esc(n.fuente)}</b>: ${n.url ? `<a href="${esc(n.url)}">${esc(n.titulo)}</a>` : esc(n.titulo)}\n   <i>${esc(n.motivo)}</i>`);
  const partes = []; let actual = titulo;
  for (const l of lineas) { if ((actual + l).length > 3800) { partes.push(actual); actual = ""; } actual += "\n" + l; }
  partes.push(actual);
  // TELEGRAM_CHAT_ID puede traer varios chats separados por coma: le llega a los que iniciaron el bot.
  for (const id of chat.split(",").map((x) => x.trim()).filter(Boolean)) for (const texto of partes) {
    const r = await fetch(`https://api.telegram.org/bot${tok}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: id, text: texto, parse_mode: "HTML", disable_web_page_preview: true }) });
    if (!r.ok) { console.log("Telegram respondió", r.status, "a uno de los chats"); break; }
  }
}

// Cuando Chiqui no arranca: el mismo diseño que usa él. Si Telegram no lo acepta, va el aviso común.
async function avisarFalla(lista) {
  const { TELEGRAM_BOT_TOKEN: tok, TELEGRAM_CHAT_ID: chat } = process.env;
  if (!tok || !chat) { console.log("(aviso apagado)"); return; }
  const n = lista.length, link = (x) => (/^https?:/.test(x.url || "") ? `<a href="${esc(x.url).replace(/"/g, "&quot;")}">${esc(x.titulo)}</a>` : esc(x.titulo));
  const html = `<p>🔧 <b>No pude arrancar</b> <sub>(${n === 1 ? "Quedó 1 noticia" : `Quedaron ${n} noticias`} sin revisar)</sub></p><blockquote><details><summary>Ver más</summary><p>${lista.slice(0, 40).map((x) => `· ${link(x)} (${esc(x.fuente)})`).join("<br>")}</p></details></blockquote>`;
  let llego = false;
  for (const id of chat.split(",").map((x) => x.trim()).filter(Boolean)) {
    const r = await fetch(`https://api.telegram.org/bot${tok}/sendRichMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: id, rich_message: { html } }) });
    if (r.ok) llego = true; else console.log("Telegram respondió", r.status, "a uno de los chats");
  }
  if (!llego) await avisar(lista, "🔧 <b>No pude arrancar</b>\nEsto quedó sin revisar:\n");
}

async function despertarChiqui(lista) {
  try {
    const r = await fetch(process.env.PUENTE_URL, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + process.env.VIGIA_SECRET }, body: JSON.stringify({ novedades: lista }), signal: AbortSignal.timeout(30000) });
    console.log(r.ok ? "Chiqui despierto" : "Chiqui no arrancó: HTTP " + r.status);
    return r.ok;
  } catch (e) { console.log("Chiqui no arrancó:", e.message); return false; }
}

// ---------- corrida ----------
if (flag("--hola")) novedades.push({ fuente: "Vigía", tipo: "prueba", titulo: "Hola, soy el vigía de Chiqui", motivo: "mensaje de prueba: si lo ves, el aviso por Telegram anda" });
for (const [nombre, leer] of Object.entries(FUENTES)) {
  try { await leer(); marcar(nombre); console.log("ok  ", nombre); }
  catch (e) { marcar(nombre, e); console.log("FALLA", nombre, "·", e.message); }
}
filtrar(titulosParaFiltrar);
estado.ultima_corrida = ahora.toISOString();
if (novedades.length) {
  const cola = fs.existsSync(RUTA_COLA) ? JSON.parse(fs.readFileSync(RUTA_COLA, "utf8")) : [];
  fs.writeFileSync(RUTA_COLA, JSON.stringify([...novedades.map((n) => ({ ...n, visto: ahora.toISOString() })), ...cola].slice(0, 300), null, 1));
  console.log(`\n${novedades.length} novedades:`); for (const n of novedades) console.log(" -", n.fuente, "|", n.titulo, "|", n.motivo);
} else console.log("\nsin novedades");
// Horario de descanso (23 a 7, hora argentina): el aviso de prueba se guarda y sale a las 7.
// (La regla fina de la noche la aplica Chiqui; el mensaje de prueba de --hola sale siempre.)
const horaAR = +new Intl.DateTimeFormat("en-GB", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", hourCycle: "h23" }).format(ahora);
const noche = horaAR >= 23 || horaAR < 7;
estado.aviso_pendiente ??= [];
const { PUENTE_URL, VIGIA_SECRET } = process.env;
if (PUENTE_URL && VIGIA_SECRET && !flag("--sin-aviso") && !flag("--hola")) {
  // Con Chiqui conectado: de día lo despierta cualquier novedad; de noche, solo lo oficial (él decide si es para mañana).
  // Lo demás queda en cola.json y Chiqui lo ve en el resumen de las 8. Las fuentes caídas van solo en los resúmenes.
  const lista = [...estado.aviso_pendiente, ...novedades].filter((n) => n.tipo !== "falla" && n.tipo !== "prueba" && (!noche || n.tipo === "oficial"));
  estado.aviso_pendiente = [];
  if (lista.length && !(await despertarChiqui(lista))) {
    if (noche) estado.aviso_pendiente = lista; // reintenta en la próxima vuelta, sin molestar de noche
    else await avisarFalla(lista);
  }
} else if (noche && !flag("--hola")) {
  estado.aviso_pendiente = [...estado.aviso_pendiente, ...novedades].slice(-100);
  if (novedades.length) console.log("(es de noche: el aviso queda guardado para las 7)");
} else {
  const lista = [...estado.aviso_pendiente, ...novedades];
  if (lista.length) await avisar(lista);
  estado.aviso_pendiente = [];
}
fs.writeFileSync(RUTA_ESTADO, JSON.stringify(estado, null, 1));
