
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
  "https://rlff-download.onrender.com/auth/tiktok/callback";
// Stockage temporaire des connexions TikTok
const tiktokSessions = new Map();
app.use(express.json());
app.use(express.static(__dirname));
// ROBOTS.TXT
app.get("/robots.txt", (req, res) => {
  res.type("text/plain").send(
    "User-agent: *\n" +
    "Allow: /\n\n" +
    "Sitemap: https://rlff-download-3.onrender.com/sitemap.xml\n"
  );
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

// Démarrer le serveur après le chargement de toutes les routes
app.listen(PORT, () => {
  console.log(`RLFF DOWNLOAD running on port ${PORT}`);
});
