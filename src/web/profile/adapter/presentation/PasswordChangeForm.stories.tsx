import type { Meta, StoryObj } from "@storybook/react-vite";

import { PasswordChangeForm } from "./PasswordChangeForm";

const meta = {
  title: "PasswordChangeForm",
  component: PasswordChangeForm,
} satisfies Meta<typeof PasswordChangeForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { pending: false, failure: null, message: null, onSubmit: () => {} },
};
