import type { Meta, StoryObj } from "@storybook/react-vite";

import { TenantCreateForm } from "./TenantCreateForm";

const meta = {
  title: "TenantCreateForm",
  component: TenantCreateForm,
} satisfies Meta<typeof TenantCreateForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { pending: false, failure: null, onSubmit: () => {} },
};
