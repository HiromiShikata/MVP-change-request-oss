import type { Meta, StoryObj } from "@storybook/react-vite";

import { UserInvitationAcceptForm } from "./UserInvitationAcceptForm";

const meta = {
  title: "UserInvitationAcceptForm",
  component: UserInvitationAcceptForm,
} satisfies Meta<typeof UserInvitationAcceptForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    invitation: {
      email: "staff@example.com",
      name: "Staff A",
      tenantName: "Example Co., Ltd.",
    },
    pending: false,
    failure: null,
    onSubmit: () => {},
  },
};
