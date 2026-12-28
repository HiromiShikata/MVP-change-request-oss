import type { Meta, StoryObj } from "@storybook/react-vite";

import { AppLink } from "./AppLink";

const meta = {
  title: "AppLink",
  component: AppLink,
} satisfies Meta<typeof AppLink>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { href: "/users", children: "ユーザー" },
};
