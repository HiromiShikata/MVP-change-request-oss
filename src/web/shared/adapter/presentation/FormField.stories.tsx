import type { Meta, StoryObj } from "@storybook/react-vite";

import { FormField } from "./FormField";

const meta = {
  title: "FormField",
  component: FormField,
} satisfies Meta<typeof FormField>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { label: "氏名", name: "name", defaultValue: "Owner A" },
};
