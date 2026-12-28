import type { Meta, StoryObj } from "@storybook/react-vite";

import { PasswordResetRequestForm } from "./PasswordResetRequestForm";

const meta = {
  title: "PasswordResetRequestForm",
  component: PasswordResetRequestForm,
} satisfies Meta<typeof PasswordResetRequestForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { pending: false, failure: null, message: null, onSubmit: () => {} },
};
