import type { Meta, StoryObj } from "@storybook/react-vite";

import { FileField } from "./FileField";

const meta = {
  title: "FileField",
  component: FileField,
} satisfies Meta<typeof FileField>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    id: "file",
    name: "file",
    label: "ファイル",
    accept: ".csv,text/csv",
  },
};
