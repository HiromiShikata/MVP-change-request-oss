import { Pencil, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import type { Organization } from "../../../shared/domain/types";

export function OrganizationList({
  organizations,
  onEdit,
  onDelete,
}: {
  organizations: Organization[];
  onEdit: (organization: Organization) => void;
  onDelete: (organization: Organization) => void;
}) {
  return (
    <Card>
      <ul className="divide-y divide-border">
        {organizations.map((organization) => (
          <li
            key={organization.id}
            className="flex items-center justify-between gap-3 p-4"
          >
            <span className="min-w-0">
              <span className="block font-medium">{organization.name}</span>
              <span className="block text-sm text-muted-foreground">
                {organization.code}
              </span>
            </span>
            <span className="flex shrink-0 gap-1">
              <Button
                variant="ghost"
                aria-label={`${organization.name} を編集`}
                onClick={() => onEdit(organization)}
              >
                <Pencil />
              </Button>
              <Button
                variant="ghost"
                aria-label={`${organization.name} を削除`}
                onClick={() => onDelete(organization)}
              >
                <Trash2 />
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
