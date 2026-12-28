import type { Meta, StoryObj } from "@storybook/react-vite";

import { TenantList } from "./TenantList";

const meta = {
  title: "TenantList",
  component: TenantList,
} satisfies Meta<typeof TenantList>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    tenants: [
      {
        id: "example",
        name: "Example Co., Ltd.",
        status: "active",
        userCount: 2,
        createdAt: "2026-12-26T00:00:00.000Z",
      },
    ],
    onStatusChange: () => {},
  },
};
