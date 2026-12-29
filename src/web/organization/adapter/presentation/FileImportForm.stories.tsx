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
    columns: [
      {
        name: "code",
        description:
          "組織コード（同じファイル内で重複不可。登録済みなら組織名を更新）",
        required: "必須",
      },
      { name: "name", description: "組織名", required: "必須" },
    ],
    pending: false,
    failure: null,
    message: null,
    onSubmit: () => {},
  },
};
