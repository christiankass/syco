const { Buffer } = require("node:buffer");
const { execFileSync } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { root } = require("./file-system");

/** Fichier que l'appareil photo, le micro ou un autre logiciel aurait produit. Rend son adresse. */
function source(name, content) {
  fs.mkdirSync(path.join(root, "source"), { recursive: true });
  const file = path.join(root, "source", name);
  fs.writeFileSync(file, content);
  return `file://${file}`;
}

module.exports = {
  source,
  /** Image JPEG valide, suivie d'octets quelconques pour dépasser un morceau. */
  image: Buffer.concat([execFileSync("php", ["-r", "imagejpeg(imagecreatetruecolor(800, 600));"]), randomBytes(600_000)]),
  /** En-tête d'un fichier M4A : assez pour que le serveur le reconnaisse. */
  audio: Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypM4A "), Buffer.alloc(4), Buffer.from("M4A mp42"), Buffer.alloc(200)]),
  /** Fichiers gardés dans le dossier privé de l'application. */
  stored: () => { const folder = path.join(root, "documents", "pieces"); return fs.existsSync(folder) ? fs.readdirSync(folder) : []; },
};
