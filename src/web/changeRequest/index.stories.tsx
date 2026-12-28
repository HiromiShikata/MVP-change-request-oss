import type { Meta, StoryObj } from "@storybook/react-vite";
import { App } from "./index";
export default { title: "ChangeRequest/App", component: App } satisfies Meta<
  typeof App
>;
export const Default: StoryObj<typeof App> = {
  args: {
    actor: {
      id: "owner",
      name: "Owner A",
      email: "owner@example.com",
      tenantId: "tenant",
      tenantName: "Example Co., Ltd.",
      isSuperAdmin: false,
      isOwner: true,
      permissions: [],
    },
  },
};
