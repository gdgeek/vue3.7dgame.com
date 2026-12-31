import { isAxiosError } from "axios";

export function errorMessage(cause: unknown, fallback: string) {
  if (isAxiosError<{ message?: string }>(cause)) {
    return cause.response?.data?.message || fallback;
  }
  return fallback;
}

export function downloadJson(filename: string, contents: unknown) {
  const blob = new Blob([JSON.stringify(contents, null, 2) + "\n"], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
