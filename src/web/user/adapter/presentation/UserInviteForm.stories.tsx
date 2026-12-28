import type { Meta, StoryObj } from "@storybook/react-vite";

import {
  storyOrganizations,
  storyRoles,
} from "../../../shared/adapter/presentation/storyData";
import { UserInviteForm } from "./UserInviteForm";

const meta = {
  title: "UserInviteForm",
  component: UserInviteForm,
} satisfies Meta<typeof UserInviteForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    roles: storyRoles,
    organizations: storyOrganizations,
    pending: false,
    failure: null,
    onSubmit: () => {},
  },
};
