import { useCallback, useEffect, useState } from "react";
import { API_BASE_URL } from "../config/api";
import { getAuthToken, invalidateRejectedSession } from "./authService";

const empty = [];
export function useAgencyFeed(actor) {
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!actor) return;
    const token = getAuthToken();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    let active = true;
    async function read() {
      try {
        if (!token) throw Error();
        const response = await fetch(API_BASE_URL + "/agency/matching", {
          cache: "no-store", signal: controller.signal, headers: { Authorization: "Bearer " + token },
        });
        if (response.status === 401 && active) invalidateRejectedSession(token);
        if (!response.ok) throw Error();
        const data = await response.json();
        if (getAuthToken() !== token || data?.ok !== true || data.version !== "ME06" ||
            data.actorId !== actor || !Array.isArray(data.spaces) || !Array.isArray(data.full) ||
            !Array.isArray(data.allowedStarts) || !Array.isArray(data.quota?.unlocked) ||
            data.quota.matchingVersion !== "ME04" || data.quota.contactGuard !== "ME05") throw Error();
        if (active) setState({ actor, revision, data });
      } catch {
        if (active) setState({ actor, revision, failed: true });
      } finally { clearTimeout(timeout); }
    }
    read();
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [actor, revision]);
  useEffect(() => {
    const events = ["focus", "fazajoo:spaces-changed"];
    events.forEach(name => window.addEventListener(name, refresh));
    return () => events.forEach(name => window.removeEventListener(name, refresh));
  }, [refresh]);
  const current = actor && state?.actor === actor && state.revision === revision ? state : null;
  return { refresh, feed: current?.data, parkings: current?.data?.spaces || empty,
    failed: !actor || !!current?.failed, loading: !!actor && !current };
}
