const express = require("express");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

app.get("/", (req, res) => {
  res.send("RLFF DOWNLOAD SERVER IS RUNNING!");
});

app.get("/resolve", (req, res) => {
  const link = req.query.url;

  if (!link) {
    return res.status(400).json({
      error: "Aucun lien fourni"
    });
  }

  try {
    const url = new URL(link);

    const allowed =
      url.hostname === "vm.tiktok.com" ||
      url.hostname === "vt.tiktok.com" ||
      url.hostname === "tiktok.com" ||
      url.hostname.endsWith(".tiktok.com");

    if (!allowed || url.protocol !== "https:") {
      return res.status(400).json({
        error: "Lien TikTok invalide"
      });
    }

    res.json({
      message: "Lien TikTok reconnu",
      originalLink: link,
      note: "Résolution automatique à ajouter"
    });

  } catch (error) {
    res.status(400).json({
      error: "Adresse incorrecte"
    });
  }
});

app.listen(PORT, () => {
  console.log(`RLFF DOWNLOAD running on port ${PORT}`);
});
