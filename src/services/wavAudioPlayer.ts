let activeRadioAudio: HTMLAudioElement | null = null;
let activeRadioUrl: string | null = null;

export function stopWavPlayback(): void {
  if (activeRadioAudio) {
    try {
      activeRadioAudio.pause();
      activeRadioAudio.currentTime = 0;
    } catch {
      // ignore stop errors
    }
    activeRadioAudio = null;
  }
  if (activeRadioUrl) {
    try {
      URL.revokeObjectURL(activeRadioUrl);
    } catch {
      // ignore revoke errors
    }
    activeRadioUrl = null;
  }
}

export function base64WavToBlobUrl(base64: string, mimeType = 'audio/wav'): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
  return URL.createObjectURL(blob);
}

export async function playBase64Wav(params: {
  base64: string;
  mimeType?: string;
  rate?: number;
  volume?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (reason: string) => void;
}): Promise<{ started: boolean; blobUrl: string; errorDetail: string | null }> {
  stopWavPlayback();
  const blobUrl = base64WavToBlobUrl(params.base64, params.mimeType ?? 'audio/wav');
  activeRadioUrl = blobUrl;
  const audio = new Audio(blobUrl);
  audio.playbackRate = Math.min(Math.max(params.rate ?? 1.0, 0.7), 1.5);
  audio.volume = Math.min(Math.max(params.volume ?? 1.0, 0), 1);
  activeRadioAudio = audio;

  audio.onplay = () => params.onStart?.();
  audio.onended = () => {
    activeRadioAudio = null;
    params.onEnd?.();
  };
  audio.onerror = () => {
    activeRadioAudio = null;
    params.onError?.('Failed to decode WAV audio buffer.');
    params.onEnd?.();
  };

  try {
    await audio.play();
    return { started: true, blobUrl, errorDetail: null };
  } catch (err) {
    const msg = `Browser autoplay blocked or audio output error: ${(err as Error).message}`;
    params.onError?.(msg);
    return { started: false, blobUrl, errorDetail: msg };
  }
}
