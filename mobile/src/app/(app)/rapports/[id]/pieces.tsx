import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { BackHandler, Text } from "react-native";
import { Attachments } from "@/components/attachments";
import { Button, Card, Field, Notice, Screen } from "@/components/ui";
import { chooseDocuments, choosePhotos, takePhoto } from "@/lib/capture";
import { keep, UnusableFile, type LocalFile } from "@/lib/files";
import { formatDay } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { attachmentsOf, isEditable, MAX_FILES, type LocalReport } from "@/lib/report-store";
import { useReports } from "@/lib/reports";
import { type } from "@/lib/theme";

const MAX_MINUTES = 30;
/** Une voix en mono : environ 0,5 Mo par minute. */
const VOICE = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64_000 };

export default function AttachmentsScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const report = useReports().reports.find((item) => item.id === id);
  if (!report || !isEditable(report)) return <Screen back title={t("report.attachments")}>{report ? <Attachments report={report} /> : null}</Screen>;
  return <Editor report={report} />;
}

function Editor({ report }: { report: LocalReport }) {
  const { t, locale } = useI18n();
  const { store } = useReports();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [recording, setRecording] = useState(false);
  const recorder = useAudioRecorder(VOICE);
  const { durationMillis } = useAudioRecorderState(recorder);
  const items = attachmentsOf(report);
  const room = MAX_FILES - items.length;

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
      if (files) store.addFiles(report.id, files);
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
      setRecording(true);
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
      setRecording(false);
    }
    if (!recorder.uri) throw new Error("Enregistrement vide");
    return [await keep({ uri: recorder.uri, name: `audio-${new Date().toISOString().slice(0, 19).replace(/\D/g, "")}.m4a`, duration_ms })];
  });

  const minutes = Math.floor(durationMillis / 60_000);
  const seconds = String(Math.floor(durationMillis / 1000) % 60).padStart(2, "0");
  return (
    <Screen back={!recording} title={t("report.attachments")} subtitle={t("report.title", { date: formatDay(report.report_date, locale) })}>
      {problem && <Notice tone="bad">{problem}</Notice>}
      {recording ? (
        <Card>
          <Text style={type.title}>{`${minutes}:${seconds}`}</Text>
          <Text style={type.small}>{t("attachment.recording", { minutes: MAX_MINUTES })}</Text>
          <Button variant="primary" label={t("attachment.stop")} pending={busy} onPress={() => void stop()} />
        </Card>
      ) : room > 0 ? (
        <Card>
          <Button variant="primary" label={t("attachment.camera")} pending={busy} onPress={() => void add(takePhoto, t("attachment.no_camera"))} />
          <Button label={t("attachment.photos")} pending={busy} onPress={() => void add(() => choosePhotos(room))} />
          <Button label={t("attachment.record")} pending={busy} onPress={() => void record()} />
          <Button label={t("attachment.document")} pending={busy} onPress={() => void add(() => chooseDocuments(room))} />
          <Text style={type.small}>{t("attachment.hint")}</Text>
        </Card>
      ) : <Notice tone="info">{t("attachment.full", { count: MAX_FILES })}</Notice>}
      {items.length > 0 && (
        <Card>
          <Attachments report={report} footer={(item) => (
            <>
              <Field name={item.id} label={t("attachment.caption")} accessibilityLabel={t("attachment.caption_of", { name: item.media.original_name })} maxLength={500} value={item.caption ?? ""}
                onChangeText={(caption) => store.changeAttachments(report.id, (all) => all.map((other) => (other.id === item.id ? { ...other, caption } : other)))} />
              <Button variant="danger" label={t("attachment.remove")} accessibilityLabel={t("attachment.remove_of", { name: item.media.original_name })}
                onPress={() => store.changeAttachments(report.id, (all) => all.filter((other) => other.id !== item.id))} />
            </>
          )} />
        </Card>
      )}
    </Screen>
  );
}
