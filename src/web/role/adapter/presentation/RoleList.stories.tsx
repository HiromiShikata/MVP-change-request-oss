import type { Meta, StoryObj } from "@storybook/react-vite";

import {
  storyPermissionScopes,
  storyRoles,
} from "../../../shared/adapter/presentation/storyData";
import { RoleList } from "./RoleList";

const meta = {
  title: "RoleList",
  component: RoleList,
} satisfies Meta<typeof RoleList>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    roles: storyRoles,
    permissionScopes: storyPermissionScopes,
    editable: true,
  },
};
