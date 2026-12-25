import { useState, useEffect } from "react";
import { API_BASE_URL } from "../config/api";
import { getAuthToken } from "../services/authService";

// Never send authorization to an origin supplied by an image URL.
export function previewPath(src) {
  if (!src) return null;
  try {
    const { pathname } = new URL(src, "http://localhost");
    const path = decodeURIComponent(pathname);
    const match = path.match(/\/api\/uploads\/ad-image\/([\da-f-]{36})\/([\da-f-]{36}\.(?:jpe?g|png|webp))$/i);
    return match ? API_BASE_URL + "/uploads/ad-image-preview/" + match[1] + "/" + match[2] : null;
  } catch { return null; }
}

export function useOwnerImage(src) {
  const path = previewPath(src);
  const [preview, setPreview] = useState(null);
  const token = path ? getAuthToken() : null;
  useEffect(() => {
    if (!path || !token) return;
    const controller = new AbortController();
    let url;
    fetch(path, {
      headers: { Authorization: "Bearer " + token },
      signal: controller.signal, cache: "no-store", redirect: "error",
    }).then(async response => {
      if (!response.ok) return;
      const data = await response.blob();
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(data);
      setPreview({path, token, url});
    }).catch(() => { /* Keep the fallback alt text on a failed or cancelled preview. */ });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, token]);
  if (!path) return src;
  return preview?.path === path && preview.token === token ? preview.url : undefined;
}
export default function OwnerImage({src, alt, ...props}) {
  const preview = useOwnerImage(src);
  return <img {...props} alt={alt} src={preview} />;
}
