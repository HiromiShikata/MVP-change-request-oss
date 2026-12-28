import type { Meta, StoryObj } from "@storybook/react-vite";

import { storyUsers } from "../../../shared/adapter/presentation/storyData";
import { UserList } from "./UserList";

const meta = {
  title: "UserList",
  component: UserList,
} satisfies Meta<typeof UserList>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { users: storyUsers } };
