import { useEffect, useState } from "react";

const NAVIGATE_EVENT = "app:navigate";

export function useLocationPath(): { pathname: string; search: string } {
  const read = () => ({
    pathname: window.location.pathname,
    search: window.location.search,
  });
  const [location, setLocation] = useState(read);
  useEffect(() => {
    const update = () =>
      setLocation({
        pathname: window.location.pathname,
        search: window.location.search,
      });
    window.addEventListener("popstate", update);
    window.addEventListener(NAVIGATE_EVENT, update);
    return () => {
      window.removeEventListener("popstate", update);
      window.removeEventListener(NAVIGATE_EVENT, update);
    };
  }, []);
  return location;
}
