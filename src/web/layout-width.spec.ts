import { expect, test } from "@playwright/test";

const screens = [
  {
    name: "改修依頼の詳細",
    storyId: "changerequest-changerequestview--confirmed",
  },
  { name: "資料の詳細", storyId: "document-app--detail" },
] as const;

const viewports = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
] as const;

for (const screen of screens) {
  for (const viewport of viewports) {
    test(`${screen.name} has no horizontal overflow at ${viewport.width}px`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/iframe.html?id=${screen.storyId}&viewMode=story`);
      await page.waitForSelector("#storybook-root > *");
      const widths = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(widths.scrollWidth).toBe(widths.clientWidth);
    });
  }
}

test("SystemForm displays the full system name at smartphone width", async ({
  page,
}) => {
  const systemName = "example-app-long-system-name-for-layout-check";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    "/iframe.html?id=customer-systemform--long-system-name&viewMode=story",
  );
  await page.waitForSelector('textarea[name="name"]');
  const textarea = page.locator('textarea[name="name"]');
  await expect(textarea).toHaveValue(systemName);
  const dimensions = await textarea.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  expect(dimensions.scrollHeight).toBeLessThanOrEqual(dimensions.clientHeight);
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);
});

test("FileField aligns the button and status text at desktop width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/iframe.html?id=filefield--default&viewMode=story");
  await page.waitForSelector("#storybook-root > *");
  const fileButton = page.getByRole("button", { name: "ファイルを選択" });
  const fileStatus = page.getByText("選択されていません");
  const centers = await Promise.all(
    [fileButton, fileStatus].map(async (element) => {
      const box = await element.boundingBox();
      if (box === null) {
        throw new Error("Expected element bounding box");
      }
      return box.y + box.height / 2;
    }),
  );

  const [fileButtonCenter, fileStatusCenter] = centers;
  if (fileButtonCenter === undefined || fileStatusCenter === undefined) {
    throw new Error("Expected both element centers");
  }
  expect(Math.abs(fileButtonCenter - fileStatusCenter)).toBeLessThanOrEqual(1);
});

test("AppLayout keeps the left menu in the viewport while scrolling a long page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/iframe.html?id=applayout--default&viewMode=story");
  await page.waitForSelector("#storybook-root > *");
  await page.locator("main").evaluate((main) => {
    const longContent = document.createElement("div");
    longContent.style.height = "2000px";
    main.append(longContent);
  });

  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  const menuBox = await page.locator("aside").boundingBox();
  if (menuBox === null) {
    throw new Error("Expected the desktop left menu to be visible");
  }
  expect(menuBox.x).toBeGreaterThanOrEqual(0);
  expect(menuBox.y).toBeGreaterThanOrEqual(0);
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(800);
});
