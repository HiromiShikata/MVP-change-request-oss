import type { Meta, StoryObj } from "@storybook/react-vite";

import { TenantSettingsForm } from "./TenantSettingsForm";

const meta = {
  title: "TenantSettingsForm",
  component: TenantSettingsForm,
} satisfies Meta<typeof TenantSettingsForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    settings: {
      name: "Example Co., Ltd.",
      aiModel: null,
      monthlyUsageLimit: null,
    },
    pending: false,
    failure: null,
    message: null,
    onSubmit: () => {},
  },
};
