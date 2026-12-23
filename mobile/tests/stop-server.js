module.exports = () => globalThis.__SERVERS__?.forEach((server) => server.kill());
