import type { Meta, StoryObj } from "@storybook/react-vite";

import { FormStatus } from "./FormStatus";

const meta = {
  title: "FormStatus",
  component: FormStatus,
} satisfies Meta<typeof FormStatus>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Saved: Story = { args: { message: "保存しました" } };
export const Failed: Story = {
  args: {
    failure: {
      message: "見出し行が違うため読み込めません",
      rows: [{ line: 1, message: "見出しは code,name にしてください" }],
    },
  },
};
