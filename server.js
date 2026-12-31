
const express = require("express");
const path = require("path");
const dns = require("dns").promises;
const net = require("net");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const { execFile } = require("child_process");
const { promisify } = require("util");

const execFileAsync = promisify(execFile);

const app = express();
const PORT = process.env.PORT || 3000;

const TIKTOK_CLIENT_KEY = process.env.TIKTOK_CLIENT_KEY;
const TIKTOK_REDIRECT_URI =
  process.env.TIKTOK_REDIRECT_URI ||
  "https://rlff-download-3.onrender.com/auth/tiktok/callback";
// Stockage temporaire des connexions TikTok
const tiktokSessions = new Map();
app.use(express.json());

 // ROBOTS.TXT
app.get("/robots.txt", (req, res) => {
  res.type("text/plain").send(
    "User-agent: *\n" +
    "Allow: /\n\n" +
    "Sitemap: https://rlff-download.onrender.com/sitemap.xml\n"
  );
});

// SITEMAP.XML
app.get("/sitemap.xml", (req, res) => {
  res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://rlff-download.onrender.com/</loc>
  </url>
  <url>
    <loc>https://rlff-download.onrender.com/terms</loc>
  </url>
  <url>
    <loc>https://rlff-download.onrender.com/privacy</loc>
  </url>
</urlset>`);
});

// SITEMAP.XML
app.get("/sitemap.xml", (req, res) => {
  res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://rlff-download-3.onrender.com/</loc>
  </url>
  <url>
    <loc>https://rlff-download-3.onrender.com/terms</loc>
  </url>
  <url>
    <loc>https://rlff-download-3.onrender.com/privacy</loc>
  </url>
</urlset>`);
});

// Les routes SEO doivent passer avant les fichiers statiques.
app.use(express.static(__dirname));

app.get("/__rlff_check", (req, res) => {
  const fs = require("fs");
  const path = require("path");

  res.json({
    serverFolder: __dirname,
    robotsExists: fs.existsSync(path.join(__dirname, "robots.txt")),
    sitemapExists: fs.existsSync(path.join(__dirname, "sitemap.xml"))
  });
});

// Afficher la page d'accueil
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

// Afficher les conditions d'utilisation
app.get("/terms", (req, res) => {
  res.sendFile(path.join(__dirname, "terms.html"));
});

// Page publicité et partenariat
app.get("/publicite", (req, res) => {
  res.sendFile(path.join(__dirname, "advertise.html"));
});

// Afficher la politique de confidentialité
app.get("/privacy", (req, res) => {
  res.sendFile(path.join(__dirname, "privacy.html"));
});

function isTikTokHost(host) {
  return (
    host === "tiktok.com" ||
    host.endsWith(".tiktok.com")
  );
}

function isPublicIP(ip) {
  if (net.isIP(ip) === 4) {
    const p = ip.split(".").map(Number);
    return !(
      p[0] === 10 ||
      p[0] === 127 ||
      p[0] === 0 ||
      p[0] === 169 && p[1] === 254 ||
      p[0] === 172 && p[1] >= 16 && p[1] <= 31 ||
      p[0] === 192 && p[1] === 168 ||
      p[0] >= 224
    );
  }

  if (net.isIP(ip) === 6) {
    const normalized = ip.toLowerCase();
    return (
      normalized !== "::1" &&
      normalized !== "::" &&
      !normalized.startsWith("fc") &&
      !normalized.startsWith("fd") &&
      !normalized.startsWith("fe80:")
    );
  }

  return false;
}


async function validateTikTokURL(url) {
  if (url.protocol !== "https:" || !isTikTokHost(url.hostname)) {
    throw new Error("Adresse TikTok non autorisée");
  }

  const addresses = await dns.lookup(url.hostname, {
    all: true,
    verbatim: true
  });

  if (!addresses.length || addresses.some(a => !isPublicIP(a.address))) {
    throw new Error("Adresse réseau non autorisée");
  }
}

function isInstagramHost(host) {
  return (
    host === "instagram.com" ||
    host.endsWith(".instagram.com") ||
    host === "instagr.am"
  );
}

async function validateInstagramURL(url) {
  if (
    url.protocol !== "https:" ||
    !isInstagramHost(url.hostname)
  ) {
    throw new Error("Adresse Instagram non autorisée");
  }

  const addresses = await dns.lookup(url.hostname, {
    all: true,
    verbatim: true
  });

  if (
    !addresses.length ||
    addresses.some(a => !isPublicIP(a.address))
  ) {
    throw new Error("Adresse réseau non autorisée");
  }
}

app.get("/resolve", async (req, res) => {
  try {
    let current = new URL(req.query.url || "");

    await validateTikTokURL(current);

    for (let i = 0; i < 5; i++) {
      const response = await fetch(current, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(10000),
        headers: {
          "User-Agent": "Mozilla/5.0"
        }
      });

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");

        if (!location) {
          throw new Error("Redirection sans destination");
        }

        current = new URL(location, current);
        await validateTikTokURL(current);
        continue;
      }

      if (!response.ok) {
        throw new Error("TikTok n'a pas accepté le lien");
      }

      const match = current.pathname.match(/\/video\/(\d+)/);

      if (!match) {
        throw new Error("Identifiant vidéo introuvable après redirection");
      }

      return res.json({
        success: true,
        videoId: match[1],
        finalLink: current.href
      });
    }

    throw new Error("Trop de redirections");
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message || "Impossible de résoudre ce lien"
    });
  }
});




// Télécharger une vidéo TikTok publique autorisée
app.get("/download", async (req, res) => {
  let tempDir;

  try {
    const input = String(req.query.url || "");

    if (!input || input.length > 2048) {
      return res.status(400).json({
        success: false,
        message: "Lien TikTok manquant ou invalide."
      });
    }

    const videoUrl = new URL(input);

    
    if (isTikTokHost(videoUrl.hostname)) {
      await validateTikTokURL(videoUrl);
    } else if (isInstagramHost(videoUrl.hostname)) {
      await validateInstagramURL(videoUrl);
    } else {
      throw new Error("Plateforme non autorisée");
    }
    tempDir = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "rlff-")
    );

    const outputTemplate = path.join(
      tempDir,
      "video.%(ext)s"
    );

    const ytdlp = path.join(
      __dirname,
      ".venv",
      "bin",
      "yt-dlp"
    );

    await execFileAsync(
      ytdlp,
      [
        "--no-playlist",
        "--no-warnings",
        "--no-part",
        "--max-filesize",
        "100M",
        "-f",
        "best[ext=mp4]/best",
        "--merge-output-format",
        "mp4",
        "-o",
        outputTemplate,
        "--",
        videoUrl.href
      ],
      {
        timeout: 120000,
        maxBuffer: 2 * 1024 * 1024
      }
    );

    const files = await fs.promises.readdir(tempDir);
    const mediaFile = files.find(file =>
      /^video\.(mp4|webm|mov)$/i.test(file)
    );

    if (!mediaFile) {
      throw new Error("Fichier vidéo introuvable.");
    }

    const filePath = path.join(tempDir, mediaFile);
    const stats = await fs.promises.stat(filePath);

    if (stats.size > 100 * 1024 * 1024) {
      throw new Error("Vidéo supérieure à 100 Mo.");
    }

    res.download(
      filePath,
      "rlff-download-video.mp4",
      async (error) => {
        await fs.promises.rm(tempDir, {
          recursive: true,
          force: true
        }).catch(() => {});

        if (error && !res.headersSent) {
          res.status(500).json({
            success: false,
            message: "Échec de l'envoi de la vidéo."
          });
        }
      }
    );

  } catch (error) {

  console.error("ERREUR COMPLÈTE YT-DLP :", {
  message: error.message,
  code: error.code,
  stderr: error.stderr,
  stdout: error.stdout
});

  if (tempDir) {
    await fs.promises.rm(tempDir, {
      recursive: true,
      force: true
    }).catch(() => {});
  }

  if (!res.headersSent) {
    res.status(400).json({
      success: false,
      message: "Impossible de récupérer cette vidéo. Vérifie le lien ou réessaie."
    });
  }
}
});
// Démarrer la connexion TikTok
app.get("/auth/tiktok", (req, res) => {
  if (!TIKTOK_CLIENT_KEY) {
    return res.status(500).send(
      "Configuration TikTok incomplète."
    );
  }

  const state = crypto.randomBytes(32).toString("hex");

  res.setHeader(
    "Set-Cookie",
    `tiktok_state=${state}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`
  );

  const params = new URLSearchParams({
    client_key: TIKTOK_CLIENT_KEY,
    response_type: "code",
    scope: "user.info.basic",
    redirect_uri: TIKTOK_REDIRECT_URI,
    state: state
  });

  res.redirect(
    "https://www.tiktok.com/v2/auth/authorize/?" +
    params.toString()
  );
});

/// Recevoir le retour et échanger le code contre les jetons TikTok
app.get("/auth/tiktok/callback", async (req, res) => {
  const cookies = (req.headers.cookie || "").split(";");

  const stateCookie = cookies
    .map(cookie => cookie.trim())
    .find(cookie => cookie.startsWith("tiktok_state="));

  const savedState = stateCookie
    ? stateCookie.substring("tiktok_state=".length)
    : "";

  res.setHeader(
    "Set-Cookie",
    "tiktok_state=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0"
  );

  if (!savedState || savedState !== req.query.state) {
    return res.status(403).send(
      "Échec de la vérification de sécurité."
    );
  }

  if (req.query.error) {
    return res.status(400).send(
      "Connexion refusée par TikTok."
    );
  }

  if (!req.query.code) {
    return res.status(400).send(
      "Code de connexion manquant."
    );
  }

  if (!TIKTOK_CLIENT_KEY || !process.env.TIKTOK_CLIENT_SECRET) {
    return res.status(500).send(
      "Les identifiants TikTok ne sont pas configurés."
    );
  }

  try {
    const body = new URLSearchParams({
      client_key: TIKTOK_CLIENT_KEY,
      client_secret: process.env.TIKTOK_CLIENT_SECRET,
      code: req.query.code,
      grant_type: "authorization_code",
      redirect_uri: TIKTOK_REDIRECT_URI
    });

    const response = await fetch(
      "https://open.tiktokapis.com/v2/oauth/token/",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Cache-Control": "no-cache"
        },
        body: body.toString()
      }
    );

    const data = await response.json();

    if (!response.ok || !data.access_token) {
      console.error("Erreur TikTok :", data.error || data);
      return res.status(400).send(
        "TikTok n'a pas pu terminer la connexion. Réessayez plus tard."
      );
    }

    const sessionId = crypto.randomBytes(32).toString("hex");

    tiktokSessions.set(sessionId, {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      openId: data.open_id,
      expiresIn: data.expires_in,
      refreshExpiresIn: data.refresh_expires_in,
      createdAt: Date.now()
    });

    res.setHeader(
      "Set-Cookie",
      "rlff_session=" + sessionId +
      "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=86400"
    );

    return res.send(
      "Connexion TikTok réussie ! RLFF DOWNLOAD a reçu l'autorisation."
    );

  } catch (error) {
    console.error("Erreur de connexion TikTok :", error.message);

    return res.status(500).send(
      "Une erreur est survenue pendant la connexion TikTok."
    );
  }
});

// Récupérer les informations du compte TikTok connecté
app.get("/api/tiktok/me", async (req, res) => {
  try {
    const cookies = (req.headers.cookie || "").split(";");

    const sessionCookie = cookies
      .map(cookie => cookie.trim())
      .find(cookie => cookie.startsWith("rlff_session="));

    const sessionId = sessionCookie
      ? sessionCookie.substring("rlff_session=".length)
      : "";

    if (!sessionId || !tiktokSessions.has(sessionId)) {
      return res.status(401).json({
        success: false,
        message: "Veuillez d'abord connecter votre compte TikTok."
      });
    }
    

    const session = tiktokSessions.get(sessionId);

    const response = await fetch(
      "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url",
      {
        method: "GET",
        headers: {
          "Authorization": "Bearer " + session.accessToken
        }
      }
    );

    const data = await response.json();

    if (!response.ok || data.error?.code !== "ok") {
      console.error("Erreur profil TikTok :", data);
      return res.status(400).json({
        success: false,
        message: "Impossible de récupérer le profil TikTok."
      });
    }

    return res.json({
      success: true,
      profile: data.data.user
    });

  } catch (error) {
    console.error("Erreur profil :", error.message);

    return res.status(500).json({
      success: false,
      message: "Erreur pendant la récupération du profil."
    });
  }
});


// ---------------- RLFF PUBLICITE / ADMIN ----------------
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const ADMIN_COOKIE_SECRET = process.env.ADMIN_COOKIE_SECRET || "";
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || "";
const GITHUB_OWNER = process.env.GITHUB_OWNER || "bensalincha-hub";
const GITHUB_REPO = process.env.GITHUB_REPO || "rlff-download";
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || "main";
const ADS_FILE_PATH = "data/ads.json";
const adminSessions = new Map();
const adStats = new Map();
let adsCache = { ads: [], sha: null, loadedAt: 0 };

function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
function signAdminToken(token) {
  return crypto.createHmac("sha256", ADMIN_COOKIE_SECRET).update(token).digest("hex");
}
function adminAuth(req, res, next) {
  const raw = (req.headers.cookie || "").split(";").map(x => x.trim())
    .find(x => x.startsWith("rlff_admin="));
  if (!raw || !ADMIN_COOKIE_SECRET) return res.status(401).json({ error: "Connexion administrateur requise." });
  const value = raw.slice("rlff_admin=".length);
  const parts = value.split(".");
  if (parts.length !== 2 || !safeEqual(parts[1], signAdminToken(parts[0]))) {
    return res.status(401).json({ error: "Session invalide." });
  }
  const expiry = adminSessions.get(parts[0]);
  if (!expiry || expiry < Date.now()) {
    adminSessions.delete(parts[0]);
    return res.status(401).json({ error: "Session expirée." });
  }
  next();
}
function cleanAd(input) {
  const ad = {
    id: String(input.id || crypto.randomUUID()).slice(0, 80),
    title: String(input.title || "").trim().slice(0, 90),
    description: String(input.description || "").trim().slice(0, 180),
    imageUrl: String(input.imageUrl || "").trim().slice(0, 1000),
    targetUrl: String(input.targetUrl || "").trim().slice(0, 1000),
    placement: ["top", "middle", "bottom"].includes(input.placement) ? input.placement : "middle",
    startDate: String(input.startDate || "").slice(0, 10),
    endDate: String(input.endDate || "").slice(0, 10),
    active: input.active === true
  };
  for (const key of ["imageUrl", "targetUrl"]) {
    if (ad[key]) {
      let u;
      try { u = new URL(ad[key]); } catch { throw new Error("Adresse publicitaire invalide."); }
      if (u.protocol !== "https:") throw new Error("Les liens publicitaires doivent utiliser HTTPS.");
    }
  }
  if (!ad.title || !ad.targetUrl) throw new Error("Le titre et le lien de destination sont obligatoires.");
  if (ad.startDate && ad.endDate && ad.endDate < ad.startDate) throw new Error("La date de fin doit être après la date de début.");
  return ad;
}
async function githubAdsRequest(method, body) {
  if (!GITHUB_TOKEN) throw new Error("Stockage non configuré : ajoute GITHUB_TOKEN dans Render.");
  const url = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${ADS_FILE_PATH}`;
  const headers = {
    "Authorization": `Bearer ${GITHUB_TOKEN}`,
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json"
  };
  const response = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Erreur du stockage GitHub.");
  return data;
}
async function loadAds(force = false) {
  if (!force && Date.now() - adsCache.loadedAt < 30000) return adsCache.ads;
  if (!GITHUB_TOKEN) return adsCache.ads;
  try {
    const data = await githubAdsRequest("GET");
    const decoded = Buffer.from(data.content || "", "base64").toString("utf8");
    const parsed = JSON.parse(decoded);
    adsCache = { ads: Array.isArray(parsed.ads) ? parsed.ads : [], sha: data.sha, loadedAt: Date.now() };
  } catch (error) {
    if (!String(error.message).includes("Not Found")) console.error("Chargement des publicités :", error.message);
    if (!adsCache.loadedAt) adsCache = { ads: [], sha: null, loadedAt: Date.now() };
  }
  return adsCache.ads;
}
async function saveAds(ads) {
  if (!GITHUB_TOKEN) throw new Error("Ajoute GITHUB_TOKEN dans les variables Render avant d'enregistrer les annonces.");
  const current = await loadAds(true);
  const payload = {
    message: "Mise à jour des campagnes RLFF DOWNLOAD",
    content: Buffer.from(JSON.stringify({ ads }, null, 2)).toString("base64"),
    branch: GITHUB_BRANCH
  };
  if (adsCache.sha) payload.sha = adsCache.sha;
  const data = await githubAdsRequest("PUT", payload);
  adsCache = { ads, sha: data.content?.sha || null, loadedAt: Date.now() };
  return ads;
}
function isAdLive(ad) {
  const today = new Date().toISOString().slice(0, 10);
  return ad.active && (!ad.startDate || ad.startDate <= today) && (!ad.endDate || ad.endDate >= today);
}
app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "admin.html")));
app.post("/api/admin/login", (req, res) => {
  if (!ADMIN_PASSWORD || !ADMIN_COOKIE_SECRET) return res.status(503).json({ error: "Configure ADMIN_PASSWORD et ADMIN_COOKIE_SECRET dans Render." });
  const password = String(req.body?.password || "");
  if (!safeEqual(password, ADMIN_PASSWORD)) return res.status(401).json({ error: "Mot de passe incorrect." });
  const token = crypto.randomBytes(32).toString("hex");
  adminSessions.set(token, Date.now() + 8 * 60 * 60 * 1000);
  res.setHeader("Set-Cookie", `rlff_admin=${token}.${signAdminToken(token)}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`);
  res.json({ success: true });
});
app.post("/api/admin/logout", adminAuth, (req, res) => {
  const raw = (req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith("rlff_admin="));
  if (raw) adminSessions.delete(raw.slice("rlff_admin=".length).split(".")[0]);
  res.setHeader("Set-Cookie", "rlff_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0");
  res.json({ success: true });
});
app.get("/api/admin/ads", adminAuth, async (req, res) => {
  try {
    const ads = await loadAds(true);
    res.json({ ads, stats: Object.fromEntries(adStats) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.put("/api/admin/ads", adminAuth, async (req, res) => {
  try {
    if (!Array.isArray(req.body?.ads) || req.body.ads.length > 100) return res.status(400).json({ error: "Liste de campagnes invalide." });
    const ads = req.body.ads.map(cleanAd);
    await saveAds(ads);
    res.json({ success: true, ads });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.get("/api/ads", async (req, res) => {
  const ads = await loadAds();
  res.json(ads.filter(isAdLive));
});
app.post("/api/ads/:id/impression", async (req, res) => {
  const ads = await loadAds();
  if (!ads.some(a => a.id === req.params.id && isAdLive(a))) return res.sendStatus(404);
  const s = adStats.get(req.params.id) || { impressions: 0, clicks: 0 };
  s.impressions++; adStats.set(req.params.id, s);
  res.sendStatus(204);
});
app.post("/api/ads/:id/click", async (req, res) => {
  const ads = await loadAds();
  if (!ads.some(a => a.id === req.params.id && isAdLive(a))) return res.sendStatus(404);
  const s = adStats.get(req.params.id) || { impressions: 0, clicks: 0 };
  s.clicks++; adStats.set(req.params.id, s);
  res.sendStatus(204);
});
// ---------------- FIN RLFF PUBLICITE / ADMIN ----------------

// Démarrer le serveur après le chargement de toutes les routes
app.listen(PORT, () => {
  console.log(`RLFF DOWNLOAD running on port ${PORT}`);
});
