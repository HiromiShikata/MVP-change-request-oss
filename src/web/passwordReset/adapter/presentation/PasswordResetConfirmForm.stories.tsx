import type { Meta, StoryObj } from "@storybook/react-vite";

import { PasswordResetConfirmForm } from "./PasswordResetConfirmForm";

const meta = {
  title: "PasswordResetConfirmForm",
  component: PasswordResetConfirmForm,
} satisfies Meta<typeof PasswordResetConfirmForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { pending: false, failure: null, message: null, onSubmit: () => {} },
};
