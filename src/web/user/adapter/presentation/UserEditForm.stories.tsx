import type { Meta, StoryObj } from "@storybook/react-vite";

import {
  storyMember,
  storyOrganizations,
  storyRoles,
} from "../../../shared/adapter/presentation/storyData";
import { UserEditForm } from "./UserEditForm";

const meta = {
  title: "UserEditForm",
  component: UserEditForm,
} satisfies Meta<typeof UserEditForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    user: storyMember,
    roles: storyRoles,
    organizations: storyOrganizations,
    pending: false,
    failure: null,
    message: null,
    onSubmit: () => {},
    onInvite: () => {},
  },
};
