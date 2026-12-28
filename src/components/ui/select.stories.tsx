import type { Meta, StoryObj } from "@storybook/react-vite";
import { Select } from "./select";

const meta = { title: "Select", component: Select } satisfies Meta<
  typeof Select
>;
export default meta;
export const Default: StoryObj<typeof meta> = {
  args: {
    defaultValue: "active",
    children: (
      <>
        <option value="active">有効</option>
        <option value="inactive">停止</option>
      </>
    ),
  },
};
