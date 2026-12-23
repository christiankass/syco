const NativeEnvironment = require("jest-expo/src/preset/nativeEnvironment");

/** Expo remplace fetch par une version qui n'envoie rien hors d'un téléphone : on garde celle de Node. */
module.exports = class extends NativeEnvironment {
  constructor(...args) {
    super(...args);
    this.global.nodeFetch = fetch;
    this.global.WebSocket = WebSocket; // pareil pour le temps réel
  }
};
