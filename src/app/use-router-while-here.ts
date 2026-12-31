import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * The router for moving on once a save or a scan is done. It stays put when the user has left the screen by then:
 * moving would throw away what they are typing on the next one.
 */
export function useRouterWhileHere() {
  const router = useRouter();
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  return {
    push: (href: string) => {
      if (here.current) router.push(href);
    },
    replace: (href: string) => {
      if (here.current) router.replace(href);
    },
  };
}
