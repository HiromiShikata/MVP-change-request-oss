import type { Meta, StoryObj } from "@storybook/react-vite";

import { PageHeading } from "./PageHeading";

const meta = {
  title: "PageHeading",
  component: PageHeading,
} satisfies Meta<typeof PageHeading>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { title: "ユーザー" } };
