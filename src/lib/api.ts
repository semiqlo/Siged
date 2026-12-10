export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    formData?: FormData;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};

  let fetchBody: BodyInit | undefined;
  if (options.formData) {
    fetchBody = options.formData;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    fetchBody = JSON.stringify(options.body);
  }

  const res = await fetch(`/api${path}`, {
    method: options.method || 'GET',
    headers,
    body: fetchBody,
  });

  if (!res.ok) {
    let errorMsg = `Error de servidor (${res.status})`;
    try {
      const payload = (await res.json()) as { error?: string };
      if (payload.error) errorMsg = payload.error;
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(errorMsg, res.status);
  }

  return (await res.json()) as T;
}

export async function apiDownloadFile(path: string, fallbackName: string): Promise<void> {
  const res = await fetch(`/api${path}`);
  if (!res.ok) {
    let msg = 'No fue posible descargar el archivo.';
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new ApiError(msg, res.status);
  }

  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const fileName = match ? decodeURIComponent(match[1]) : fallbackName;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
