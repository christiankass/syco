const fs = require("node:fs");
const path = require("node:path");
const { Buffer } = require("node:buffer");
const { pathToFileURL, fileURLToPath } = require("node:url");

/** Dossiers et fichiers du téléphone, dans un dossier temporaire de Node. */
const root = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "syco-telephone-"));
const toPath = (parts) => path.join(...parts.map((part) => (typeof part === "string" ? (part.startsWith("file:") ? fileURLToPath(part) : part) : part.path)));

class Entry {
  constructor(...parts) { this.path = toPath(parts); }
  get uri() { return pathToFileURL(this.path).href; }
  get name() { return path.basename(this.path); }
  get exists() { return fs.existsSync(this.path); }
  delete() { fs.rmSync(this.path, { recursive: true }); }
}
class Directory extends Entry {
  create() { fs.mkdirSync(this.path, { recursive: true }); }
  list() { return fs.readdirSync(this.path).map((name) => new File(this, name)); }
}
class File extends Entry {
  get size() { return fs.statSync(this.path).size; }
  async copy(target) { fs.copyFileSync(this.path, target.path); }
  async bytes() { return new Uint8Array(fs.readFileSync(this.path)); }
  async preview(options) { File.previews.push({ ...options, bytes: fs.readFileSync(this.path) }); }
  open() {
    const descriptor = fs.openSync(this.path, "r");
    return {
      offset: 0,
      async readBytes(length) {
        const bytes = new Uint8Array(length);
        return bytes.subarray(0, fs.readSync(descriptor, bytes, 0, length, this.offset));
      },
      close: () => fs.closeSync(descriptor),
    };
  }
  static previews = [];
  static async downloadFileAsync(url, target) {
    const response = await globalThis.nodeFetch(url);
    if (!response.ok) throw new Error(`Téléchargement refusé : ${response.status}`);
    fs.writeFileSync(target.path, Buffer.from(await response.arrayBuffer()));
    return target;
  }
}
module.exports = { Directory, File, Paths: { document: new Directory(root, "documents"), cache: new Directory(root, "cache") }, root };
