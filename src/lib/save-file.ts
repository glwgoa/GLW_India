import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Save a generated file. In a browser this is a normal download. The Android app's
 * WebView ignores browser downloads, so there the file is written to the app's cache
 * and handed to the share sheet (Save to Files, WhatsApp, Gmail, …).
 */
export async function saveFile(filename: string, blob: Blob) {
  if (
    Capacitor.isNativePlatform() &&
    Capacitor.isPluginAvailable("Filesystem") &&
    Capacitor.isPluginAvailable("Share")
  ) {
    const { uri } = await Filesystem.writeFile({
      path: filename,
      data: await blobToBase64(blob),
      directory: Directory.Cache,
    });
    try {
      await Share.share({ title: filename, files: [uri], dialogTitle: `Save or share ${filename}` });
    } catch (e) {
      // Closing the share sheet without picking an app is not an error.
      if (!/cancel/i.test(e instanceof Error ? e.message : String(e))) throw e;
    }
    return;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
