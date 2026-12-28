import type { Meta, StoryObj } from "@storybook/react-vite";

import { CheckboxGroup } from "./CheckboxGroup";

const meta = {
  title: "CheckboxGroup",
  component: CheckboxGroup,
} satisfies Meta<typeof CheckboxGroup>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    legend: "所属組織",
    name: "organizationIds",
    options: [{ value: "dev", label: "部門 A" }],
    selected: ["dev"],
    empty: "組織はありません",
  },
};
export const Empty: Story = {
  args: {
    legend: "対象の顧客",
    name: "customerIds",
    options: [],
    selected: [],
    empty: "顧客はまだ登録されていません",
  },
};
