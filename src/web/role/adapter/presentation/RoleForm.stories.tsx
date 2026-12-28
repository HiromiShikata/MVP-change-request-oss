import type { Meta, StoryObj } from "@storybook/react-vite";

import { storyPermissionScopes } from "../../../shared/adapter/presentation/storyData";
import { RoleForm } from "./RoleForm";

const meta = {
  title: "RoleForm",
  component: RoleForm,
} satisfies Meta<typeof RoleForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Create: Story = {
  args: {
    role: null,
    permissionScopes: storyPermissionScopes,
    customers: [],
    pending: false,
    failure: null,
    onSubmit: () => {},
  },
};
