import { Capacitor, registerPlugin } from '@capacitor/core';
import { base64ToProfilePhotoFile } from './profileMedia';

type NativePhotoPickResult = {
  cancelled?: boolean;
  base64?: string;
  mimeType?: string;
  fileName?: string;
  size?: number;
};

type ProfilePhotoPickerPluginContract = {
  pickImage(): Promise<NativePhotoPickResult>;
};

const NativeProfilePhotoPicker = registerPlugin<ProfilePhotoPickerPluginContract>('ProfilePhotoPicker');

export type NativeImagePickOutcome =
  | { status: 'picked'; file: File }
  | { status: 'cancelled' }
  | { status: 'fallback_to_web_input' }
  | { status: 'error'; message: string };

export async function pickProfilePhotoFromNativeAndroid(): Promise<NativeImagePickOutcome> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return { status: 'fallback_to_web_input' };
  }

  try {
    if (!Capacitor.isPluginAvailable('ProfilePhotoPicker')) {
      return { status: 'fallback_to_web_input' };
    }

    const result = await NativeProfilePhotoPicker.pickImage();
    if (!result || result.cancelled) {
      return { status: 'cancelled' };
    }

    const converted = base64ToProfilePhotoFile({
      base64: result.base64,
      mimeType: result.mimeType,
      fileName: result.fileName,
    });

    if (!converted.file) {
      return {
        status: 'error',
        message: converted.error || 'Selected image could not be processed.',
      };
    }

    return { status: 'picked', file: converted.file };
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : String(err || '');
    if (/UNIMPLEMENTED|not implemented/i.test(rawMessage)) {
      return { status: 'fallback_to_web_input' };
    }
    return {
      status: 'error',
      message: rawMessage || 'Could not open the Android photo picker. Please try again.',
    };
  }
}
