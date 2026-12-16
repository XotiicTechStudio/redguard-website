/** Every call to the backend goes through here: session cookie, CSRF token and one kind of error. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

let csrf = "";
export const setCsrf = (token: string) => { csrf = token; };
let onSignedOut = () => {};
export const whenSignedOut = (callback: () => void) => { onSignedOut = callback; };

async function fail(response: Response): Promise<never> {
  let code = "HTTP_ERROR", message = `The server answered with an error (${response.status}).`;
  try {
    const body = await response.json();
    code = body.error.code; message = body.error.message;
  } catch { /* not JSON */ }
  if (response.status === 401) onSignedOut();
  throw new ApiError(response.status, code, message);
}

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? "GET",
      headers: { ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}), ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "OFFLINE", "Can't reach REDGUARD. Check your connection and try again.");
  }
  if (!response.ok) return fail(response);
  return response.json() as Promise<T>;
}

export interface Upload { id: string; url: string; filename: string; width: number; height: number; bytes: number }

/** XMLHttpRequest, because fetch can't report upload progress. */
export function uploadImage(file: File, purpose: "message" | "icon" | "wall" | "brand", onProgress?: (share: number) => void): Promise<Upload> {
  return new Promise((resolve, reject) => {
    if (file.size > 8 * 1024 * 1024) return reject(new ApiError(413, "TOO_LARGE", "That image is larger than 8 MB."));
    const request = new XMLHttpRequest();
    request.open("POST", "/api/uploads");
    request.setRequestHeader("X-CSRF-Token", csrf);
    request.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    request.onerror = () => reject(new ApiError(0, "OFFLINE", "The upload was interrupted. Please try again."));
    request.onload = () => {
      try {
        const body = JSON.parse(request.responseText);
        if (request.status === 201) resolve(body);
        else reject(new ApiError(request.status, body.error.code, body.error.message));
      } catch { reject(new ApiError(request.status, "HTTP_ERROR", `The upload failed (${request.status}).`)); }
    };
    const form = new FormData();
    form.append("purpose", purpose);
    form.append("file", file);
    request.send(form);
  });
}

export const errorText = (error: unknown) => error instanceof Error ? error.message : "Something went wrong.";
