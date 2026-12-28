import type { Meta, StoryObj } from "@storybook/react-vite";

import { storyOrganization } from "../../../shared/adapter/presentation/storyData";
import { OrganizationForm } from "./OrganizationForm";

const meta = {
  title: "OrganizationForm",
  component: OrganizationForm,
} satisfies Meta<typeof OrganizationForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Create: Story = {
  args: {
    organization: null,
    pending: false,
    failure: null,
    onSubmit: () => {},
  },
};
export const Edit: Story = {
  args: {
    organization: storyOrganization,
    pending: false,
    failure: null,
    onSubmit: () => {},
    onCancel: () => {},
  },
};
