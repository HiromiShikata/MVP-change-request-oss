import type { Meta, StoryObj } from "@storybook/react-vite";
import { AppDisplay } from "./AppDisplay";

const meta = {
  title: "App/AppDisplay",
  component: AppDisplay,
} satisfies Meta<typeof AppDisplay>;
export default meta;

export const Loaded: StoryObj<typeof meta> = {
  args: {
    loading: false,
    error: null,
    children: <main className="p-6">改修依頼</main>,
  },
};

export const Loading: StoryObj<typeof meta> = {
  args: { loading: true, error: null, children: null },
};
