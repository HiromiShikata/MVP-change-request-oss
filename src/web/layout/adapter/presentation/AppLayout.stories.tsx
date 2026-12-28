import type { Meta, StoryObj } from "@storybook/react-vite";

import {
  storyNotifications,
  storyOwner,
} from "../../../shared/adapter/presentation/storyData";
import { AppLayout } from "./AppLayout";

const meta = {
  title: "AppLayout",
  component: AppLayout,
} satisfies Meta<typeof AppLayout>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    actor: storyOwner,
    pathname: "/users",
    notifications: storyNotifications,
    unread: 1,
    onNotificationRead: () => {},
    onLogout: () => {},
    initialOpen: null,
    children: null,
  },
};
export const Navigation: Story = {
  args: {
    actor: storyOwner,
    pathname: "/users",
    notifications: storyNotifications,
    unread: 1,
    onNotificationRead: () => {},
    onLogout: () => {},
    initialOpen: "navigation",
    children: null,
  },
};
export const Notifications: Story = {
  args: {
    actor: storyOwner,
    pathname: "/users",
    notifications: storyNotifications,
    unread: 1,
    onNotificationRead: () => {},
    onLogout: () => {},
    initialOpen: "notifications",
    children: null,
  },
};
export const UserMenu: Story = {
  args: {
    actor: storyOwner,
    pathname: "/users",
    notifications: storyNotifications,
    unread: 1,
    onNotificationRead: () => {},
    onLogout: () => {},
    initialOpen: "user",
    children: null,
  },
};
