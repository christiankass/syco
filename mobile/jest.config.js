module.exports = {
  preset: "jest-expo",
  testEnvironment: "./tests/node-with-fetch.js",
  setupFiles: ["./tests/setup.js"],
  globalSetup: "./tests/start-server.js",
  globalTeardown: "./tests/stop-server.js",
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/src/$1" },
  maxWorkers: 1, // les essais partagent un serveur et une base
  testTimeout: 30_000,
};
