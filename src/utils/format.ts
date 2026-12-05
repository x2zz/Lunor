export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTimestamp(ts: number): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleTimeString();
  }
}

export function deriveScriptLabel(code: string, fallback = 'script.lua'): string {
  const lines = code.split(/\r\n|\r|\n/);
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('--')) {
      const clean = trimmed.replace(/^--+\s*/, '').trim();
      if (clean.length > 0) {
        return clean.length > 42 ? `${clean.slice(0, 42)}…` : clean;
      }
    }
    return trimmed.length > 42 ? `${trimmed.slice(0, 42)}…` : trimmed;
  }
  return fallback;
}
