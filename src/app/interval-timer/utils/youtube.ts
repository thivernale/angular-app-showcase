const YOUTUBE_URL_PATTERNS = [
  /^https?:\/\/(?:www\.|m\.)?youtube\.com\/watch\?(?:.*&)?v=([\w-]{11})(?:&.*)?$/,
  /^https?:\/\/(?:www\.|m\.)?youtube\.com\/shorts\/([\w-]{11})(?:\?.*)?$/,
  /^https?:\/\/(?:www\.|m\.)?youtube\.com\/embed\/([\w-]{11})(?:\?.*)?$/,
  /^https?:\/\/youtu\.be\/([\w-]{11})(?:\?.*)?$/,
];

export function extractYouTubeVideoId(url: string): string | null {
  for (const pattern of YOUTUBE_URL_PATTERNS) {
    const match = url.match(pattern);
    if (match) {
      return match[1];
    }
  }
  return null;
}

/** Reads the `t` or `start` timestamp (`148`, `150s`, `1h2m3s`) in seconds; 0 when absent or invalid. */
export function extractYouTubeStartSeconds(url: string): number {
  const timestamp = url.match(/[?&](?:t|start)=([^&#]*)/)?.[1] ?? '';
  const parts = timestamp.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  if (!parts) {
    return 0;
  }
  const [hours, minutes, seconds] = parts.slice(1).map((part) => Number(part ?? 0));
  return hours * 3600 + minutes * 60 + seconds;
}
