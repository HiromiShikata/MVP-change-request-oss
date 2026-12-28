import type { Meta, StoryObj } from "@storybook/react-vite";

import { SessionCreateForm } from "./SessionCreateForm";

const meta = {
  title: "SessionCreateForm",
  component: SessionCreateForm,
} satisfies Meta<typeof SessionCreateForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { pending: false, failure: null, onSubmit: () => {} },
};
export const Failed: Story = {
  args: {
    pending: false,
    failure: { message: "メールアドレスかパスワードが違います", rows: [] },
    onSubmit: () => {},
  },
};
