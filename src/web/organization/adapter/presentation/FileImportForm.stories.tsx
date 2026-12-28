import type { Meta, StoryObj } from "@storybook/react-vite";

import { FileImportForm } from "./FileImportForm";

const meta = {
  title: "FileImportForm",
  component: FileImportForm,
} satisfies Meta<typeof FileImportForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Organizations: Story = {
  args: {
    title: "組織",
    columns: "code,name",
    pending: false,
    failure: null,
    message: null,
    onSubmit: () => {},
  },
};
