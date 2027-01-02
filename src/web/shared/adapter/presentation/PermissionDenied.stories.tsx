import type { Meta, StoryObj } from "@storybook/react-vite";

import { PermissionDenied } from "./PermissionDenied";

const meta = {
  title: "PermissionDenied",
  component: PermissionDenied,
} satisfies Meta<typeof PermissionDenied>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
