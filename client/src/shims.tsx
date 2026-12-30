// Local replacements for the small pieces of the original hosted runtime
// the client used. Behaviour is kept the same; nothing here talks to any
// external service.

/** Top safe-area spacer (notch / status-bar inset on mobile browsers). */
export function SafeAreaTopScrim({ backgroundColor }: { backgroundColor?: string }) {
  return (
    <div
      aria-hidden="true"
      style={{
        height: "env(safe-area-inset-top, 0px)",
        backgroundColor: backgroundColor ?? "transparent",
      }}
    />
  );
}

/** Chunked base64 encoding (safe for multi-MB PDF uploads). */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * PDF viewer: the browser's built-in PDF renderer in an iframe.
 * (The hosted version used a custom viewer; the download / open-in-new-tab
 * buttons beside it are unchanged.)
 */
export function PdfViewer({
  src,
  ariaLabel,
  className,
}: {
  src: string;
  ariaLabel?: string;
  className?: string;
}) {
  return <iframe src={src} title={ariaLabel ?? "PDF document"} className={className} />;
}

/**
 * Form-field props helper. The hosted build generated input attributes
 * (name/autocomplete hints) from the action schemas at compile time; the
 * inputs already carry explicit aria-labels, types and autocomplete
 * attributes in JSX, so standalone this returns empty props for any
 * FIELDS.<action>.<field> access.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function actionFields<T = unknown>(): any {
  const empty: Record<string, unknown> = {};
  const proxy: unknown = new Proxy(empty, {
    get: (_target, prop) => {
      if (prop === Symbol.iterator) return undefined;
      return proxy;
    },
  });
  return proxy as T;
}
