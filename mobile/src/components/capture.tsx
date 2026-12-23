import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { useEffect, useState } from "react";
import { BackHandler, Text } from "react-native";
import { chooseDocuments, choosePhotos, takePhoto } from "@/lib/capture";
import { keep, UnusableFile, type LocalFile } from "@/lib/files";
import { useI18n } from "@/lib/i18n";
import { type } from "@/lib/theme";
import { Button, Card, Notice } from "./ui";

const MAX_MINUTES = 30;
/** Une voix en mono : environ 0,5 Mo par minute. */
const VOICE = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64_000 };

/** Photo, galerie, voix ou document, pour un rapport ou un message. */
export function Capture({ room, onAdd, onRecording }: { room: number; onAdd: (files: LocalFile[]) => void; onRecording: (recording: boolean) => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [recording, setRecording] = useState(false);
  const change = (next: boolean) => {
    setRecording(next);
    onRecording(next); // l'écran retire son bouton Retour
  };
  const recorder = useAudioRecorder(VOICE);
  const { durationMillis } = useAudioRecorderState(recorder);

  // Quitter l'écran perdrait l'enregistrement en cours
  useEffect(() => {
    if (!recording) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => back.remove();
  }, [recording]);

  async function add(pick: () => Promise<LocalFile[] | null>, denied?: string) {
    setBusy(true);
    setProblem(undefined);
    try {
      const files = await pick();
      if (files) onAdd(files);
      else setProblem(denied);
    } catch (failure) {
      setProblem(failure instanceof UnusableFile ? t(failure.reason === "type" ? "attachment.type" : "attachment.size", { name: failure.file }) : t("attachment.failed"));
    } finally {
      setBusy(false);
    }
  }

  async function record() {
    setProblem(undefined);
    if (!(await requestRecordingPermissionsAsync()).granted) return setProblem(t("attachment.no_microphone"));
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record({ forDuration: MAX_MINUTES * 60 });
      change(true);
    } catch {
      setProblem(t("attachment.failed"));
    }
  }

  const stop = () => add(async () => {
    const duration_ms = Math.round(durationMillis);
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false });
    } finally {
      change(false);
    }
    if (!recorder.uri) throw new Error("Enregistrement vide");
    return [await keep({ uri: recorder.uri, name: `audio-${new Date().toISOString().slice(0, 19).replace(/\D/g, "")}.m4a`, duration_ms })];
  });

  const minutes = Math.floor(durationMillis / 60_000);
  const seconds = String(Math.floor(durationMillis / 1000) % 60).padStart(2, "0");
  return (
    <>
      {problem && <Notice tone="bad">{problem}</Notice>}
      {recording ? (
        <Card>
          <Text style={type.title}>{`${minutes}:${seconds}`}</Text>
          <Text style={type.small}>{t("attachment.recording", { minutes: MAX_MINUTES })}</Text>
          <Button variant="primary" label={t("attachment.stop")} pending={busy} onPress={() => void stop()} />
        </Card>
      ) : (
        <Card>
          <Button variant="primary" label={t("attachment.camera")} pending={busy} onPress={() => void add(takePhoto, t("attachment.no_camera"))} />
          <Button label={t("attachment.photos")} pending={busy} onPress={() => void add(() => choosePhotos(room))} />
          <Button label={t("attachment.record")} pending={busy} onPress={() => void record()} />
          <Button label={t("attachment.document")} pending={busy} onPress={() => void add(() => chooseDocuments(room))} />
          <Text style={type.small}>{t("attachment.hint")}</Text>
        </Card>
      )}
    </>
  );
}
