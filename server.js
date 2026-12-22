require("dotenv").config();
const express = require("express");
const session = require("express-session");
const crypto = require("crypto");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID;
const CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET;
const REDIRECT_URI = (process.env.SPOTIFY_REDIRECT_URI || "https://genresplit.onrender.com/auth/callback").trim();
const SCOPES = ["user-library-read", "playlist-modify-private", "playlist-modify-public"];

app.set("trust proxy", 1);
app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET || "change-this-before-deploying",
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 7 * 86400000 }
}));
app.use(express.static(path.join(__dirname, "public")));

function needConfig(req, res, next) {
  if (!CLIENT_ID || !CLIENT_SECRET) return res.status(503).json({ error: "missing_config", message: "Vul SPOTIFY_CLIENT_ID en SPOTIFY_CLIENT_SECRET in je .env-bestand in." });
  next();
}
function needAuth(req, res, next) {
  if (!req.session.tokens?.access_token) return res.status(401).json({ error: "not_connected", message: "Koppel eerst Spotify." });
  next();
}
async function spotify(req, url, options = {}) {
  let token = req.session.tokens.access_token;
  let response = await fetch(url, { ...options, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(options.headers || {}) } });
  if (response.status === 401 && req.session.tokens.refresh_token) {
    const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: req.session.tokens.refresh_token });
    const refreshed = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { Authorization: "Basic " + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
      body
    });
    if (refreshed.ok) {
      const t = await refreshed.json();
      req.session.tokens = { ...req.session.tokens, ...t };
      token = t.access_token;
      response = await fetch(url, { ...options, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(options.headers || {}) } });
    }
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error?.message || data?.message || `Spotify API fout (${response.status})`);
    error.status = response.status; throw error;
  }
  return data;
}

app.get("/api/status", (req, res) => res.json({ connected: !!req.session.tokens?.access_token, configured: !!(CLIENT_ID && CLIENT_SECRET) }));
app.get("/auth/login", needConfig, (req, res) => {
  const state = crypto.randomBytes(16).toString("hex");
  req.session.oauthState = state;
  const params = new URLSearchParams({ response_type: "code", client_id: CLIENT_ID, scope: SCOPES.join(" "), redirect_uri: REDIRECT_URI, state, show_dialog: "true" });
  res.redirect(`https://accounts.spotify.com/authorize?${params}`);
});
app.get("/auth/callback", needConfig, async (req, res) => {
  try {
    if (!req.query.code || req.query.state !== req.session.oauthState) return res.redirect("/?error=oauth_state");
    const body = new URLSearchParams({ grant_type: "authorization_code", code: req.query.code, redirect_uri: REDIRECT_URI });
    const r = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST", headers: { Authorization: "Basic " + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" }, body
    });
    const t = await r.json();
    if (!r.ok) throw new Error(t.error_description || "Spotify login is mislukt.");
    req.session.tokens = t;
    res.redirect("/");
  } catch (e) { res.redirect("/?error=" + encodeURIComponent(e.message)); }
});
app.post("/auth/logout", (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.get("/api/liked", needAuth, async (req, res) => {
  try {
    const tracks = [];
    let url = "https://api.spotify.com/v1/me/tracks?limit=50";
    while (url && tracks.length < 5000) {
      const page = await spotify(req, url);
      for (const item of page.items || []) {
        const t = item.track;
        if (t && t.id && !t.is_local) tracks.push({ id: t.id, uri: t.uri, name: t.name, artists: t.artists.map(a => ({ id: a.id, name: a.name })), album: t.album?.name, image: t.album?.images?.[2]?.url || t.album?.images?.[0]?.url || null });
      }
      url = page.next;
    }
    res.json({ total: tracks.length, tracks });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

const genreRules = [
  ["Hardstyle", /hardstyle|rawstyle|hardcore|uptempo|gabber/],
  ["Techno", /techno|industrial techno|hard techno|melodic techno/],
  ["House", /house|deep house|tech house|progressive house|bass house/],
  ["Drum & Bass", /drum.?and.?bass|dnb|jungle/],
  ["Trance", /trance|psytrance/],
  ["Rap / Hip-hop", /rap|hip hop|trap|drill|grime/],
  ["Nederlandstalig", / nederpop|levenslied|dutch|nederlandstalig|dutch hip hop|friesian/],
  ["Pop", /pop|dance pop|electropop|synthpop/],
  ["Rock / Metal", /rock|metal|punk|indie rock|alternative/],
  ["R&B / Soul", /r&b|soul|neo.?soul|funk/],
  ["Afrobeats", /afrobeats|afropop|amapiano/],
  ["Latin", /reggaeton|latin|salsa|bachata/]
];
function classify(genres) {
  const joined = (genres || []).join(" ").toLowerCase();
  for (const [name, re] of genreRules) if (re.test(joined)) return name;
  return "Overig";
}
app.post("/api/sort", needAuth, async (req, res) => {
  try {
    const tracks = Array.isArray(req.body.tracks) ? req.body.tracks : [];
    const ids = [...new Set(tracks.flatMap(t => t.artists.map(a => a.id)).filter(Boolean))];
    const genreByArtist = {};
    // Spotify's artist endpoint accepts up to 50 IDs per request.
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50);
      if (!batch.length) continue;
      const data = await spotify(req, `https://api.spotify.com/v1/artists?ids=${batch.join(",")}`);
      for (const a of data.artists || []) genreByArtist[a.id] = a.genres || [];
    }
    const groups = {};
    for (const t of tracks) {
      const allGenres = t.artists.flatMap(a => genreByArtist[a.id] || []);
      const genre = classify(allGenres);
      (groups[genre] ||= []).push(t);
    }
    res.json({ groups, artistCount: ids.length });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message, hint: "Als Spotify geen artiestgenres teruggeeft, controleer dan de toegang van je Spotify-app. Je kunt genres later ook handmatig aanpassen." });
  }
});
app.post("/api/playlists", needAuth, async (req, res) => {
  try {
    const groups = req.body.groups || {};
    const me = await spotify(req, "https://api.spotify.com/v1/me");
    const made = [];
    for (const [genre, tracks] of Object.entries(groups)) {
      if (!Array.isArray(tracks) || !tracks.length) continue;
      const playlist = await spotify(req, "https://api.spotify.com/v1/me/playlists", {
        method: "POST", body: JSON.stringify({ name: `Liked Songs · ${genre}`, description: `Automatisch gesorteerd op genre vanuit mijn gelikete nummers.`, public: false })
      });
      const uris = tracks.map(t => t.uri).filter(Boolean);
      for (let i = 0; i < uris.length; i += 100) {
        await spotify(req, `https://api.spotify.com/v1/playlists/${playlist.id}/tracks`, { method: "POST", body: JSON.stringify({ uris: uris.slice(i, i + 100) }) });
      }
      made.push({ name: playlist.name, url: playlist.external_urls?.spotify, count: uris.length });
    }
    res.json({ made });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

app.get("/healthz", (_, res) => res.send("ok"));
app.listen(PORT, () => console.log(`Spotify Genre app draait op poort ${PORT}`));
