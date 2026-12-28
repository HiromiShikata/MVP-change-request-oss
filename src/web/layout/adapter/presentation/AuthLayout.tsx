import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";

export function AuthLayout({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted p-4">
      <Card className="grid w-full max-w-sm gap-4 p-6">
        <p className="text-sm text-muted-foreground">改修依頼管理</p>
        <h1 className="text-xl font-semibold">{title}</h1>
        {children}
      </Card>
    </div>
  );
}
