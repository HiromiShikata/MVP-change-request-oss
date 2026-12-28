import type { Meta, StoryObj } from "@storybook/react-vite";

import { DataState } from "./DataState";

const meta = {
  title: "DataState",
  component: DataState,
} satisfies Meta<typeof DataState>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Loading: Story = {
  args: { loading: true, error: null, empty: false, emptyText: "" },
};
export const Empty: Story = {
  args: {
    loading: false,
    error: null,
    empty: true,
    emptyText: "組織はありません",
  },
};
