import type { Meta, StoryObj } from "@storybook/react-vite";

import { storyNotifications } from "../../../shared/adapter/presentation/storyData";
import { UserNotificationList } from "./UserNotificationList";

const meta = {
  title: "UserNotificationList",
  component: UserNotificationList,
} satisfies Meta<typeof UserNotificationList>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { notifications: storyNotifications, onRead: () => {} },
};
