import * as DocumentPicker from "expo-document-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { TYPES, keep, type LocalFile } from "./files";

/** Assez pour lire un registre photographié, et environ dix fois plus léger que l'original. */
const LONGEST_SIDE = 2048;

/** Réduit la photo et la réécrit en JPEG, sans les données cachées de l'appareil, dont la position GPS. */
async function shrink({ uri, width, height }: ImagePicker.ImagePickerAsset, name: string): Promise<LocalFile> {
  const context = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > LONGEST_SIDE) context.resize(width >= height ? { width: LONGEST_SIDE } : { height: LONGEST_SIDE });
  const image = await context.renderAsync();
  const { uri: small } = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
  return keep({ uri: small, name });
}

/** Null si la personne refuse l'accès à l'appareil photo. */
export async function takePhoto(): Promise<LocalFile[] | null> {
  if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) return null;
  const { assets } = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"] });
  return Promise.all((assets ?? []).map((asset) => shrink(asset, `photo-${new Date().toISOString().slice(0, 19).replace(/\D/g, "")}.jpg`)));
}

export async function choosePhotos(limit: number): Promise<LocalFile[]> {
  const { assets } = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: limit });
  const files: LocalFile[] = [];
  // L'une après l'autre : plusieurs photos ouvertes ensemble épuisent la mémoire d'un petit téléphone
  for (const asset of (assets ?? []).slice(0, limit)) files.push(await shrink(asset, `${(asset.fileName ?? "photo").replace(/\.\w+$/, "")}.jpg`));
  return files;
}

export async function chooseDocuments(limit: number): Promise<LocalFile[]> {
  const types = Object.values(TYPES).filter(([kind]) => kind !== "image").map(([, mime]) => mime);
  const { assets } = await DocumentPicker.getDocumentAsync({ type: [...new Set(types)], multiple: true, copyToCacheDirectory: true });
  const files: LocalFile[] = [];
  for (const { uri, name, lastModified } of (assets ?? []).slice(0, limit)) files.push(await keep({ uri, name, captured_at: lastModified ? new Date(lastModified).toISOString() : undefined }));
  return files;
}
