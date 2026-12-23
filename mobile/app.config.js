/**
 * Complète app.json avec ce qui dépend du poste de compilation.
 * GOOGLE_SERVICES_JSON : chemin du google-services.json de Firebase, pour les alertes sur Android.
 * SYCO_IOS_PUSH=1 : alertes sur iPhone, une fois l'identifiant déclaré avec « Push Notifications » chez Apple.
 */
module.exports = ({ config }) => {
  const google = process.env.GOOGLE_SERVICES_JSON;
  const apple = process.env.SYCO_IOS_PUSH === "1";
  return {
    ...config,
    android: { ...config.android, ...(google && { googleServicesFile: google }) },
    plugins: [...config.plugins, ["expo-notifications", {
      icon: "./assets/icon-foreground.png", color: "#0A58CA", defaultChannel: "default", mode: "production", enableRemoteNotifications: apple,
    }]],
    extra: { ...config.extra, push: [google && "android", apple && "ios"].filter(Boolean) },
  };
};
