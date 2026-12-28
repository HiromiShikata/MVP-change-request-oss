import type { Meta, StoryObj } from "@storybook/react-vite";

import { AuthLayout } from "./AuthLayout";

const meta = {
  title: "AuthLayout",
  component: AuthLayout,
} satisfies Meta<typeof AuthLayout>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { title: "ログイン", children: null } };
