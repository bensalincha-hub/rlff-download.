
const express = require("express");
const path = require("path");
const dns = require("dns").promises;
const net = require("net");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(__dirname));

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

app.listen(PORT, () => {
  console.log(`RLFF DOWNLOAD running on port ${PORT}`);
});

