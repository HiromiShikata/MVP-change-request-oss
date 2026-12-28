import type { Meta, StoryObj } from "@storybook/react-vite";
import { Textarea } from "./textarea";

const meta = { title: "Textarea", component: Textarea } satisfies Meta<
  typeof Textarea
>;
export default meta;
export const Default: StoryObj<typeof meta> = {
  args: { defaultValue: "本文" },
};
