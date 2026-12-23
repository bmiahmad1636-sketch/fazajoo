import { useEffect, useRef, useState } from "react";

export function useAgencyNetwork(snapshot, requested) {
  const [result,setResult] = useState(null);
  const workerRef = useRef(null);
  const sent = useRef(1);
  useEffect(() => {
    if (!snapshot) return;
    let worker;
    let disposed = false;
    const fail = () => {
      if (disposed) return;
      worker?.terminate();
      workerRef.current = null;
      setResult({snapshot, failed:true});
    };
    try {
      worker = new Worker(new URL("./agencyNetworkME08.worker.js", import.meta.url), {type:"module"});
      workerRef.current = worker;
      sent.current = 1;
      worker.onerror = fail;
      worker.onmessageerror = fail;
      worker.onmessage = ({data}) => {
        if (!disposed && workerRef.current === worker && data.requested === sent.current) setResult({snapshot,...data});
      };
      worker.postMessage({feed:snapshot, page:1});
    } catch { fail(); }
    return () => {
      disposed = true;
      worker?.terminate();
      workerRef.current = null;
    };
  },[snapshot]);
  useEffect(() => {
    // Compare with the last request, even if a previous reply is still in flight.
    if (workerRef.current && sent.current !== requested) {
      sent.current = requested;
      workerRef.current.postMessage({page:requested});
    }
  },[snapshot, requested]);
  if (!snapshot || result?.snapshot !== snapshot) return {};
  return {total:result.total,failed:result.failed,visible:result.requested===requested ? result.visible : null};
}
