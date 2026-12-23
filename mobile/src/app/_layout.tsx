// Un import par graisse : l'index du paquet embarquerait les 18 polices (6 Mo)
import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { Inter_700Bold } from "@expo-google-fonts/inter/700Bold";
import { useFonts } from "@expo-google-fonts/inter/useFonts";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { SessionProvider, useSession } from "@/lib/session";

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fonts, fontError] = useFonts({ Inter_400Regular, Inter_600SemiBold, Inter_700Bold });
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  const drawn = ready && (fonts || fontError !== null); // sans la police, celle du téléphone suffit

  useEffect(() => {
    if (drawn) void SplashScreen.hideAsync();
  }, [drawn]);

  return (
    <SessionProvider onReady={onReady}>
      <StatusBar style="dark" />
      <Routes />
    </SessionProvider>
  );
}

function Routes() {
  const { me } = useSession();
  const locked = me?.two_factor_required === true;
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={me !== null && !locked}><Stack.Screen name="(app)" /></Stack.Protected>
      <Stack.Protected guard={locked}><Stack.Screen name="proteger" /></Stack.Protected>
      <Stack.Protected guard={me === null}>
        <Stack.Screen name="connexion" />
        <Stack.Screen name="mot-de-passe-oublie" />
      </Stack.Protected>
    </Stack>
  );
}
