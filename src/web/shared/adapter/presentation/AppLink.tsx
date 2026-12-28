import type { ComponentProps, MouseEvent } from "react";

import { navigate } from "./navigation";

export function AppLink({
  href,
  onClick,
  ...props
}: ComponentProps<"a"> & { href: string }) {
  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.button === 0 && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      navigate(href);
    }
  };
  return <a href={href} onClick={follow} {...props} />;
}
