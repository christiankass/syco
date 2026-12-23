const { defineConfig } = require("eslint/config");
const expo = require("eslint-config-expo/flat");

module.exports = defineConfig([expo, { ignores: ["dist/*", ".expo/*", "android/*", "ios/*"] }, { files: ["tests/*.js"], languageOptions: { globals: { jest: "readonly", __dirname: "readonly" } } }]);
