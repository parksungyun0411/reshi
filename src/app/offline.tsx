"use client";

import { useEffect, useSyncExternalStore } from "react";

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** Registers the service worker (production only, it would serve stale files to `next dev`) and shows the offline notice. */
export function Offline() {
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const installed = navigator.serviceWorker.controller !== null;
    navigator.serviceWorker
      .register("/sw.js")
      .then((registration) => {
        // The first install downloads the pages itself; later starts pick up a newer build.
        if (installed) registration.active?.postMessage("refresh");
      })
      .catch((cause) => console.warn("오프라인 저장을 켜지 못했습니다.", cause));
  }, []);

  if (online) return null;
  return (
    <p role="status" className="bg-slate-800 px-4 py-2 text-center text-xs text-white">
      오프라인입니다. 저장된 기록은 보고 고칠 수 있고, 영수증 인식과 환율 조회는 연결된 뒤에 됩니다.
    </p>
  );
}
