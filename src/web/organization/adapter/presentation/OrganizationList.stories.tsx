import type { Meta, StoryObj } from "@storybook/react-vite";

import { storyOrganizations } from "../../../shared/adapter/presentation/storyData";
import { OrganizationList } from "./OrganizationList";

const meta = {
  title: "OrganizationList",
  component: OrganizationList,
} satisfies Meta<typeof OrganizationList>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    organizations: storyOrganizations,
    onEdit: () => {},
    onDelete: () => {},
  },
};
