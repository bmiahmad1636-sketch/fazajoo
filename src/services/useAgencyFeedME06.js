import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE_URL } from "../config/api";
import { getAuthToken, invalidateRejectedSession } from "./authService";

const empty = [];
const validRevision = value => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
export function useAgencyFeed(actor) {
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);
  const [state, setState] = useState(null);
  const [check, setCheck] = useState(0);
  const prior = useRef(null);
  const revalidate = useCallback(() => setCheck(n => n + 1), []);
  useEffect(() => {
    if (!actor) { prior.current = null; return; }
    const token = getAuthToken();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    let active = true;
    async function read(suffix) {
      const response = await fetch(API_BASE_URL + "/agency/matching" + suffix, {
        cache: "no-store", signal: controller.signal, headers: { Authorization: "Bearer " + token },
      });
      if (response.status === 401 && active) invalidateRejectedSession(token);
      if (!response.ok) throw Error();
      const data = await response.json();
      if (!active || getAuthToken() !== token || data?.ok !== true ||
          data.version !== "ME06" || data.actorId !== actor || !validRevision(data.revision)) throw Error();
      return data;
    }
    async function load() {
      try {
        if (!token) throw Error();
        const previous = prior.current;
        let data;
        // Tab switches must recheck consent, blocks and capacity. Reuse an
        // in-memory snapshot only on positive confirmation by this same actor.
        if (previous?.actor === actor && previous.revision === revision && previous.token === token) {
          const proof = await read("/revision");
          if (proof.revision === previous.data.revision) data = previous.data;
        }
        if (!data) data = await read("");
        if (!Array.isArray(data.spaces) || !Array.isArray(data.full) || !Array.isArray(data.allowedStarts) ||
            !Array.isArray(data.quota?.unlocked) || data.quota.matchingVersion !== "ME04" ||
            data.quota.contactGuard !== "ME05") throw Error();
        if (active) {
          prior.current = {actor, revision, token, data};
          setState({actor, revision, check, data});
        }
      } catch {
        if (active) {
          prior.current = null;
          setState({actor, revision, check, failed:true});
        }
      } finally { clearTimeout(timeout); }
    }
    load();
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [actor, revision, check]);
  useEffect(() => {
    const events = ["focus", "fazajoo:spaces-changed"];
    events.forEach(name => window.addEventListener(name, refresh));
    return () => events.forEach(name => window.removeEventListener(name, refresh));
  }, [refresh]);
  const current = actor && state?.actor === actor && state.revision === revision ? state : null;
  const waiting = !current || current.check !== check;
  // Retain the computation while checking. The dashboard hides the old data
  // (including quota/status) until the server confirms the revision.
  return { refresh, revalidate, snapshot: current?.data, feed: waiting ? null : current.data,
    parkings: current?.data?.spaces || empty, failed: !actor || !!current?.failed, loading: !!actor && waiting };
}
