import type { Meta, StoryObj } from "@storybook/react-vite";
import { SystemForm } from "./index";

const meta = {
  title: "Customer/SystemForm",
  component: SystemForm,
} satisfies Meta<typeof SystemForm>;
export default meta;

export const LongSystemName: StoryObj<typeof meta> = {
  args: {
    customerId: "example-customer",
    system: {
      id: "example-app-long-system-name-for-layout-check",
      customerId: "example-customer",
      name: "example-app-long-system-name-for-layout-check",
      product: null,
      version: null,
    },
    onSaved: () => undefined,
  },
};
